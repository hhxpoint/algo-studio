import { spawn, execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { promises as fs } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { judgeRun, type RunStatus } from '../../shared/judge'
import type { LangId } from './toolchain'
import { bundledGpp, bundledPython, withToolchainPath } from './toolchains'

export interface RunParams {
  file: string
  lang: LangId
  stdin: string
  expected?: string | null
  buildDir: string
  timeLimitMs?: number
  outputLimitBytes?: number
}

export interface RunResult {
  status: RunStatus
  stdout: string
  stderr: string
  compileOutput: string
  exitCode: number | null
  timeMs: number
  truncated: boolean
  /** 编译耗时；命中缓存时为 0 */
  compileMs: number
  /** 只跑程序的耗时 */
  runMs: number
  /** 源码与编译参数都没变，直接复用了上一次的可执行文件 */
  cached: boolean
}

const DEFAULT_TIME_LIMIT = 2000
const DEFAULT_OUTPUT_LIMIT = 512 * 1024
const CPP_FLAGS = ['-O2', '-std=c++17', '-Wall', '-static-libgcc', '-static-libstdc++']

/** Windows 上只杀父进程会留下一堆孤儿；必须按进程树杀 */
export function killTree(pid: number): void {
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {})
  } else {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      // 进程已经没了
    }
  }
}

interface ExecResult {
  code: number | null
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
  timedOut: boolean
  truncated: boolean
  timeMs: number
}

interface ExecOptions {
  cwd: string
  stdin?: string
  timeLimitMs: number
  outputLimitBytes: number
  env?: NodeJS.ProcessEnv
}

function execWithLimits(file: string, args: string[], opts: ExecOptions): Promise<ExecResult> {
  return new Promise((resolve) => {
    const started = Date.now()
    let stdout = ''
    let stderr = ''
    let truncated = false
    let timedOut = false
    let settled = false

    const child = spawn(file, args, {
      cwd: opts.cwd,
      windowsHide: true,
      detached: process.platform !== 'win32',
      env: opts.env
    })

    const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({
        code,
        signal,
        stdout,
        stderr,
        timedOut,
        truncated,
        timeMs: Date.now() - started
      })
    }

    const absorb = (chunk: Buffer, sink: 'out' | 'err'): void => {
      if (stdout.length + stderr.length >= opts.outputLimitBytes) {
        truncated = true
        if (!timedOut && child.pid) killTree(child.pid)
        return
      }
      const text = chunk.toString('utf8')
      if (sink === 'out') stdout += text
      else stderr += text
    }

    child.stdout?.on('data', (c: Buffer) => absorb(c, 'out'))
    child.stderr?.on('data', (c: Buffer) => absorb(c, 'err'))

    const timer = setTimeout(() => {
      timedOut = true
      if (child.pid) killTree(child.pid)
    }, opts.timeLimitMs)

    child.on('error', (err) => {
      stderr += `\n${String(err)}`
      finish(null, null)
    })
    child.on('close', (code, signal) => finish(code, signal))

    if (child.stdin) {
      // 样例输入直接喂进去；用户程序如果不等输入也不会卡住
      child.stdin.end(opts.stdin ?? '')
    }
  })
}

interface Prepared {
  executable: string
  args: string[]
  compileOutput: string
  compileFailed: boolean
  compileMs: number
  cached: boolean
}

/** 源码内容 + 编译器 + 参数的指纹；任何一项变了都必须重新编译 */
async function sourceFingerprint(file: string, extra: string): Promise<string> {
  const source = await fs.readFile(file)
  return createHash('sha1').update(source).update('\0').update(extra).digest('hex').slice(0, 16)
}

async function readTextSafe(file: string): Promise<string> {
  try {
    return await fs.readFile(file, 'utf8')
  } catch {
    return ''
  }
}

/** 只保留当前指纹的产物；旧版本的 `<stem>.exe` 也顺手清掉 */
async function pruneStaleArtifacts(buildDir: string, stem: string, keepHash: string): Promise<void> {
  try {
    const keep = new Set([`${stem}.${keepHash}.exe`, `${stem}.${keepHash}.log`])
    const entries = await fs.readdir(buildDir)
    await Promise.all(
      entries
        .filter(
          (name) =>
            name.startsWith(`${stem}.`) &&
            !keep.has(name) &&
            /\.(exe|log|tmp)$/i.test(name)
        )
        .map((name) => fs.rm(join(buildDir, name), { force: true }).catch(() => {}))
    )
  } catch {
    // 清理失败不影响运行
  }
}

async function prepare(params: RunParams, buildDir: string, env: NodeJS.ProcessEnv): Promise<Prepared> {
  const source = params.file
  const stem = basename(source, extname(source))
  const timeLimitMs = params.timeLimitMs ?? DEFAULT_TIME_LIMIT
  const outputLimitBytes = params.outputLimitBytes ?? DEFAULT_OUTPUT_LIMIT
  const cwd = buildDir

  if (params.lang === 'cpp') {
    const gpp = bundledGpp() ?? 'g++'
    let hash = 'fallback'
    try {
      hash = await sourceFingerprint(source, `${gpp}\0${CPP_FLAGS.join(' ')}`)
    } catch {
      // 源码读不到就让编译器去报错，别在这里吞掉原因
    }
    const exe = join(buildDir, `${stem}.${hash}.exe`)
    const logPath = join(buildDir, `${stem}.${hash}.log`)

    if (existsSync(exe)) {
      try {
        const stat = await fs.stat(exe)
        if (stat.size > 0) {
          return {
            executable: exe,
            args: [],
            compileOutput: await readTextSafe(logPath),
            compileFailed: false,
            compileMs: 0,
            cached: true
          }
        }
      } catch {
        // 文件刚被删/占用：走正常编译
      }
    }

    // 先写到 .tmp 再改名：中途失败不会留下一个「看起来存在」的半成品 exe
    const tempExe = `${exe}.tmp`
    await fs.rm(tempExe, { force: true }).catch(() => {})
    const compile = await execWithLimits(gpp, [...CPP_FLAGS, '-o', tempExe, source], {
      cwd,
      timeLimitMs: 30000,
      outputLimitBytes,
      env
    })
    const compileOutput = `${compile.stdout}${compile.stderr}`.trim()
    if (compile.code !== 0) {
      await fs.rm(tempExe, { force: true }).catch(() => {})
      return {
        executable: exe,
        args: [],
        compileOutput: compileOutput || '编译失败（编译器没有输出信息）',
        compileFailed: true,
        compileMs: compile.timeMs,
        cached: false
      }
    }
    await fs.rm(exe, { force: true }).catch(() => {})
    await fs.rename(tempExe, exe)
    await fs.writeFile(logPath, compileOutput, 'utf8').catch(() => {})
    await pruneStaleArtifacts(buildDir, stem, hash)
    return {
      executable: exe,
      args: [],
      compileOutput,
      compileFailed: false,
      compileMs: compile.timeMs,
      cached: false
    }
  }

  if (params.lang === 'rust') {
    const exe = join(buildDir, `${stem}.exe`)
    const compile = await execWithLimits('rustc', ['-O', '-o', exe, source], {
      cwd,
      timeLimitMs: 60000,
      outputLimitBytes,
      env
    })
    return {
      executable: exe,
      args: [],
      compileOutput: `${compile.stdout}${compile.stderr}`.trim(),
      compileFailed: compile.code !== 0,
      compileMs: compile.timeMs,
      cached: false
    }
  }

  if (params.lang === 'java') {
    const compile = await execWithLimits('javac', ['-encoding', 'UTF-8', '-d', buildDir, source], {
      cwd,
      timeLimitMs: 60000,
      outputLimitBytes,
      env
    })
    return {
      executable: 'java',
      args: ['-Dfile.encoding=UTF-8', '-cp', buildDir, stem],
      compileOutput: `${compile.stdout}${compile.stderr}`.trim(),
      compileFailed: compile.code !== 0,
      compileMs: compile.timeMs,
      cached: false
    }
  }

  // python：优先用安装包内置的 embeddable Python
  return {
    executable: bundledPython() ?? 'python',
    args: ['-X', 'utf8', source],
    compileOutput: '',
    compileFailed: false,
    compileMs: 0,
    cached: false
  }
}

export async function runOnce(params: RunParams): Promise<RunResult> {
  await fs.mkdir(params.buildDir, { recursive: true })
  const tempDir = join(params.buildDir, 'tmp')
  await fs.mkdir(tempDir, { recursive: true })
  const env = withToolchainPath({
    ...process.env,
    TMP: tempDir,
    TEMP: tempDir,
    TMPDIR: tempDir
  })

  const prepared = await prepare(params, params.buildDir, env)
  if (prepared.compileFailed) {
    return {
      status: 'CE',
      stdout: '',
      stderr: '',
      compileOutput: prepared.compileOutput || '编译失败（编译器没有输出信息）',
      exitCode: null,
      timeMs: 0,
      truncated: false,
      compileMs: prepared.compileMs,
      runMs: 0,
      cached: prepared.cached
    }
  }

  const exec = await execWithLimits(prepared.executable, prepared.args, {
    cwd: join(params.buildDir),
    stdin: params.stdin,
    timeLimitMs: params.timeLimitMs ?? DEFAULT_TIME_LIMIT,
    outputLimitBytes: params.outputLimitBytes ?? DEFAULT_OUTPUT_LIMIT,
    env
  })

  const status = judgeRun({
    compileFailed: false,
    timedOut: exec.timedOut,
    exitCode: exec.code,
    stdout: exec.stdout,
    expected: params.expected ?? null
  })

  return {
    status,
    stdout: exec.stdout,
    stderr: exec.stderr,
    compileOutput: prepared.compileOutput,
    exitCode: exec.code,
    timeMs: exec.timeMs,
    truncated: exec.truncated,
    compileMs: prepared.compileMs,
    runMs: exec.timeMs,
    cached: prepared.cached
  }
}
