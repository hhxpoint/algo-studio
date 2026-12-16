import { spawn, type ChildProcess } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { delimiter, join } from 'node:path'
import type { DebugStop, DebugVariable } from '../../../shared/debug'
import { gdbBinDir, withToolchainPath } from '../toolchains'
import { killTree } from '../runner'
import {
  asArray,
  asRecord,
  asString,
  parseMiLine,
  type MiResultRecord,
  type MiValue
} from './gdb-mi'
import type { DebugSessionEvents } from './python-session'

export interface GdbSessionOptions {
  gdb: string
  exe: string
  file: string
  stdin: string
  breakpoints: number[]
  buildDir: string
}

/** 把字符串写成 MI 的 c-string 参数 */
function miQuote(text: string): string {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
}

function toPosix(file: string): string {
  return file.replace(/\\/g, '/')
}

/** 一次 C++ 调试会话：驱动 gdb 的 MI 接口（同步模式，一次只发一条命令） */
export class GdbDebugSession {
  private proc: ChildProcess | null = null
  private lineBuf = ''
  private stdoutEnded = false
  private pending: {
    resolve: (fields: Record<string, MiValue>) => void
    reject: (error: Error) => void
    timer: ReturnType<typeof setTimeout>
  } | null = null
  private paused = false
  private finished = false
  private stopping = false
  private bpIds: string[] = []
  private desiredLines: number[] = []
  private bpDirty = false
  private entryPending = false
  private lastExitCode: number | null = null
  private exitReported = false

  constructor(
    private readonly opts: GdbSessionOptions,
    private readonly events: DebugSessionEvents
  ) {}

  async start(): Promise<void> {
    await fs.mkdir(this.opts.buildDir, { recursive: true })
    const tempDir = join(this.opts.buildDir, 'tmp')
    await fs.mkdir(tempDir, { recursive: true })
    const stdinPath = join(this.opts.buildDir, 'debug-stdin.txt')
    await fs.writeFile(stdinPath, this.opts.stdin ?? '', 'utf8')

    const baseEnv = withToolchainPath({
      ...process.env,
      TMP: tempDir,
      TEMP: tempDir,
      TMPDIR: tempDir
    })
    const gdbDir = gdbBinDir(this.opts.gdb)
    const basePath = baseEnv['Path'] ?? baseEnv['PATH'] ?? ''
    const pathValue = basePath ? `${gdbDir}${delimiter}${basePath}` : gdbDir
    const env: NodeJS.ProcessEnv = { ...baseEnv, Path: pathValue, PATH: pathValue }

    const proc = spawn(
      this.opts.gdb,
      ['--interpreter=mi2', '-nx', '-q', '--args', this.opts.exe],
      { cwd: this.opts.buildDir, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }
    )
    this.proc = proc
    proc.stdout?.setEncoding('utf8')
    proc.stdout?.on('data', (chunk: string) => this.onData(chunk))
    proc.stderr?.on('data', () => {
      // gdb 的 stderr 在 Windows 上是没有 Python 标准库之类的环境警告，不影响调试
    })
    proc.stdin?.on('error', () => {})
    proc.on('error', (error) => {
      if (this.finished) return
      this.finished = true
      this.stopping = true
      this.events.onError(`无法启动 gdb：${String(error)}`)
      this.reportExit(null)
    })
    proc.on('close', () => {
      this.stdoutEnded = true
      if (this.pending) {
        const pending = this.pending
        this.pending = null
        clearTimeout(pending.timer)
        pending.reject(new Error('调试器已退出'))
      }
      if (!this.stopping && !this.finished) {
        this.finished = true
        this.reportExit(this.lastExitCode)
      }
    })

    // 只保留少量基础配置：不依赖 gdb 内嵌的 Python
    await this.tryCommand(`-interpreter-exec console "set pagination off"`)
    await this.tryCommand(`-interpreter-exec console "set print elements 30"`)
    await this.tryCommand(`-interpreter-exec console "set print repeats 20"`)
    await this.tryCommand(`-interpreter-exec console "set width 0"`)

    this.desiredLines = [...new Set(this.opts.breakpoints)].filter((n) => n > 0).sort((a, b) => a - b)
    await this.applyBreakpoints()
    if (this.desiredLines.length === 0) {
      try {
        await this.sendCommand('-break-insert -t main')
        this.entryPending = true
      } catch {
        // 没有 main 符号就正常跑；程序会走到底
      }
    }

    const runConsole = `run < ${miQuote(toPosix(stdinPath))}`
    await this.sendCommand(`-interpreter-exec console ${miQuote(runConsole)}`, 30000)
  }

  private async tryCommand(cmd: string, timeoutMs = 10000): Promise<void> {
    try {
      await this.sendCommand(cmd, timeoutMs)
    } catch {
      // 可选配置失败就算了
    }
  }

  private sendCommand(cmd: string, timeoutMs = 15000): Promise<Record<string, MiValue>> {
    return new Promise((resolve, reject) => {
      if (!this.proc || this.finished) {
        reject(new Error('调试会话已经结束'))
        return
      }
      if (this.pending) {
        reject(new Error('调试器正忙'))
        return
      }
      const timer = setTimeout(() => {
        if (this.pending) {
          this.pending = null
          reject(new Error('调试器响应超时'))
        }
      }, timeoutMs)
      this.pending = { resolve, reject, timer }
      try {
        this.proc.stdin?.write(`${cmd}\n`)
      } catch (error) {
        clearTimeout(timer)
        this.pending = null
        reject(error instanceof Error ? error : new Error(String(error)))
      }
    })
  }

  private onData(chunk: string): void {
    this.lineBuf += chunk
    let index = this.lineBuf.indexOf('\n')
    while (index !== -1) {
      const line = this.lineBuf.slice(0, index)
      this.lineBuf = this.lineBuf.slice(index + 1)
      this.handleLine(line)
      index = this.lineBuf.indexOf('\n')
    }
  }

  private handleLine(line: string): void {
    const record = parseMiLine(line)
    if (record.kind === 'raw') {
      if (record.text) this.events.onOutput(`${record.text}\n`, false)
      return
    }
    if (record.kind === 'stream') {
      // ~"..." 是 gdb 自己的提示，不当成程序输出
      return
    }
    if (record.kind === 'log') return
    if (record.kind === 'target') {
      if (record.text) this.events.onOutput(record.text, false)
      return
    }
    if (record.kind === 'result') {
      this.handleResult(record)
      return
    }
    if (record.kind !== 'async') return
    // async 记录：*stopped / *running / =thread-group-exited ...
    if (record.class === '*stopped') {
      this.handleStopped(record.fields)
    } else if (record.class === '=thread-group-exited') {
      const code = parseExitCode(asString(record.fields['exit-code']))
      if (code !== null) this.lastExitCode = code
    }
  }

  private handleResult(record: MiResultRecord): void {
    const pending = this.pending
    if (!pending) return
    this.pending = null
    clearTimeout(pending.timer)
    if (record.class === 'error') {
      pending.reject(new Error(asString(record.fields.msg) ?? 'gdb 返回了错误'))
    } else {
      pending.resolve(record.fields)
    }
  }

  private handleStopped(fields: Record<string, MiValue>): void {
    const reason = asString(fields.reason) ?? ''
    if (reason === 'exited-normally') {
      this.finish(this.lastExitCode ?? 0)
      return
    }
    if (reason === 'exited' || reason === 'signal-received') {
      const code = parseExitCode(asString(fields['exit-code']))
      if (code !== null) this.lastExitCode = code
      this.finish(this.lastExitCode ?? (reason === 'exited' ? 0 : null))
      return
    }
    if (this.finished) return
    this.paused = true
    const frame = asRecord(fields.frame)
    const line = Number(asString(frame?.line) ?? '1')
    const func = asString(frame?.func)
    void this.collectAndEmit(reason, Number.isFinite(line) && line > 0 ? line : 1, func)
  }

  private async collectAndEmit(reason: string, line: number, func?: string): Promise<void> {
    try {
      if (this.bpDirty) await this.applyBreakpoints()
      const variables = await this.queryVariables()
      if (this.finished || this.stopping) return
      let stopReason: DebugStop['reason'] = 'step'
      if (reason === 'breakpoint-hit') {
        if (this.entryPending) {
          stopReason = 'entry'
          this.entryPending = false
        } else {
          stopReason = 'breakpoint'
        }
      }
      this.events.onStopped({
        reason: stopReason,
        file: this.opts.file,
        line,
        function: func,
        variables
      })
    } catch (error) {
      if (!this.finished && !this.stopping) {
        this.events.onError(error instanceof Error ? error.message : String(error))
      }
    }
  }

  private async queryVariables(): Promise<DebugVariable[]> {
    const result = await this.sendCommand('-stack-list-variables --simple-values')
    const items = asArray(result.variables) ?? []
    const variables: DebugVariable[] = []
    for (const item of items.slice(0, 60)) {
      const record = asRecord(item)
      if (!record) continue
      const name = asString(record.name)
      if (!name || (name.startsWith('__') && name.endsWith('__'))) continue
      const type = asString(record.type)
      let value = asString(record.value)
      if (value === undefined) {
        // 结构体 / std::string / vector 这类复合值 --simple-values 不给值，单独求值
        try {
          const evaluated = await this.sendCommand(`-data-evaluate-expression ${miQuote(name)}`)
          value = asString(evaluated.value) ?? '(无法显示)'
        } catch {
          value = '(无法显示)'
        }
      }
      if (value.length > 160) value = `${value.slice(0, 157)}...`
      variables.push(type ? { name, value, type } : { name, value })
    }
    return variables
  }

  private async applyBreakpoints(): Promise<void> {
    for (const id of this.bpIds) {
      try {
        await this.sendCommand(`-break-delete ${id}`)
      } catch {
        // 断点可能已经被删掉了
      }
    }
    this.bpIds = []
    const source = toPosix(this.opts.file)
    for (const line of this.desiredLines) {
      try {
        const result = await this.sendCommand(`-break-insert ${miQuote(`${source}:${line}`)}`)
        const bkpt = asRecord(result.bkpt)
        const number = asString(bkpt?.number)
        if (number) this.bpIds.push(number)
      } catch {
        // 某一行插不进去（比如空行）就跳过，别打断其它断点
      }
    }
    this.bpDirty = false
  }

  async command(cmd: 'continue' | 'next' | 'step' | 'out'): Promise<void> {
    if (this.finished || this.stopping) throw new Error('调试已经结束')
    if (!this.paused) throw new Error('当前不在暂停状态')
    const mi =
      cmd === 'continue'
        ? '-exec-continue'
        : cmd === 'next'
          ? '-exec-next'
          : cmd === 'step'
            ? '-exec-step'
            : '-exec-finish'
    this.paused = false
    await this.sendCommand(mi)
    this.events.onResumed()
  }

  async setBreakpoints(lines: number[]): Promise<void> {
    if (this.finished || this.stopping) return
    this.desiredLines = [...new Set(lines)].filter((n) => n > 0).sort((a, b) => a - b)
    if (this.paused) {
      this.bpDirty = true
      await this.applyBreakpoints()
    } else {
      this.bpDirty = true
    }
  }

  private finish(code: number | null): void {
    if (this.finished) return
    this.finished = true
    this.stopping = true
    this.paused = false
    this.reportExit(code)
    this.killProc()
  }

  private reportExit(code: number | null): void {
    if (this.exitReported) return
    this.exitReported = true
    this.events.onExit(code)
  }

  private killProc(): void {
    const proc = this.proc
    if (!proc) return
    const pid = proc.pid
    if (pid && !this.stdoutEnded) {
      try {
        killTree(pid)
      } catch {
        try {
          proc.kill()
        } catch {
          // 已经退出
        }
      }
    } else {
      try {
        proc.kill()
      } catch {
        // 已经退出
      }
    }
  }

  async stop(): Promise<void> {
    if (this.stopping) return
    this.stopping = true
    this.finished = true
    this.paused = false
    this.killProc()
    const proc = this.proc
    if (proc && !this.stdoutEnded) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 1500)
        proc.once('close', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
  }
}

function parseExitCode(value: string | undefined): number | null {
  if (value === undefined) return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}
