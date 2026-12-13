import { app, BrowserWindow, safeStorage } from 'electron'
import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import { getWorkspaceRoot } from '../../ipc/workspace'
import { testEnv } from '../test-hooks'
import { checkAccess, pushChanges, type GithubConfig } from './github'
import { collectChanges, type FileState } from './files'

export interface SyncSettings {
  owner: string
  repo: string
  branch: string
  intervalMinutes: number
  hasToken: boolean
  enabled: boolean
}

export interface SyncStatus {
  state: 'idle' | 'syncing' | 'ok' | 'error' | 'disabled'
  message: string
  lastSyncAt: string | null
  lastCommit: string | null
  pendingFiles: number | null
}

interface StoredSettings {
  owner: string
  repo: string
  branch: string
  intervalMinutes: number
  enabled: boolean
  tokenEnc: string | null
}

interface StoredState {
  repoKey: string
  files: FileState
  lastCommit: string | null
  lastSyncAt: string | null
}

const DEFAULT_SETTINGS: StoredSettings = {
  owner: '',
  repo: 'algo-solutions',
  branch: 'main',
  intervalMinutes: 5,
  enabled: false,
  tokenEnc: null
}

let settings: StoredSettings | null = null
let state: StoredState | null = null
let status: SyncStatus = {
  state: 'disabled',
  message: '同步未开启',
  lastSyncAt: null,
  lastCommit: null,
  pendingFiles: null
}
let timer: NodeJS.Timeout | null = null
let inFlight = false

function settingsPath(): string {
  return join(app.getPath('userData'), 'sync-settings.json')
}
function statePath(): string {
  return join(app.getPath('userData'), 'sync-state.json')
}

async function readJson<T>(path: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(path, 'utf8')) as T
  } catch {
    return fallback
  }
}

async function writeJson(path: string, value: unknown): Promise<void> {
  await fs.mkdir(dirname(path), { recursive: true })
  const tmp = `${path}.tmp`
  await fs.writeFile(tmp, JSON.stringify(value, null, 2), 'utf8')
  await fs.rename(tmp, path)
}

function encryptToken(token: string): string | null {
  if (!token) return null
  if (safeStorage.isEncryptionAvailable()) {
    return `dpapi:${safeStorage.encryptString(token).toString('base64')}`
  }
  // 没有系统密钥环就别假装安全，只做 base64 并让 UI 提示
  return `plain:${Buffer.from(token, 'utf8').toString('base64')}`
}

function decryptToken(enc: string | null): string {
  if (!enc) return ''
  const [kind, payload] = enc.split(':')
  try {
    if (kind === 'dpapi') return safeStorage.decryptString(Buffer.from(payload, 'base64'))
    if (kind === 'plain') return Buffer.from(payload, 'base64').toString('utf8')
  } catch {
    // 换了机器或密钥环变了，解不开就当没配
  }
  return ''
}

function maskToken(enc: string | null): boolean {
  return Boolean(decryptToken(enc))
}

export async function loadSettings(): Promise<void> {
  settings = await readJson<StoredSettings>(settingsPath(), DEFAULT_SETTINGS)
  state = await readJson<StoredState | null>(statePath(), null)
  // 冒烟 / 联调用：token 来自环境变量，不落盘，只在本次运行内生效。
  // 正式安装包里读不到这几个开关——否则一个环境变量就能让安装包拿指定的 token 去同步
  const env = testEnv('ALGO_SYNC_TOKEN')
  if (env) {
    settings.tokenEnc = encryptToken(env)
    settings.owner = testEnv('ALGO_SYNC_OWNER') ?? settings.owner
    settings.repo = testEnv('ALGO_SYNC_REPO') ?? settings.repo
    settings.enabled = true
  }
  refreshStatus()
}

export function getSettings(): SyncSettings {
  const s = settings ?? DEFAULT_SETTINGS
  return {
    owner: s.owner,
    repo: s.repo,
    branch: s.branch,
    intervalMinutes: s.intervalMinutes,
    hasToken: maskToken(s.tokenEnc),
    enabled: s.enabled
  }
}

export function getStatus(): SyncStatus {
  return status
}

export async function saveSettings(patch: Partial<SyncSettings> & { token?: string }): Promise<SyncSettings> {
  const current = settings ?? DEFAULT_SETTINGS
  const next: StoredSettings = {
    owner: patch.owner ?? current.owner,
    repo: patch.repo ?? current.repo,
    branch: patch.branch ?? current.branch,
    intervalMinutes: Math.min(60, Math.max(1, patch.intervalMinutes ?? current.intervalMinutes)),
    enabled: patch.enabled ?? current.enabled,
    tokenEnc: patch.token ? encryptToken(patch.token) : current.tokenEnc
  }
  settings = next
  await writeJson(settingsPath(), next)
  refreshStatus()
  restartTimer()
  return getSettings()
}

function config(): GithubConfig | null {
  if (!settings) return null
  const token = decryptToken(settings.tokenEnc)
  if (!settings.owner || !settings.repo || !token) return null
  return { owner: settings.owner, repo: settings.repo, branch: settings.branch, token }
}

function broadcast(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send('sync:status', status)
  }
}

function setStatus(next: Partial<SyncStatus>): void {
  status = { ...status, ...next }
  broadcast()
}

function refreshStatus(): void {
  const s = settings ?? DEFAULT_SETTINGS
  if (!s.enabled) {
    setStatus({ state: 'disabled', message: '同步未开启' })
  } else if (!config()) {
    setStatus({ state: 'error', message: '同步已开启，但仓库或令牌没配完' })
  } else {
    setStatus({ state: 'idle', message: '等待同步' })
  }
}

export async function testConnection(patch?: { owner?: string; repo?: string; branch?: string; token?: string }): Promise<{ login: string; private: boolean }> {
  const base = config()
  const token = patch?.token ?? base?.token ?? ''
  const owner = patch?.owner ?? settings?.owner ?? ''
  const repo = patch?.repo ?? settings?.repo ?? ''
  const branch = patch?.branch ?? settings?.branch ?? 'main'
  if (!token || !owner || !repo) throw new Error('仓库或令牌还没填完')
  return checkAccess({ owner, repo, branch, token })
}

export async function syncNow(message?: string): Promise<SyncStatus> {
  if (inFlight) return status
  const cfg = config()
  const root = getWorkspaceRoot()
  if (!settings?.enabled) {
    setStatus({ state: 'disabled', message: '同步未开启' })
    return status
  }
  if (!cfg) {
    setStatus({ state: 'error', message: '仓库或令牌没配完' })
    return status
  }
  if (!root) {
    setStatus({ state: 'error', message: '还没打开工作目录' })
    return status
  }

  inFlight = true
  setStatus({ state: 'syncing', message: '同步中…' })
  const repoKey = `${cfg.owner}/${cfg.repo}@${cfg.branch}`

  try {
    const previous = state && state.repoKey === repoKey ? state.files : {}
    const { changes, nextState } = await collectChanges(root, previous)
    if (changes.length === 0) {
      setStatus({
        state: 'ok',
        message: '没有需要同步的改动',
        lastSyncAt: new Date().toISOString(),
        pendingFiles: 0
      })
      return status
    }

    const result = await pushChanges(cfg, changes, message ?? buildCommitMessage(changes))
    state = {
      repoKey,
      files: nextState,
      lastCommit: result.commitSha,
      lastSyncAt: new Date().toISOString()
    }
    await writeJson(statePath(), state)
    setStatus({
      state: 'ok',
      message: `已同步 ${result.uploaded.length} 个文件${result.deleted.length ? `，删除 ${result.deleted.length} 个` : ''}`,
      lastCommit: result.commitSha,
      lastSyncAt: state.lastSyncAt,
      pendingFiles: 0
    })
  } catch (err) {
    setStatus({
      state: 'error',
      message: err instanceof Error ? err.message : String(err)
    })
  } finally {
    inFlight = false
  }
  return status
}

function buildCommitMessage(changes: { path: string; deleted?: boolean }[]): string {
  const head = changes.slice(0, 3).map((c) => `${c.deleted ? '删除 ' : ''}${c.path}`)
  const more = changes.length > 3 ? ` 等 ${changes.length} 个文件` : ''
  return `sync: ${head.join('、')}${more}`
}

export function restartTimer(): void {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
  const s = settings
  if (!s?.enabled) return
  const intervalMs = Math.max(1, s.intervalMinutes) * 60_000
  timer = setInterval(() => {
    void syncNow()
  }, intervalMs)
  // 别让定时器把进程钉住（Node 语义，Electron 里也适用）
  timer.unref?.()
}

export function startScheduler(): void {
  restartTimer()
}

export function stopScheduler(): void {
  if (timer) clearInterval(timer)
  timer = null
}
