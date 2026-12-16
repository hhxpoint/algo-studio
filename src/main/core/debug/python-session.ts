import { spawn, type ChildProcess } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { createServer, type Server, type Socket } from 'node:net'
import { join } from 'node:path'
import type { DebugStop, DebugVariable } from '../../../shared/debug'
import { withToolchainPath } from '../toolchains'
import { PY_DEBUG_HARNESS } from './py-harness'

export interface DebugSessionEvents {
  onStopped: (stop: DebugStop) => void
  /** 继续/单步后立即回调，界面先切到「运行中」 */
  onResumed: () => void
  onOutput: (chunk: string, isErr: boolean) => void
  onExit: (code: number | null) => void
  onError: (message: string) => void
}

export interface PySessionOptions {
  python: string
  file: string
  stdin: string
  breakpoints: number[]
  buildDir: string
}

type RawMessage = {
  event?: string
  reason?: string
  line?: number
  function?: string
  locals?: Array<{ name?: unknown; value?: unknown }>
  code?: number | null
  message?: string
}

/** 一次 Python 调试会话：拉起 harness 脚本，通过 TCP 上的 JSON 行协议交互 */
export class PythonDebugSession {
  private proc: ChildProcess | null = null
  private server: Server | null = null
  private socket: Socket | null = null
  private buffer = ''
  private stopping = false
  private exited = false
  private paused = false

  constructor(
    private readonly opts: PySessionOptions,
    private readonly events: DebugSessionEvents
  ) {}

  async start(): Promise<void> {
    await fs.mkdir(this.opts.buildDir, { recursive: true })
    const tempDir = join(this.opts.buildDir, 'tmp')
    await fs.mkdir(tempDir, { recursive: true })
    const harnessPath = join(this.opts.buildDir, '__algo_debug_harness.py')
    await fs.writeFile(harnessPath, PY_DEBUG_HARNESS, 'utf8')
    const env = withToolchainPath({
      ...process.env,
      TMP: tempDir,
      TEMP: tempDir,
      TMPDIR: tempDir
    })

    await new Promise<void>((resolve, reject) => {
      const server = createServer((socket) => {
        this.socket = socket
        socket.setEncoding('utf8')
        socket.on('data', (chunk: string) => this.onData(chunk))
        socket.on('error', () => {})
        this.send({ cmd: 'init', breakpoints: this.opts.breakpoints })
      })
      this.server = server
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        const address = server.address()
        const port = typeof address === 'object' && address ? address.port : 0
        const proc = spawn(
          this.opts.python,
          ['-X', 'utf8', harnessPath, String(port), this.opts.file],
          {
            cwd: this.opts.buildDir,
            env,
            windowsHide: true,
            stdio: ['pipe', 'pipe', 'pipe']
          }
        )
        this.proc = proc
        proc.stdout?.setEncoding('utf8')
        proc.stderr?.setEncoding('utf8')
        proc.stdout?.on('data', (chunk: string) => this.events.onOutput(chunk, false))
        proc.stderr?.on('data', (chunk: string) => this.events.onOutput(chunk, true))
        proc.on('error', (error) => {
          if (this.exited) return
          this.exited = true
          if (!this.stopping) {
            this.events.onError(`无法启动 Python 解释器：${String(error)}`)
            this.events.onExit(null)
          }
        })
        proc.on('close', (code) => {
          this.exited = true
          this.closeTransport()
          if (!this.stopping) this.events.onExit(code)
        })
        proc.stdin?.on('error', () => {})
        proc.stdin?.end(this.opts.stdin ?? '')
        resolve()
      })
    })
  }

  private send(payload: Record<string, unknown>): void {
    if (!this.socket || this.socket.destroyed) return
    try {
      this.socket.write(`${JSON.stringify(payload)}\n`)
    } catch {
      // 连接已经断了，等进程 close 收尾
    }
  }

  private onData(chunk: string): void {
    this.buffer += chunk
    let index = this.buffer.indexOf('\n')
    while (index !== -1) {
      const line = this.buffer.slice(0, index).trim()
      this.buffer = this.buffer.slice(index + 1)
      if (line) this.handleMessage(line)
      index = this.buffer.indexOf('\n')
    }
  }

  private handleMessage(line: string): void {
    let message: RawMessage
    try {
      message = JSON.parse(line) as RawMessage
    } catch {
      return
    }
    if (message.event === 'stopped') {
      this.paused = true
      const variables: DebugVariable[] = []
      for (const item of message.locals ?? []) {
        if (typeof item?.name !== 'string') continue
        variables.push({
          name: item.name,
          value: typeof item.value === 'string' ? item.value : String(item.value ?? '')
        })
      }
      const reason =
        message.reason === 'entry' || message.reason === 'breakpoint' ? message.reason : 'step'
      this.events.onStopped({
        reason,
        file: this.opts.file,
        line: typeof message.line === 'number' ? message.line : 1,
        function: typeof message.function === 'string' ? message.function : undefined,
        variables
      })
    } else if (message.event === 'error') {
      this.events.onError(String(message.message ?? '调试脚本出错'))
    }
    // exited 以子进程 close 为准：能同时拿到退出码且只需要收尾一次
  }

  private closeTransport(): void {
    try {
      this.socket?.destroy()
    } catch {
      // 已经断开
    }
    this.socket = null
    try {
      this.server?.close()
    } catch {
      // 已经关了
    }
    this.server = null
  }

  async command(cmd: 'continue' | 'next' | 'step' | 'out'): Promise<void> {
    if (this.exited || this.stopping) throw new Error('调试已经结束')
    if (!this.paused) throw new Error('当前不在暂停状态')
    this.paused = false
    this.send({ cmd })
    this.events.onResumed()
  }

  async setBreakpoints(lines: number[]): Promise<void> {
    if (this.exited || this.stopping) return
    // 运行中发给脚本也会先排进 socket 缓冲，下次停在断点时先生效
    this.send({ cmd: 'setBreakpoints', lines })
  }

  async stop(): Promise<void> {
    if (this.stopping) return
    this.stopping = true
    this.closeTransport()
    const proc = this.proc
    if (proc && !this.exited) {
      try {
        proc.kill()
      } catch {
        // 已经退出
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(() => {
          try {
            proc.kill('SIGKILL')
          } catch {
            // 忽略
          }
          resolve()
        }, 1500)
        proc.once('close', () => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
  }
}
