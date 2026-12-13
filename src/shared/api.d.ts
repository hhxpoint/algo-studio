import type {
  LspCompletionItem,
  LspDiagnosticsPayload,
  LspHoverResult,
  LspLanguage,
  LspLocation,
  LspRequest,
  LspSettings,
  LspStatus,
  LspSyncRequest
} from './lsp'
import type { UpdateStatus } from './update'

export interface TreeNode {
  name: string
  path: string
  type: 'dir' | 'file'
  children?: TreeNode[]
}

export interface WorkspaceInfo {
  root: string
  name: string
  tree: TreeNode[]
}

export interface FileContent {
  path: string
  content: string
}

export interface SaveResult {
  path: string
  bytes: number
}

export interface SessionData {
  version: 1
  root: string | null
  tabs: string[]
  active: string | null
  cursor: { path: string; line: number; column: number } | null
}

export type LangId = 'cpp' | 'python' | 'java' | 'rust'

export interface ToolchainInfo {
  id: LangId
  label: string
  available: boolean
  command: string
  version?: string
  hint?: string
  bundled?: boolean
}

export type RunStatus = 'AC' | 'WA' | 'TLE' | 'RE' | 'CE' | 'OK'

export interface RunResult {
  status: RunStatus
  stdout: string
  stderr: string
  compileOutput: string
  exitCode: number | null
  timeMs: number
  truncated: boolean
  compileMs?: number
  runMs?: number
  cached?: boolean
}

export interface RunRequest {
  file: string
  lang: string
  stdin: string
  expected?: string | null
  timeLimitMs?: number
}

export type OjId = 'library' | 'leetcode' | 'luogu'

export interface ProblemBrief {
  id: string
  title: string
  slug: string
  difficulty: string
  paidOnly?: boolean
  tags?: string[]
}

export interface ProblemSample {
  input: string
  output: string
}

export interface ProblemDetail extends ProblemBrief {
  content: string
  samples: ProblemSample[]
  codeTemplates: Record<string, string>
  /** 在线题目的原页面；内置题库没有 */
  url: string
  /** 题目的提示（有才给） */
  hint?: string
  /** 时限（毫秒）。内置题库按数据规模定，在线题目没有这个信息 */
  timeLimitMs?: number
}

export interface CreateProblemResult {
  dir: string
  /** 这次真正写下去的文件 */
  files: string[]
  /** 已经存在、因此没有动的文件（不覆盖已有题解） */
  skipped: string[]
}

export interface SyncSettings {
  owner: string
  repo: string
  branch: string
  intervalMinutes: number
  hasToken: boolean
  enabled: boolean
}

/**
 * 修改同步设置。没提供的字段保持原样；token 留空表示不修改；
 * clearToken 为 true 时删掉本机保存的令牌。主进程会逐字段校验，不合法就整份拒绝。
 */
export type SyncSettingsPatch = Partial<SyncSettings> & { token?: string; clearToken?: boolean }

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'ok' | 'error' | 'disabled'
  message: string
  lastSyncAt: string | null
  lastCommit: string | null
  pendingFiles: number | null
}

declare global {
  interface Window {
    api: {
      openFolder: () => Promise<WorkspaceInfo | null>
      loadTree: () => Promise<TreeNode[]>
      readFile: (target: string) => Promise<FileContent>
      writeFile: (target: string, content: string) => Promise<SaveResult>
      getRoot: () => Promise<string | null>
      onTreeChanged: (handler: () => void) => () => void
      loadSession: () => Promise<SessionData | null>
      saveSession: (data: SessionData) => Promise<void>
      setWindowChrome: (chrome: { background: string; symbol: string }) => Promise<void>
      detectToolchains: () => Promise<ToolchainInfo[]>
      runProgram: (req: RunRequest) => Promise<RunResult>
      ojSearch: (oj: OjId, keyword: string) => Promise<ProblemBrief[]>
      ojFetch: (oj: OjId, id: string) => Promise<ProblemDetail>
      ojCreate: (oj: OjId, id: string) => Promise<CreateProblemResult>
      syncSettings: () => Promise<SyncSettings>
      syncStatus: () => Promise<SyncStatus>
      syncSave: (patch: SyncSettingsPatch) => Promise<SyncSettings>
      syncNow: () => Promise<SyncStatus>
      syncTest: (patch?: SyncSettingsPatch) => Promise<{
        login: string
        private: boolean
      }>
      lspStatus: (force?: boolean) => Promise<LspStatus[]>
      lspSync: (req: LspSyncRequest) => Promise<LspStatus | null>
      lspComplete: (req: LspRequest) => Promise<LspCompletionItem[]>
      lspHover: (req: LspRequest) => Promise<LspHoverResult | null>
      lspDefinition: (req: LspRequest) => Promise<LspLocation[]>
      lspSettings: () => Promise<LspSettings>
      lspSave: (patch: Partial<LspSettings>) => Promise<LspSettings>
      lspRestart: (language?: LspLanguage) => Promise<LspStatus[]>
      lspPick: () => Promise<string | null>
      onLspStatus: (handler: (statuses: LspStatus[]) => void) => () => void
      onLspDiagnostics: (handler: (payload: LspDiagnosticsPayload) => void) => () => void
      updateStatus: () => Promise<UpdateStatus | null>
      updateCheck: () => Promise<UpdateStatus | null>
      updateDownload: () => Promise<UpdateStatus | null>
      updateInstall: () => Promise<UpdateStatus | null>
      onUpdateStatus: (handler: (status: UpdateStatus) => void) => () => void
      smokeMode: boolean
      /** 关窗口前主进程的问询：check = 有几个没保存的；save = 把没保存的都写盘后还剩几个 */
      onCloseRequest: (
        handler: (action: 'check' | 'save') => Promise<{ dirty: number; error?: string | null }>
      ) => () => void
      onSyncStatus: (handler: (status: SyncStatus) => void) => () => void
    }
  }
}
