import { app, BrowserWindow, dialog } from 'electron'
import { LspManager } from '../core/lsp/manager'
import { readLspSettings, writeLspSettings } from '../core/lsp/settings'
import type { LspLanguage, LspRequest, LspSettings, LspSyncRequest } from '../../shared/lsp'
import { handle } from './guard'
import { assertInsideWorkspace, getWorkspaceRoot } from './workspace'

const MAX_CONTENT_BYTES = 6 * 1024 * 1024
const LANGUAGES = new Set<LspLanguage>(['cpp', 'python'])

let manager: LspManager | null = null

function broadcast(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload)
  }
}

function ensureManager(): LspManager {
  if (manager) return manager
  manager = new LspManager({
    root: () => getWorkspaceRoot(),
    userDataDir: app.getPath('userData'),
    appVersion: app.getVersion(),
    log: (message) => console.log(message),
    onStatus: (statuses) => broadcast('lsp:status', statuses),
    onDiagnostics: (payload) => broadcast('lsp:diagnostics', payload)
  })
  return manager
}

async function validateFile(file: unknown): Promise<string> {
  if (typeof file !== 'string' || !file) throw new Error('缺少文件路径')
  return assertInsideWorkspace(file)
}

function validateContent(content: unknown): string {
  if (typeof content !== 'string') throw new Error('缺少文件内容')
  if (Buffer.byteLength(content, 'utf8') > MAX_CONTENT_BYTES) {
    throw new Error('文件超过 6MB，暂不启用语言服务')
  }
  return content
}

function validatePosition(line: unknown, column: unknown): { line: number; column: number } {
  if (typeof line !== 'number' || typeof column !== 'number') throw new Error('缺少光标位置')
  if (!Number.isInteger(line) || !Number.isInteger(column) || line < 1 || column < 1) {
    throw new Error('光标位置非法')
  }
  return { line: Math.min(line, 10_000_000), column: Math.min(column, 10_000_000) }
}

function validateLanguage(language: unknown): LspLanguage | undefined {
  if (language === undefined || language === null) return undefined
  if (typeof language !== 'string' || !LANGUAGES.has(language as LspLanguage)) {
    throw new Error(`未知的语言服务: ${String(language)}`)
  }
  return language as LspLanguage
}

/** 语言服务路径只接受字符串：写成别的类型，后面 .trim() 会直接把 IPC 炸掉 */
function validateSettingsPatch(patch: unknown): Partial<LspSettings> {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new Error('语言服务设置格式不对')
  }
  const source = patch as Record<string, unknown>
  const next: Partial<LspSettings> = {}
  for (const key of ['clangdPath', 'pyrightPath'] as const) {
    if (source[key] === undefined) continue
    if (typeof source[key] !== 'string') throw new Error(`语言服务路径格式不对: ${key}`)
    next[key] = (source[key] as string).slice(0, 1000)
  }
  return next
}

export function registerLspIpc(): void {
  const lsp = ensureManager()

  handle('lsp:status', (_event, force?: unknown) => {
    return lsp.refreshStatus(Boolean(force))
  })

  handle('lsp:sync', async (_event, req: LspSyncRequest) => {
    if (!req) throw new Error('缺少同步请求')
    const file = await validateFile(req.file)
    const content = validateContent(req.content)
    return lsp.syncDocument({ file, content })
  })

  handle('lsp:complete', async (_event, req: LspRequest) => {
    if (!req) throw new Error('缺少补全请求')
    const file = await validateFile(req.file)
    const content = validateContent(req.content)
    const position = validatePosition(req.line, req.column)
    return lsp.completion({ file, content, ...position })
  })

  handle('lsp:hover', async (_event, req: LspRequest) => {
    if (!req) throw new Error('缺少悬停请求')
    const file = await validateFile(req.file)
    const content = validateContent(req.content)
    const position = validatePosition(req.line, req.column)
    return lsp.hover({ file, content, ...position })
  })

  handle('lsp:definition', async (_event, req: LspRequest) => {
    if (!req) throw new Error('缺少跳转请求')
    const file = await validateFile(req.file)
    const content = validateContent(req.content)
    const position = validatePosition(req.line, req.column)
    return lsp.definition({ file, content, ...position })
  })

  handle('lsp:settings', () => readLspSettings(app.getPath('userData')))

  handle('lsp:save', async (_event, patch: unknown) => {
    const next = await writeLspSettings(app.getPath('userData'), validateSettingsPatch(patch))
    await lsp.restart()
    await lsp.refreshStatus(true)
    return next
  })

  handle('lsp:restart', async (_event, language?: unknown) => {
    const target = validateLanguage(language)
    await lsp.restart(target)
    return lsp.refreshStatus(false)
  })

  handle('lsp:pick', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = {
      title: '选择语言服务可执行文件',
      properties: ['openFile' as const],
      filters: [
        { name: '可执行文件', extensions: ['exe', 'cmd', 'bat'] },
        { name: '全部文件', extensions: ['*'] }
      ]
    }
    const result = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || !result.filePaths[0]) return null
    return result.filePaths[0]
  })
}

export function disposeLsp(): void {
  manager?.disposeAll()
  manager = null
}
