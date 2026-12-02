import type { ChildProcessWithoutNullStreams } from 'node:child_process'

export interface RpcErrorShape {
  code: number
  message: string
  data?: unknown
}

export interface RpcMessage {
  jsonrpc?: '2.0'
  id?: number | string | null
  method?: string
  params?: unknown
  result?: unknown
  error?: RpcErrorShape
}

export interface RpcHandlers {
  onNotification?: (method: string, params: unknown) => void
  onRequest?: (method: string, params: unknown) => unknown | Promise<unknown>
  onClose?: (reason: string) => void
  onLog?: (message: string) => void
}

const HEADER_END = Buffer.from('\r\n\r\n', 'ascii')

export class ProtocolError extends Error {}
export class RpcTimeoutError extends Error {}
export class RpcResponseError extends Error {
  readonly code: number
  readonly data: unknown

  constructor(code: number, message: string, data?: unknown) {
    super(message)
    this.name = 'RpcResponseError'
    this.code = code
    this.data = data
  }
}

/** 把一条 JSON-RPC 消息编码成 LSP 的 Content-Length 帧 */
export function frameMessage(message: RpcMessage): Buffer {
  const json = JSON.stringify({ jsonrpc: '2.0', ...message })
  const body = Buffer.from(json, 'utf8')
  return Buffer.concat([Buffer.from(`Content-Length: ${body.byteLength}\r\n\r\n`, 'ascii'), body])
}

/**
 * 增量解析 stdout。
 * 只接受 Content-Length 头；没有这个头说明流已经错位，直接抛错让上层重启服务器，
 * 继续猜边界只会把错误拖得更远。
 */
export class MessageParser {
  private buffer = Buffer.alloc(0)
  private readonly maxBytes: number

  constructor(maxBytes = 16 * 1024 * 1024) {
    this.maxBytes = maxBytes
  }

  push(chunk: Buffer): RpcMessage[] {
    this.buffer = Buffer.concat([this.buffer, chunk])
    if (this.buffer.length > this.maxBytes) {
      this.buffer = Buffer.alloc(0)
      throw new ProtocolError(`LSP 消息超过 ${Math.round(this.maxBytes / 1024 / 1024)}MB 上限`)
    }

    const messages: RpcMessage[] = []
    for (;;) {
      const headerEnd = this.buffer.indexOf(HEADER_END)
      if (headerEnd < 0) break

      const header = this.buffer.subarray(0, headerEnd).toString('ascii')
      const match = /(?:^|\r\n)Content-Length:\s*(\d+)/i.exec(header)
      if (!match) {
        this.buffer = Buffer.alloc(0)
        throw new ProtocolError(`LSP 响应缺少 Content-Length 头: ${header.slice(0, 200)}`)
      }

      const length = Number(match[1])
      if (!Number.isSafeInteger(length) || length < 0 || length > this.maxBytes) {
        this.buffer = Buffer.alloc(0)
        throw new ProtocolError(`LSP Content-Length 非法: ${match[1]}`)
      }

      const start = headerEnd + HEADER_END.length
      const end = start + length
      if (this.buffer.length < end) break

      const body = this.buffer.subarray(start, end).toString('utf8')
      this.buffer = this.buffer.subarray(end)

      let parsed: RpcMessage
      try {
        parsed = JSON.parse(body) as RpcMessage
      } catch {
        throw new ProtocolError(`LSP 响应不是合法 JSON: ${body.slice(0, 200)}`)
      }
      messages.push(parsed)
    }
    return messages
  }
}

interface PendingRequest {
  method: string
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: NodeJS.Timeout
}

/**
 * 一条到语言服务器的 JSON-RPC 连接。
 * 服务器发来的请求必须响应，否则 clangd/pyright 会卡在初始化或配置阶段。
 */
export class RpcConnection {
  private readonly parser = new MessageParser()
  private readonly pending = new Map<number, PendingRequest>()
  private nextId = 1
  private closed = false
  private closeReason = ''

  constructor(
    private readonly child: ChildProcessWithoutNullStreams,
    private readonly handlers: RpcHandlers = {}
  ) {
    child.stdout.on('data', this.onData)
    child.stderr.on('data', this.onStderr)
    child.on('exit', this.onExit)
    child.on('error', this.onError)
  }

  get isClosed(): boolean {
    return this.closed
  }

  request<T>(method: string, params: unknown, timeoutMs = 10_000): Promise<T> {
    if (this.closed) return Promise.reject(new Error(this.closeReason || '语言服务已关闭'))

    const id = this.nextId++
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new RpcTimeoutError(`${method} 超时（${timeoutMs}ms）`))
      }, timeoutMs)

      this.pending.set(id, {
        method,
        resolve: resolve as (value: unknown) => void,
        reject,
        timer
      })

      try {
        this.child.stdin.write(frameMessage({ id, method, params }))
      } catch (err) {
        clearTimeout(timer)
        this.pending.delete(id)
        reject(err instanceof Error ? err : new Error(String(err)))
      }
    })
  }

  notify(method: string, params?: unknown): void {
    if (this.closed) return
    try {
      this.child.stdin.write(frameMessage({ method, params }))
    } catch (err) {
      this.handlers.onLog?.(`[lsp] 发送 ${method} 失败: ${String(err)}`)
    }
  }

  dispose(reason = '连接已关闭'): void {
    if (this.closed) return
    this.closed = true
    this.closeReason = reason
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer)
      pending.reject(new Error(`${reason}（${pending.method} #${id}）`))
    }
    this.pending.clear()
    this.handlers.onClose?.(reason)
  }

  private readonly onData = (chunk: Buffer): void => {
    let messages: RpcMessage[]
    try {
      messages = this.parser.push(chunk)
    } catch (err) {
      this.handlers.onLog?.(`[lsp] 协议错误: ${String(err)}`)
      this.dispose(`协议错误: ${err instanceof Error ? err.message : String(err)}`)
      return
    }
    for (const message of messages) void this.dispatch(message)
  }

  private readonly onStderr = (chunk: Buffer): void => {
    const text = chunk.toString('utf8').trim()
    if (text) this.handlers.onLog?.(`[lsp][stderr] ${text.slice(0, 2000)}`)
  }

  private readonly onExit = (code: number | null, signal: NodeJS.Signals | null): void => {
    this.dispose(`语言服务退出（code=${code ?? 'null'}, signal=${signal ?? 'null'}）`)
  }

  private readonly onError = (err: Error): void => {
    this.dispose(`语言服务启动失败: ${err.message}`)
  }

  private async dispatch(message: RpcMessage): Promise<void> {
    const isResponse =
      message.id !== undefined &&
      message.id !== null &&
      (Object.prototype.hasOwnProperty.call(message, 'result') || message.error !== undefined)

    if (isResponse) {
      const id = typeof message.id === 'number' ? message.id : Number(message.id)
      const pending = this.pending.get(id)
      if (!pending) return
      this.pending.delete(id)
      clearTimeout(pending.timer)
      if (message.error) {
        pending.reject(
          new RpcResponseError(message.error.code, message.error.message, message.error.data)
        )
      } else {
        pending.resolve(message.result)
      }
      return
    }

    if (!message.method) return

    if (message.id !== undefined && message.id !== null) {
      try {
        const result = (await this.handlers.onRequest?.(message.method, message.params)) ?? null
        this.notifyResponse(message.id, result)
      } catch (err) {
        this.notifyError(message.id, -32603, err instanceof Error ? err.message : String(err))
      }
      return
    }

    this.handlers.onNotification?.(message.method, message.params)
  }

  private notifyResponse(id: number | string, result: unknown): void {
    if (this.closed) return
    try {
      this.child.stdin.write(frameMessage({ id, result }))
    } catch (err) {
      this.handlers.onLog?.(`[lsp] 响应服务器请求失败: ${String(err)}`)
    }
  }

  private notifyError(id: number | string, code: number, message: string): void {
    if (this.closed) return
    try {
      this.child.stdin.write(frameMessage({ id, error: { code, message } }))
    } catch (err) {
      this.handlers.onLog?.(`[lsp] 响应服务器错误失败: ${String(err)}`)
    }
  }
}
