import { app, BrowserWindow, safeStorage } from 'electron'
import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import { getWorkspaceRoot } from '../../ipc/workspace'
import { testEnv } from '../test-hooks'
import { checkAccess, pushChanges, type GithubConfig } from './github'
import { collectChanges } from './files'
import {
  DEFAULT_SETTINGS,
  INTERVAL_RANGE,
  applySettingsPatch,
  sanitizeStoredSettings,
  sanitizeSyncState,
  type StoredSettings,
  type StoredState
} from './validate'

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
  // 这两份文件可能被手改或写坏：逐字段校验后再用
  settings = sanitizeStoredSettings(await readJson<unknown>(settingsPath(), null))
  state = sanitizeSyncState(await readJson<unknown>(statePath(), null))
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

/**
 * 保存设置。patch 来自 IPC，先整份校验：有一个字段不合法就拒绝，任何字段都不会被改掉。
 * 令牌留空表示不修改；clearToken: true 清除已保存的令牌。
 */
export async function saveSettings(patch: unknown): Promise<SyncSettings> {
  const { settings: next, errors, token, clearToken } = applySettingsPatch(
    settings ?? DEFAULT_SETTINGS,
    patch
  )
  if (errors.length > 0) throw new Error(errors.map((error) => error.message).join('；'))
  if (token !== undefined) next.tokenEnc = encryptToken(token)
  else if (clearToken) next.tokenEnc = null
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
    // 状态更新常常紧接着「关窗口」：窗口正在销毁时再发消息会抛错
    if (!win.isDestroyed()) win.webContents.send('sync:status', status)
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

/** 测试连接用的字段和保存时是同一套规则：字段会被拼进 API 路径，没有「只是测一下」的豁免 */
export async function testConnection(patch?: unknown): Promise<{ login: string; private: boolean }> {
  const base = config()
  const { settings: candidate, errors, token: newToken } = applySettingsPatch(
    settings ?? DEFAULT_SETTINGS,
    patch ?? {}
  )
  if (errors.length > 0) throw new Error(errors.map((error) => error.message).join('；'))
  const token = newToken ?? base?.token ?? ''
  const { owner, repo, branch } = candidate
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
  // 设置在读写两端都校验过；这里是最后一道闸：间隔不合法就不开定时器，
  // 而不是让 setInterval(NaN) 变成 1 毫秒一次、不停地打 GitHub
  const intervalMs = s.intervalMinutes * 60_000
  if (!Number.isFinite(intervalMs) || intervalMs < INTERVAL_RANGE.min * 60_000) {
    console.error(`[sync] 同步间隔不合法（${String(s.intervalMinutes)}），定时同步没有启动`)
    return
  }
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
