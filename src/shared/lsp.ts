export type LspLanguage = 'cpp' | 'python'

export type LspState = 'unavailable' | 'stopped' | 'starting' | 'indexing' | 'ready' | 'error'

export interface LspStatus {
  language: LspLanguage
  label: string
  state: LspState
  command: string | null
  version: string | null
  message: string
  hint: string | null
  source: 'settings' | 'env' | 'bundled' | 'path' | 'common' | null
}

export interface LspSettings {
  clangdPath: string
  pyrightPath: string
}

export interface LspRequest {
  file: string
  content: string
  line: number
  column: number
}

export interface LspSyncRequest {
  file: string
  content: string
}

/** 渲染进程使用 1-based；主进程负责和 LSP 的 0-based 互转 */
export interface LspRange {
  startLine: number
  startColumn: number
  endLine: number
  endColumn: number
}

export interface LspCompletionItem {
  label: string
  kind: number
  detail?: string
  documentation?: string
  insertText: string
  insertTextFormat?: 1 | 2
  filterText?: string
  sortText?: string
  range?: LspRange
}

export interface LspHoverResult {
  contents: string
  range: LspRange | null
}

export interface LspLocation {
  file: string
  line: number
  column: number
}

export interface LspDiagnostic {
  file: string
  line: number
  column: number
  endLine: number
  endColumn: number
  severity: 1 | 2 | 3 | 4
  message: string
  source?: string
}

export interface LspDiagnosticsPayload {
  file: string
  diagnostics: LspDiagnostic[]
}

export const LSP_LABEL: Record<LspLanguage, string> = {
  cpp: 'C++',
  python: 'Python'
}

/** 用扩展名决定找哪个语言服务；未知扩展返回 null，不启动任何进程 */
export function lspLanguageForPath(file: string): LspLanguage | null {
  const dot = file.lastIndexOf('.')
  if (dot < 0) return null
  const ext = file.slice(dot).toLowerCase()
  if (ext === '.cpp' || ext === '.cc' || ext === '.cxx' || ext === '.c' || ext === '.h' || ext === '.hpp' || ext === '.hh') {
    return 'cpp'
  }
  if (ext === '.py') return 'python'
  return null
}
