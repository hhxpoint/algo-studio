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
}

export interface RunRequest {
  file: string
  lang: string
  stdin: string
  expected?: string | null
  timeLimitMs?: number
}

declare global {
  interface Window {
    api: {
      openFolder: () => Promise<WorkspaceInfo | null>
      loadTree: () => Promise<TreeNode[]>
      readFile: (target: string) => Promise<FileContent>
      writeFile: (target: string, content: string) => Promise<SaveResult>
      getRoot: () => Promise<string | null>
      loadSession: () => Promise<SessionData | null>
      saveSession: (data: SessionData) => Promise<void>
      detectToolchains: () => Promise<ToolchainInfo[]>
      runProgram: (req: RunRequest) => Promise<RunResult>
    }
  }
}
