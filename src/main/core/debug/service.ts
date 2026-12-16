import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import { basename, extname, join } from 'node:path'
import {
  IDLE_DEBUG,
  type DebugCommand,
  type DebugLang,
  type DebugSnapshot,
  type DebugStartRequest
} from '../../../shared/debug'
import type { DebugSessionEvents } from './python-session'
import { PythonDebugSession } from './python-session'
import { GdbDebugSession } from './gdb-session'
import { bundledGpp, bundledPython, findGdb, withToolchainPath } from '../toolchains'

/** 调试输出的上限，避免死循环打印把内存吃光 */
const MAX_OUTPUT = 512 * 1024
const DEBUG_CPP_FLAGS = ['-g', '-O0', '-std=c++17', '-Wall', '-static-libgcc', '-static-libstdc++']

export interface DebugServiceOptions {
  buildDirFor: (file: string) => string
  emit: (snapshot: DebugSnapshot) => void
  pythonPath?: () => string
  gdbPath?: () => string | null
  gppPath?: () => string
}

interface SessionLike {
  command: (cmd: 'continue' | 'next' | 'step' | 'out') => Promise<void>
  setBreakpoints: (lines: number[]) => Promise<void>
  stop: () => Promise<void>
}

interface CompileResult {
  ok: boolean
  exe: string
  compileOutput: string
}

async function compileDebugExecutable(
  file: string,
  buildDir: string,
  gpp: string,
  env: NodeJS.ProcessEnv
): Promise<CompileResult> {
  const source = await fs.readFile(file)
  const hash = createHash('sha1')
    .update(source)
    .update('\0')
    .update(`${gpp}\0${DEBUG_CPP_FLAGS.join(' ')}`)
    .digest('hex')
    .slice(0, 16)
  const stem = basename(file, extname(file))
  const exe = join(buildDir, `${stem}.${hash}.debug.exe`)
  const logPath = join(buildDir, `${stem}.${hash}.debug.log`)
  if (existsSync(exe)) {
    try {
      const stat = await fs.stat(exe)
      if (stat.size > 0) {
        const cached = await fs.readFile(logPath, 'utf8').catch(() => '')
        return { ok: true, exe, compileOutput: cached }
      }
    } catch {
      // 文件被占用/删除，重新编译
    }
  }
  await fs.mkdir(buildDir, { recursive: true })
  const tempExe = `${exe}.tmp`
  await fs.rm(tempExe, { force: true }).catch(() => {})
  const compile = await new Promise<{ code: number | null; out: string }>((resolve) => {
    let out = ''
    let settled = false
    const child = spawn(gpp, [...DEBUG_CPP_FLAGS, '-o', tempExe, file], {
      cwd: buildDir,
      env,
      windowsHide: true
    })
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        try {
          child.kill()
        } catch {
          // 忽略
        }
        resolve({ code: null, out: `${out}\n编译超时` })
      }
    }, 30000)
    child.stdout?.on('data', (chunk: Buffer) => (out += chunk.toString('utf8')))
    child.stderr?.on('data', (chunk: Buffer) => (out += chunk.toString('utf8')))
    child.on('error', (error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code: null, out: `${out}\n${String(error)}` })
    })
    child.on('close', (code) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code, out })
    })
  })
  const compileOutput = compile.out.trim()
  if (compile.code !== 0) {
    await fs.rm(tempExe, { force: true }).catch(() => {})
    return {
      ok: false,
      exe,
      compileOutput: compileOutput || '编译失败（编译器没有输出信息）'
    }
  }
  await fs.rm(exe, { force: true }).catch(() => {})
  await fs.rename(tempExe, exe)
  await fs.writeFile(logPath, compileOutput, 'utf8').catch(() => {})
  return { ok: true, exe, compileOutput }
}

/**
 * 调试服务：全局同一时刻只保留一个会话（含已结束、等待用户关闭的结果）。
 * 不依赖 electron，测试里直接 new 一个，用回调收快照。
 */
export class DebugService {
  private snapshot: DebugSnapshot = { ...IDLE_DEBUG }
  private session: SessionLike | null = null
  private sessionId = 0
  private emitTimer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly opts: DebugServiceOptions) {}

  getSnapshot(): DebugSnapshot {
    return { ...this.snapshot, stop: this.snapshot.stop ? { ...this.snapshot.stop } : null }
  }

  /** 立即推送当前快照，并取消还没发出的节流输出推送 */
  private emitNow(): void {
    if (this.emitTimer) {
      clearTimeout(this.emitTimer)
      this.emitTimer = null
    }
    this.opts.emit(this.getSnapshot())
  }

  private scheduleEmit(): void {
    if (this.emitTimer) return
    this.emitTimer = setTimeout(() => {
      this.emitTimer = null
      this.opts.emit(this.getSnapshot())
    }, 60)
  }

  private appendOutput(chunk: string, isErr: boolean): void {
    if (!chunk) return
    const key = isErr ? 'stderr' : 'output'
    const merged = this.snapshot[key] + chunk
    if (merged.length > MAX_OUTPUT) {
      this.snapshot[key] = merged.slice(merged.length - MAX_OUTPUT)
      this.snapshot.truncated = true
    } else {
      this.snapshot[key] = merged
    }
    this.scheduleEmit()
  }

  private events(sessionId: number): DebugSessionEvents {
    return {
      onStopped: (stop) => {
        if (this.sessionId !== sessionId) return
        this.snapshot.status = 'paused'
        this.snapshot.stop = stop
        this.snapshot.error = null
        this.emitNow()
      },
      onResumed: () => {
        if (this.sessionId !== sessionId) return
        this.snapshot.status = 'running'
        this.snapshot.stop = null
        this.emitNow()
      },
      onOutput: (chunk, isErr) => {
        if (this.sessionId !== sessionId) return
        this.appendOutput(chunk, isErr)
      },
      onExit: (code) => {
        if (this.sessionId !== sessionId) return
        this.session = null
        this.snapshot.status = 'exited'
        this.snapshot.stop = null
        this.snapshot.exitCode = code
        this.emitNow()
      },
      onError: (message) => {
        if (this.sessionId !== sessionId) return
        this.snapshot.error = message
        if (this.snapshot.status === 'starting') this.snapshot.status = 'error'
        this.emitNow()
      }
    }
  }

  async start(req: DebugStartRequest): Promise<DebugSnapshot> {
    await this.stopQuietly()
    const sessionId = ++this.sessionId
    const lang: DebugLang = req.lang
    this.snapshot = {
      ...IDLE_DEBUG,
      active: true,
      sessionId,
      status: 'starting',
      lang,
      file: req.file
    }
    this.emitNow()

    const buildDir = this.opts.buildDirFor(req.file)
    const tempDir = join(buildDir, 'tmp')
    await fs.mkdir(tempDir, { recursive: true }).catch(() => {})
    const env = withToolchainPath({
      ...process.env,
      TMP: tempDir,
      TEMP: tempDir,
      TMPDIR: tempDir
    })

    try {
      if (lang === 'cpp') {
        const gdb = (this.opts.gdbPath ?? findGdb)()
        if (!gdb) {
          this.fail(sessionId, '未找到 gdb，无法调试 C++。请重新运行 npm run fetch:toolchains 补齐内置工具链。')
          return this.getSnapshot()
        }
        const gpp = (this.opts.gppPath ?? bundledGpp)() ?? 'g++'
        const compiled = await compileDebugExecutable(req.file, buildDir, gpp, env)
        if (this.sessionId !== sessionId) return this.getSnapshot()
        if (!compiled.ok) {
          this.snapshot.active = false
          this.snapshot.status = 'error'
          this.snapshot.compileOutput = compiled.compileOutput
          this.snapshot.error = '编译失败，没法开始调试'
          this.emitNow()
          return this.getSnapshot()
        }
        this.snapshot.compileOutput = compiled.compileOutput
        const session = new GdbDebugSession(
          {
            gdb,
            exe: compiled.exe,
            file: req.file,
            stdin: req.stdin ?? '',
            breakpoints: req.breakpoints ?? [],
            buildDir
          },
          this.events(sessionId)
        )
        this.session = session
        await session.start()
      } else {
        const python = (this.opts.pythonPath ?? bundledPython)() ?? 'python'
        const session = new PythonDebugSession(
          {
            python,
            file: req.file,
            stdin: req.stdin ?? '',
            breakpoints: req.breakpoints ?? [],
            buildDir
          },
          this.events(sessionId)
        )
        this.session = session
        await session.start()
      }
    } catch (error) {
      if (this.sessionId === sessionId) {
        const message = error instanceof Error ? error.message : String(error)
        this.session = null
        this.fail(sessionId, `启动调试失败：${message}`)
      }
    }
    return this.getSnapshot()
  }

  private fail(sessionId: number, message: string): void {
    if (this.sessionId !== sessionId) return
    this.snapshot.active = false
    this.snapshot.status = 'error'
    this.snapshot.error = message
    this.emitNow()
  }

  async command(cmd: DebugCommand): Promise<void> {
    if (cmd === 'stop') {
      await this.stop()
      return
    }
    if (!this.session) {
      if (this.snapshot.status === 'exited' || this.snapshot.status === 'error') return
      throw new Error('没有正在进行的调试')
    }
    if (this.snapshot.status !== 'paused') throw new Error('程序不在暂停状态')
    try {
      await this.session.command(cmd)
    } catch (error) {
      this.snapshot.error = error instanceof Error ? error.message : String(error)
      this.emitNow()
      throw error
    }
  }

  async setBreakpoints(lines: number[]): Promise<void> {
    if (!this.session) return
    await this.session.setBreakpoints(lines).catch(() => {})
  }

  private async stopQuietly(): Promise<void> {
    const session = this.session
    this.session = null
    if (session) await session.stop().catch(() => {})
    if (this.emitTimer) {
      clearTimeout(this.emitTimer)
      this.emitTimer = null
    }
  }

  async stop(): Promise<void> {
    await this.stopQuietly()
    this.snapshot = { ...IDLE_DEBUG, sessionId: this.sessionId }
    this.emitNow()
  }

  /** 应用退出时清理子进程 */
  async dispose(): Promise<void> {
    await this.stopQuietly()
  }
}
