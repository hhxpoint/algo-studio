import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type {
  LspCompletionItem,
  LspDiagnostic,
  LspDiagnosticsPayload,
  LspHoverResult,
  LspLanguage,
  LspLocation,
  LspRange,
  LspRequest,
  LspSettings,
  LspStatus,
  LspSyncRequest
} from '../../../shared/lsp'
import { LSP_LABEL, lspLanguageForPath } from '../../../shared/lsp'
import { RpcConnection, RpcResponseError } from './jsonrpc'
import {
  entriesFor,
  readCompileDb,
  scanCppFiles,
  writeCompileDb,
  type CompileEntry
} from './compile-db'
import { clangdArgs, detectServer, resolveGxx, sourceLabel, type DetectedServer } from './servers'
import { readLspSettings } from './settings'
import { killTree } from '../runner'
import { withToolchainPath } from '../toolchains'

const LANGUAGES: LspLanguage[] = ['cpp', 'python']
const MAX_LSP_FILE_BYTES = 6 * 1024 * 1024

export interface LspManagerOptions {
  root: () => string | null
  userDataDir: string
  env?: NodeJS.ProcessEnv
  log?: (message: string) => void
  onStatus?: (statuses: LspStatus[]) => void
  onDiagnostics?: (payload: LspDiagnosticsPayload) => void
  detect?: (
    language: LspLanguage,
    settings: LspSettings
  ) => Promise<{ server: DetectedServer | null; hint: string | null }>
  resolveGxx?: (env: NodeJS.ProcessEnv) => Promise<string | null>
  readinessTimeoutMs?: number
  appVersion?: string
}

interface OpenDoc {
  version: number
  content: string
}

interface Session {
  language: LspLanguage
  server: DetectedServer
  proc: ChildProcessWithoutNullStreams
  rpc: RpcConnection
  status: LspStatus
  docs: Map<string, OpenDoc>
  ready: boolean
  readyWaiters: Set<() => void>
  readyTimer: NodeJS.Timeout | null
  dbDir: string | null
  dbFiles: Set<string>
  dbEntries: CompileEntry[]
  dbQueue: Promise<void>
  needsDbRefresh: boolean
  gxx: string | null
  completionSettled: boolean
  closing: boolean
  disposed: boolean
}

function defaultStatus(language: LspLanguage): LspStatus {
  return {
    language,
    label: LSP_LABEL[language],
    state: 'stopped',
    command: null,
    version: null,
    message: '尚未检测语言服务',
    hint: null,
    source: null
  }
}

function samePath(a: string, b: string): boolean {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b
}

function inside(root: string, file: string): boolean {
  const rel = path.relative(root, path.resolve(file))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

function toRange(range: {
  start: { line: number; character: number }
  end: { line: number; character: number }
}): LspRange {
  return {
    startLine: range.start.line + 1,
    startColumn: range.start.character + 1,
    endLine: range.end.line + 1,
    endColumn: range.end.character + 1
  }
}

function documentationText(doc: unknown): string | undefined {
  if (typeof doc === 'string') return doc
  if (doc && typeof doc === 'object' && 'value' in doc && typeof (doc as { value: unknown }).value === 'string') {
    return (doc as { value: string }).value
  }
  return undefined
}

function hoverText(contents: unknown): string | null {
  if (typeof contents === 'string') return contents
  if (Array.isArray(contents)) {
    const parts = contents
      .map((item) => {
        if (typeof item === 'string') return item
        if (item && typeof item === 'object' && 'value' in item) {
          const value = String((item as { value: unknown }).value)
          const language =
            'language' in item && typeof (item as { language?: unknown }).language === 'string'
              ? (item as { language: string }).language
              : ''
          return language ? `\`\`\`${language}\n${value}\n\`\`\`` : value
        }
        return ''
      })
      .filter(Boolean)
    return parts.length ? parts.join('\n\n') : null
  }
  if (contents && typeof contents === 'object' && 'value' in contents) {
    return String((contents as { value: unknown }).value)
  }
  return null
}

/** Windows 下路径大小写不敏感，Set 查找统一用小写 */
function dbKey(file: string): string {
  return process.platform === 'win32' ? file.toLowerCase() : file
}

/**
 * Windows 上 npm 全局安装的 pyright-langserver 是 .cmd 批处理，直接 spawn 会 ENOENT。
 * 交给 cmd.exe 执行；命令来自用户设置/自动探测，不是渲染进程输入。
 */
function spawnServer(
  command: string,
  args: string[],
  options: Parameters<typeof spawn>[2]
): ChildProcessWithoutNullStreams {
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(command)) {
    const quote = (value: string): string =>
      /[\s"]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
    const line = [command, ...args].map(quote).join(' ')
    const comspec = process.env['ComSpec'] || 'cmd.exe'
    return spawn(comspec, ['/d', '/s', '/c', line], {
      ...options,
      windowsVerbatimArguments: true
    }) as ChildProcessWithoutNullStreams
  }
  return spawn(command, args, options) as ChildProcessWithoutNullStreams
}

export class LspManager {
  private readonly options: LspManagerOptions
  private readonly env: NodeJS.ProcessEnv
  private readonly sessions = new Map<LspLanguage, Session>()
  private readonly statuses = new Map<LspLanguage, LspStatus>()
  private readonly detection = new Map<LspLanguage, { server: DetectedServer | null; hint: string | null }>()
  private rootAtStart: string | null = null
  private disposed = false

  constructor(options: LspManagerOptions) {
    this.options = options
    this.env = options.env ?? process.env
    for (const language of LANGUAGES) this.statuses.set(language, defaultStatus(language))
  }

  getStatus(): LspStatus[] {
    this.ensureRoot()
    return LANGUAGES.map((language) => this.statuses.get(language) ?? defaultStatus(language))
  }

  /** 检测（不启动进程）。force=true 会丢掉检测缓存并停掉现有会话。 */
  async refreshStatus(force = false): Promise<LspStatus[]> {
    this.ensureRoot()
    if (force) {
      this.disposeSessions('重新检测语言服务')
      this.detection.clear()
      for (const language of LANGUAGES) this.statuses.set(language, defaultStatus(language))
    }

    const settings = await readLspSettings(this.options.userDataDir)
    for (const language of LANGUAGES) {
      const session = this.sessions.get(language)
      if (session && !session.disposed) continue

      try {
        const { server, hint } = await this.detectFor(language, settings)
        const status: LspStatus = server
          ? {
              language,
              label: LSP_LABEL[language],
              state: 'stopped',
              command: server.command,
              version: server.version,
              message: `已找到 ${path.basename(server.command)}，首次打开文件时启动`,
              hint,
              source: server.source
            }
          : {
              language,
              label: LSP_LABEL[language],
              state: 'unavailable',
              command: null,
              version: null,
              message: hint ?? '未找到语言服务',
              hint,
              source: null
            }
        this.statuses.set(language, status)
      } catch (err) {
        this.statuses.set(language, {
          ...defaultStatus(language),
          state: 'error',
          message: err instanceof Error ? err.message : String(err)
        })
      }
    }
    this.emitStatus()
    return this.getStatus()
  }

  async syncDocument(req: LspSyncRequest): Promise<LspStatus | null> {
    const language = lspLanguageForPath(req.file)
    if (!language) return null
    const session = await this.ensureSession(language)
    if (!session) return this.statuses.get(language) ?? null
    await this.syncDoc(session, req.file, req.content)
    return session.status
  }

  async completion(req: LspRequest): Promise<LspCompletionItem[]> {
    const session = await this.prepare(req)
    if (!session) return []
    const uri = pathToFileURL(req.file).href
    try {
      // clangd 有时先发诊断、后建完补全索引；第一次请求可能合法地返回空。
      // 首次最多等 1.8s 重试，拿到过结果或确认空之后不再拖慢后续请求。
      for (let attempt = 0; attempt < 4; attempt++) {
        const result = (await session.rpc.request(
          'textDocument/completion',
          {
            textDocument: { uri },
            position: { line: req.line - 1, character: req.column - 1 },
            context: { triggerKind: 1 }
          },
          7000
        )) as
          | { items?: unknown[] }
          | unknown[]
          | null
        const rawItems = Array.isArray(result) ? result : (result?.items ?? [])
        const items = rawItems
          .map((item) => this.mapCompletion(item))
          .filter((item): item is LspCompletionItem => Boolean(item))
        if (items.length > 0) {
          session.completionSettled = true
          return items
        }
        if (session.completionSettled) return items
        await new Promise((resolve) => setTimeout(resolve, 600))
      }
      session.completionSettled = true
      return []
    } catch (err) {
      this.logRequestError(session, 'completion', err)
      return []
    }
  }

  async hover(req: LspRequest): Promise<LspHoverResult | null> {
    const session = await this.prepare(req)
    if (!session) return null
    const uri = pathToFileURL(req.file).href
    try {
      const result = (await session.rpc.request(
        'textDocument/hover',
        {
          textDocument: { uri },
          position: { line: req.line - 1, character: req.column - 1 }
        },
        5000
      )) as { contents?: unknown; range?: { start: { line: number; character: number }; end: { line: number; character: number } } } | null
      if (!result) return null
      const contents = hoverText(result.contents)
      if (!contents) return null
      return { contents, range: result.range ? toRange(result.range) : null }
    } catch (err) {
      this.logRequestError(session, 'hover', err)
      return null
    }
  }

  async definition(req: LspRequest): Promise<LspLocation[]> {
    const session = await this.prepare(req)
    if (!session) return []
    const root = this.rootAtStart
    if (!root) return []
    const uri = pathToFileURL(req.file).href
    try {
      const result = (await session.rpc.request(
        'textDocument/definition',
        {
          textDocument: { uri },
          position: { line: req.line - 1, character: req.column - 1 }
        },
        5000
      )) as unknown
      return this.mapLocations(result, root)
    } catch (err) {
      this.logRequestError(session, 'definition', err)
      return []
    }
  }

  async restart(language?: LspLanguage): Promise<LspStatus[]> {
    const target = language ? [language] : LANGUAGES
    for (const item of target) {
      const session = this.sessions.get(item)
      if (session) this.disposeSession(session, '手动重启')
      this.statuses.set(item, {
        ...defaultStatus(item),
        state: 'stopped',
        message: '已重启，等待下一次请求'
      })
    }
    this.detection.clear()
    this.emitStatus()
    return this.getStatus()
  }

  disposeAll(): void {
    this.disposed = true
    this.disposeSessions('应用退出')
  }

  private ensureRoot(): string | null {
    const root = this.options.root()
    if (root !== this.rootAtStart) {
      this.rootAtStart = root
      this.disposeSessions('工作区已切换')
      this.detection.clear()
      for (const language of LANGUAGES) this.statuses.set(language, defaultStatus(language))
      this.emitStatus()
    }
    return root
  }

  private async detectFor(
    language: LspLanguage,
    settings: LspSettings
  ): Promise<{ server: DetectedServer | null; hint: string | null }> {
    const cached = this.detection.get(language)
    if (cached) return cached
    const result = this.options.detect
      ? await this.options.detect(language, settings)
      : await detectServer(language, { settings, env: this.env })
    this.detection.set(language, result)
    return result
  }

  private async ensureSession(language: LspLanguage): Promise<Session | null> {
    const root = this.ensureRoot()
    if (!root || this.disposed) return null

    const existing = this.sessions.get(language)
    if (existing && !existing.disposed && !existing.closing) return existing

    const settings = await readLspSettings(this.options.userDataDir)
    const { server, hint } = await this.detectFor(language, settings)
    if (!server) {
      this.statuses.set(language, {
        language,
        label: LSP_LABEL[language],
        state: 'unavailable',
        command: null,
        version: null,
        message: hint ?? '未找到语言服务',
        hint,
        source: null
      })
      this.emitStatus()
      return null
    }

    const status: LspStatus = {
      language,
      label: LSP_LABEL[language],
      state: 'starting',
      command: server.command,
      version: server.version,
      message: `正在启动 ${path.basename(server.command)}…`,
      hint,
      source: server.source
    }
    this.statuses.set(language, status)
    this.emitStatus()

    let gxx: string | null = null
    let dbDir: string | null = null
    let dbFiles = new Set<string>()
    let dbEntries: CompileEntry[] = []
    let needsDbRefresh = false
    let args = server.args

    if (language === 'cpp' && server.version !== 'fake') {
      try {
        gxx = this.options.resolveGxx
          ? await this.options.resolveGxx(this.env)
          : await resolveGxx(this.env)
        const hash = createHash('sha1').update(root.toLowerCase()).digest('hex').slice(0, 10)
        dbDir = path.join(this.options.userDataDir, 'lsp', `clangd-${hash}`)
        // 上次落盘的数据库先直接用：clangd 可以立刻启动，
        // 全量刷新放到后台做，首屏不再等几千个文件扫完。
        const cached = await readCompileDb(dbDir)
        if (cached) {
          dbEntries = cached
          dbFiles = new Set(cached.map((entry) => dbKey(entry.file)))
          needsDbRefresh = true
        } else {
          const files = await scanCppFiles(root)
          dbEntries = entriesFor(root, files, gxx ?? 'g++')
          dbFiles = new Set(files.map(dbKey))
          await writeCompileDb(dbDir, dbEntries)
        }
      } catch (err) {
        this.options.log?.(`[lsp] 编译数据库准备失败: ${String(err)}`)
        dbDir = null
      }
      args = clangdArgs(server, gxx, dbDir)
    }

    let proc: ChildProcessWithoutNullStreams
    // clangd 会给 PCH 建临时文件。不要依赖系统 TEMP（受限环境可能无写权限），
    // 统一放到 userData 下，退出后也不污染用户目录之外的路径。
    const tempDir = path.join(this.options.userDataDir, 'lsp', 'tmp')
    try {
      await fs.mkdir(tempDir, { recursive: true })
    } catch (err) {
      this.options.log?.(`[lsp] 临时目录创建失败，沿用系统 TEMP: ${String(err)}`)
    }
    try {
      proc = spawnServer(server.command, args, {
        cwd: root,
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: {
          ...withToolchainPath(this.env),
          ...server.env,
          TMP: tempDir,
          TEMP: tempDir,
          TMPDIR: tempDir
        }
      })
    } catch (err) {
      this.statuses.set(language, {
        ...status,
        state: 'error',
        message: `启动失败: ${err instanceof Error ? err.message : String(err)}`
      })
      this.emitStatus()
      return null
    }

    // 服务进程被 kill 后 stdin 的 EPIPE 不应该把主进程带崩
    proc.stdin.on('error', () => {})

    const session: Session = {
      language,
      server,
      proc,
      rpc: null as unknown as RpcConnection,
      status,
      docs: new Map(),
      ready: false,
      readyWaiters: new Set(),
      readyTimer: null,
      dbDir,
      dbFiles,
      dbEntries,
      dbQueue: Promise.resolve(),
      needsDbRefresh,
      gxx,
      completionSettled: false,
      closing: false,
      disposed: false
    }

    session.rpc = new RpcConnection(proc, {
      onNotification: (method, params) => this.onNotification(session, method, params),
      onRequest: (method, params) => this.onServerRequest(session, method, params),
      onClose: (reason) => this.onSessionClosed(session, reason),
      onLog: (message) => this.options.log?.(message)
    })

    this.sessions.set(language, session)

    try {
      const rootUri = pathToFileURL(root).href
      await session.rpc.request(
        'initialize',
        {
          processId: process.pid,
          clientInfo: { name: 'algo-studio', version: this.options.appVersion ?? '0.0.0' },
          rootUri,
          rootPath: root,
          workspaceFolders: [{ uri: rootUri, name: path.basename(root) }],
          capabilities: {
            textDocument: {
              synchronization: { dynamicRegistration: false },
              completion: {
                completionItem: {
                  snippetSupport: true,
                  documentationFormat: ['markdown', 'plaintext']
                }
              },
              hover: { contentFormat: ['markdown', 'plaintext'] },
              definition: {},
              publishDiagnostics: {}
            },
            workspace: { configuration: true, workspaceFolders: true }
          }
        },
        20_000
      )
      session.rpc.notify('initialized', {})
    } catch (err) {
      this.options.log?.(`[lsp] ${language} 初始化失败: ${String(err)}`)
      this.statuses.set(language, {
        ...session.status,
        state: 'error',
        message: `初始化失败: ${err instanceof Error ? err.message : String(err)}`
      })
      this.emitStatus()
      this.disposeSession(session, '初始化失败')
      return null
    }

    session.status = {
      ...session.status,
      state: 'indexing',
      message: language === 'cpp' ? 'clangd 正在建索引…' : 'pyright 正在初始化…'
    }
    this.statuses.set(language, session.status)
    this.emitStatus()

    if (language === 'python') {
      this.markReady(session)
    } else {
      const timeout = this.options.readinessTimeoutMs ?? 4000
      session.readyTimer = setTimeout(() => this.markReady(session), timeout)
      session.readyTimer.unref?.()
      if (session.needsDbRefresh) {
        // 用缓存数据库先跑起来，空闲后再对一次全量文件列表，避免外部新增文件永远进不来
        const timer = setTimeout(() => void this.refreshCompileDb(session), 1500)
        timer.unref?.()
      }
    }

    return session
  }

  private async prepare(req: LspRequest): Promise<Session | null> {
    if (!req || typeof req.file !== 'string') return null
    if (Buffer.byteLength(req.content, 'utf8') > MAX_LSP_FILE_BYTES) return null
    const language = lspLanguageForPath(req.file)
    if (!language) return null
    const session = await this.ensureSession(language)
    if (!session) return null
    await this.syncDoc(session, req.file, req.content)
    await this.awaitReady(session)
    return session
  }

  private async syncDoc(session: Session, file: string, content: string): Promise<void> {
    if (session.disposed || session.closing) return
    const existing = session.docs.get(file)
    if (existing && existing.content === content) return

    // clangd 只为启动时已知的文件建了 compile_commands；新文件只追加这一条，
    // 不再为「打开一个新文件」把整个工作区重扫一遍。
    if (
      session.language === 'cpp' &&
      session.dbDir &&
      !session.dbFiles.has(dbKey(file)) &&
      this.rootAtStart
    ) {
      session.dbFiles.add(dbKey(file))
      session.dbEntries.push(...entriesFor(this.rootAtStart, [file], session.gxx ?? 'g++'))
      try {
        await this.enqueueDbWrite(session)
      } catch (err) {
        this.options.log?.(`[lsp] 追加编译数据库失败: ${String(err)}`)
      }
    }

    const uri = pathToFileURL(file).href
    if (!existing) {
      const version = 1
      session.docs.set(file, { version, content })
      session.rpc.notify('textDocument/didOpen', {
        textDocument: {
          uri,
          languageId: session.language === 'python' ? 'python' : 'cpp',
          version,
          text: content
        }
      })
      return
    }

    const version = existing.version + 1
    session.docs.set(file, { version, content })
    session.rpc.notify('textDocument/didChange', {
      textDocument: { uri, version },
      contentChanges: [{ text: content }]
    })
  }

  private async awaitReady(session: Session): Promise<void> {
    if (session.ready || session.disposed) return
    await new Promise<void>((resolve) => {
      let settled = false
      const done = (): void => {
        if (settled) return
        settled = true
        session.readyWaiters.delete(done)
        resolve()
      }
      session.readyWaiters.add(done)
      const timer = setTimeout(done, (this.options.readinessTimeoutMs ?? 4000) + 1000)
      timer.unref?.()
    })
  }

  private markReady(session: Session): void {
    if (session.ready || session.disposed) return
    session.ready = true
    if (session.readyTimer) {
      clearTimeout(session.readyTimer)
      session.readyTimer = null
    }
    session.status = {
      ...session.status,
      state: 'ready',
      message: session.language === 'cpp' ? 'clangd 已就绪' : 'pyright 已就绪'
    }
    this.statuses.set(session.language, session.status)
    for (const resolve of session.readyWaiters) resolve()
    session.readyWaiters.clear()
    this.emitStatus()
  }

  private onNotification(session: Session, method: string, params: unknown): void {
    if (method === 'textDocument/publishDiagnostics') {
      const payload = params as {
        uri?: unknown
        diagnostics?: unknown
      }
      if (typeof payload?.uri !== 'string' || !Array.isArray(payload.diagnostics)) return

      let file: string
      try {
        file = fileURLToPath(payload.uri)
      } catch {
        return
      }
      if (!this.rootAtStart || !inside(this.rootAtStart, file)) return

      const diagnostics: LspDiagnostic[] = []
      for (const raw of payload.diagnostics) {
        const item = raw as {
          range?: { start: { line: number; character: number }; end: { line: number; character: number } }
          severity?: number
          message?: unknown
          source?: unknown
        }
        if (!item || typeof item.message !== 'string' || !item.range) continue
        const range = toRange(item.range)
        diagnostics.push({
          file,
          line: range.startLine,
          column: range.startColumn,
          endLine: range.endLine,
          endColumn: range.endColumn,
          severity: (item.severity === 2 ? 2 : item.severity === 3 ? 3 : item.severity === 4 ? 4 : 1) as
            | 1
            | 2
            | 3
            | 4,
          message: item.message,
          source: typeof item.source === 'string' ? item.source : undefined
        })
      }

      if (session.docs.has(file)) this.markReady(session)
      this.options.onDiagnostics?.({ file, diagnostics })
      return
    }

    if (method === 'window/logMessage' || method === 'window/showMessage') {
      const message = (params as { message?: unknown })?.message
      if (typeof message === 'string') this.options.log?.(`[lsp][${session.language}] ${message}`)
    }
  }

  private async onServerRequest(
    session: Session,
    method: string,
    params: unknown
  ): Promise<unknown> {
    if (method === 'workspace/configuration') {
      const items = (params as { items?: unknown[] })?.items
      return Array.isArray(items) ? items.map(() => null) : []
    }
    if (method === 'workspace/workspaceFolders') {
      if (!this.rootAtStart) return null
      return [
        {
          uri: pathToFileURL(this.rootAtStart).href,
          name: path.basename(this.rootAtStart)
        }
      ]
    }
    if (method === 'workspace/applyEdit') {
      return { applied: false, failureReason: 'Algo Studio 暂不支持工作区编辑' }
    }
    if (method === 'client/registerCapability' || method === 'client/unregisterCapability') {
      return null
    }
    if (method === 'window/workDoneProgress/create') {
      return null
    }
    this.options.log?.(`[lsp][${session.language}] 未处理的服务器请求: ${method}`)
    return null
  }

  private onSessionClosed(session: Session, reason: string): void {
    if (session.disposed || session.closing) return
    session.disposed = true
    if (session.readyTimer) {
      clearTimeout(session.readyTimer)
      session.readyTimer = null
    }
    for (const resolve of session.readyWaiters) resolve()
    session.readyWaiters.clear()

    if (this.sessions.get(session.language) === session) {
      this.sessions.delete(session.language)
    }
    session.status = {
      ...session.status,
      state: 'error',
      message: reason
    }
    this.statuses.set(session.language, session.status)
    this.emitStatus()
    if (session.proc.pid) killTree(session.proc.pid)
  }

  private disposeSession(session: Session, reason: string): void {
    if (session.disposed) return
    session.closing = true
    session.disposed = true
    if (session.readyTimer) {
      clearTimeout(session.readyTimer)
      session.readyTimer = null
    }
    for (const resolve of session.readyWaiters) resolve()
    session.readyWaiters.clear()
    try {
      session.rpc.notify('shutdown')
      session.rpc.notify('exit')
    } catch {
      // 进程可能已经没了
    }
    session.rpc.dispose(reason)
    if (session.proc.pid) killTree(session.proc.pid)
    if (this.sessions.get(session.language) === session) {
      this.sessions.delete(session.language)
    }
  }

  private disposeSessions(reason: string): void {
    for (const session of [...this.sessions.values()]) {
      this.disposeSession(session, reason)
    }
    for (const language of LANGUAGES) {
      const current = this.statuses.get(language)
      if (!current || current.state === 'ready' || current.state === 'starting' || current.state === 'indexing') {
        this.statuses.set(language, { ...(current ?? defaultStatus(language)), state: 'stopped' })
      }
    }
  }

  private mapCompletion(raw: unknown): LspCompletionItem | null {
    if (!raw || typeof raw !== 'object') return null
    const item = raw as {
      label?: unknown
      kind?: unknown
      detail?: unknown
      documentation?: unknown
      insertText?: unknown
      insertTextFormat?: unknown
      filterText?: unknown
      sortText?: unknown
      textEdit?: { newText?: unknown; range?: { start: { line: number; character: number }; end: { line: number; character: number } } }
      range?: { start: { line: number; character: number }; end: { line: number; character: number } }
    }
    let label = ''
    if (typeof item.label === 'string') label = item.label
    else if (item.label && typeof item.label === 'object' && 'label' in item.label) {
      label = String((item.label as { label: unknown }).label)
    }
    if (!label) return null

    const textEditText = typeof item.textEdit?.newText === 'string' ? item.textEdit.newText : null
    const insertText =
      textEditText ??
      (typeof item.insertText === 'string' ? item.insertText : label)
    const rangeSource = item.textEdit?.range ?? item.range

    return {
      label,
      kind: typeof item.kind === 'number' ? item.kind : 1,
      detail: typeof item.detail === 'string' ? item.detail : undefined,
      documentation: documentationText(item.documentation),
      insertText,
      insertTextFormat: item.insertTextFormat === 2 ? 2 : 1,
      filterText: typeof item.filterText === 'string' ? item.filterText : undefined,
      sortText: typeof item.sortText === 'string' ? item.sortText : undefined,
      range: rangeSource ? toRange(rangeSource) : undefined
    }
  }

  private mapLocations(raw: unknown, root: string): LspLocation[] {
    const items = Array.isArray(raw) ? raw : raw ? [raw] : []
    const out: LspLocation[] = []
    for (const item of items) {
      if (!item || typeof item !== 'object') continue
      const location = item as {
        uri?: unknown
        targetUri?: unknown
        range?: { start: { line: number; character: number } }
        targetSelectionRange?: { start: { line: number; character: number } }
        targetRange?: { start: { line: number; character: number } }
      }
      const uri = typeof location.targetUri === 'string' ? location.targetUri : location.uri
      if (typeof uri !== 'string') continue
      let file: string
      try {
        file = fileURLToPath(uri)
      } catch {
        continue
      }
      if (!inside(root, file)) continue
      const start = location.targetSelectionRange?.start ?? location.range?.start ?? location.targetRange?.start
      if (!start) continue
      const locationOut: LspLocation = { file, line: start.line + 1, column: start.character + 1 }
      if (!out.some((x) => samePath(x.file, locationOut.file) && x.line === locationOut.line && x.column === locationOut.column)) {
        out.push(locationOut)
      }
    }
    return out
  }

  /** 写盘串行化：后台刷新与「新文件追加」可能同时发生，不能让两次写交错 */
  private enqueueDbWrite(session: Session): Promise<void> {
    const dir = session.dbDir
    if (!dir) return Promise.resolve()
    const snapshot = session.dbEntries.slice()
    const next = session.dbQueue
      .then(() => writeCompileDb(dir, snapshot))
      .catch((err) => {
        this.options.log?.(`[lsp] 写编译数据库失败: ${String(err)}`)
      })
    session.dbQueue = next
    return next
  }

  private async refreshCompileDb(session: Session): Promise<void> {
    if (session.disposed || session.closing || !session.dbDir || !this.rootAtStart) return
    session.needsDbRefresh = false
    try {
      const files = await scanCppFiles(this.rootAtStart)
      if (session.disposed || session.closing) return
      const same =
        files.length === session.dbFiles.size && files.every((file) => session.dbFiles.has(dbKey(file)))
      if (same) return
      session.dbFiles = new Set(files.map(dbKey))
      session.dbEntries = entriesFor(this.rootAtStart, files, session.gxx ?? 'g++')
      await this.enqueueDbWrite(session)
    } catch (err) {
      this.options.log?.(`[lsp] 刷新编译数据库失败: ${String(err)}`)
    }
  }

  private logRequestError(session: Session, method: string, err: unknown): void {
    const message =
      err instanceof RpcResponseError
        ? `${err.message}（code=${err.code}）`
        : err instanceof Error
          ? err.message
          : String(err)
    this.options.log?.(`[lsp][${session.language}] ${method} 失败: ${message}`)
    if (err instanceof RpcResponseError && err.code === -32601) {
      session.status = {
        ...session.status,
        message: `服务器不支持 ${method}`
      }
      this.statuses.set(session.language, session.status)
      this.emitStatus()
    }
  }

  private emitStatus(): void {
    this.options.onStatus?.(this.getStatus())
  }
}
