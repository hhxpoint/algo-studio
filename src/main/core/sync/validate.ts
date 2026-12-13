import type { FileState } from './files'

/**
 * 同步设置的校验与归一化。
 *
 * 设置来自两处，都不能直接信：
 * - 渲染进程经 IPC 送来的 patch（渲染进程按不可信对待）；
 * - 磁盘上的 sync-settings.json / sync-state.json（可能被手改、写坏，或者来自旧版本）。
 *
 * owner / repo / branch 会被拼进 GitHub API 的路径。不校验就等于让输入方决定请求打到哪里。
 * intervalMinutes 不校验时，NaN 会让 setInterval 退化成 1 毫秒一次，不停地打 GitHub。
 *
 * 这里只做判断，不碰 electron：加密令牌、写盘都在 service.ts。
 */

export interface StoredSettings {
  owner: string
  repo: string
  branch: string
  intervalMinutes: number
  enabled: boolean
  /** 加密后的令牌；没有就是 null */
  tokenEnc: string | null
}

/** 上次同步留下的状态。files 记着每个文件当时的哈希，它决定哪些远端文件会被删除 */
export interface StoredState {
  repoKey: string
  files: FileState
  lastCommit: string | null
  lastSyncAt: string | null
}

export const DEFAULT_SETTINGS: StoredSettings = {
  owner: '',
  repo: 'algo-solutions',
  branch: 'main',
  intervalMinutes: 5,
  enabled: false,
  tokenEnc: null
}

export const INTERVAL_RANGE = { min: 1, max: 60 } as const

/** GitHub 的登录名 / 组织名：字母数字和连字符，不能以连字符开头或结尾，最长 39 */
const OWNER = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/
const OWNER_MAX = 39
/** 仓库名：字母、数字、点、下划线、连字符 */
const REPO = /^[A-Za-z0-9._-]{1,100}$/
const BRANCH_MAX = 200
/** 令牌：一串不含空白的可打印字符（ghp_…、github_pat_… 都在其中） */
const TOKEN = /^[\x21-\x7e]{8,512}$/

export interface FieldError {
  field: string
  message: string
}

export interface SettingsPatchResult {
  /** 校验通过时：合并后的设置。令牌密文原样未动，由调用方按 token 处理 */
  settings: StoredSettings
  errors: FieldError[]
  /** patch 里带了新令牌时是它的明文；没带则是 undefined */
  token: string | undefined
  /** patch 要求清除已保存的令牌 */
  clearToken: boolean
}

export function isOwner(value: string): boolean {
  return value.length <= OWNER_MAX && OWNER.test(value)
}

export function isRepo(value: string): boolean {
  return value !== '.' && !value.includes('..') && REPO.test(value)
}

/**
 * 分支名按 git 的规则校验（git check-ref-format），外加一条：不能以 - 开头
 * （以后要是把它交给命令行工具，会被当成选项）。
 */
export function isBranch(value: string): boolean {
  if (!value || value.length > BRANCH_MAX) return false
  if (value.startsWith('-') || value.startsWith('/')) return false
  if (value.endsWith('/') || value.endsWith('.') || value.endsWith('.lock')) return false
  if (value.includes('..') || value.includes('@{') || value.includes('//')) return false
  // 控制字符、空格、DEL，git 禁止的几个标点，
  // 再加上在 URL 里另有含义的 # 和 %（git 允许它们，但这样的分支名实际不存在，不值得为它冒险）
  return !/[\x00-\x20\x7f~^:?*[\\#%]/.test(value)
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

const reject = (current: StoredSettings, errors: FieldError[]): SettingsPatchResult => ({
  settings: current,
  errors,
  token: undefined,
  clearToken: false
})

/**
 * 把 IPC 送来的 patch 校验后合并进 current。
 * 任何字段不合法就整份拒绝、一个字都不改：不替用户猜他想填什么。
 * 没出现在 patch 里的字段（或者值是 undefined 的）保持原样。
 */
export function applySettingsPatch(current: StoredSettings, patch: unknown): SettingsPatchResult {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return reject(current, [{ field: 'patch', message: '同步设置的格式不对' }])
  }
  const input = patch as Record<string, unknown>
  // 值为 undefined 的字段按「没提供」处理：结构化克隆会把它原样传过 IPC
  const errors: FieldError[] = []
  const next: StoredSettings = { ...current }
  let token: string | undefined
  let clearToken = false

  if (input.owner !== undefined) {
    const owner = text(input.owner)
    if (typeof input.owner !== 'string') errors.push({ field: 'owner', message: '仓库所有者必须是文字' })
    else if (owner && !isOwner(owner)) {
      errors.push({ field: 'owner', message: '仓库所有者只能是字母、数字和连字符' })
    } else next.owner = owner
  }

  if (input.repo !== undefined) {
    const repo = text(input.repo)
    if (typeof input.repo !== 'string') errors.push({ field: 'repo', message: '仓库名必须是文字' })
    else if (repo && !isRepo(repo)) {
      errors.push({ field: 'repo', message: '仓库名只能包含字母、数字、点、下划线和连字符' })
    } else next.repo = repo
  }

  if (input.branch !== undefined) {
    const branch = text(input.branch)
    if (typeof input.branch !== 'string' || !branch) errors.push({ field: 'branch', message: '分支名不能为空' })
    else if (!isBranch(branch)) errors.push({ field: 'branch', message: '分支名里有不能用的字符' })
    else next.branch = branch
  }

  if (input.intervalMinutes !== undefined) {
    const minutes = input.intervalMinutes
    if (typeof minutes !== 'number' || !Number.isFinite(minutes)) {
      errors.push({ field: 'intervalMinutes', message: '同步间隔必须是数字' })
    } else if (minutes < INTERVAL_RANGE.min || minutes > INTERVAL_RANGE.max) {
      errors.push({
        field: 'intervalMinutes',
        message: `同步间隔要在 ${INTERVAL_RANGE.min} 到 ${INTERVAL_RANGE.max} 分钟之间`
      })
    } else next.intervalMinutes = minutes
  }

  if (input.enabled !== undefined) {
    if (typeof input.enabled !== 'boolean') errors.push({ field: 'enabled', message: '「开启定时同步」必须是是/否' })
    else next.enabled = input.enabled
  }

  if (input.token !== undefined) {
    const value = typeof input.token === 'string' ? input.token.trim() : ''
    if (typeof input.token !== 'string') errors.push({ field: 'token', message: '令牌必须是文字' })
    // 留空表示「不修改」
    else if (value && !TOKEN.test(value)) {
      errors.push({ field: 'token', message: '令牌里不能有空白字符，长度应在 8 到 512 之间' })
    } else if (value) token = value
  }

  if (input.clearToken === true) clearToken = true

  return errors.length ? reject(current, errors) : { settings: next, errors, token, clearToken }
}

/**
 * 读回磁盘上的设置：逐字段校验，坏的回落到默认值，好的保留。
 * 只有一个字段坏了（比如手改时多敲了一个字符），不该让其余的字段一起丢掉。
 */
export function sanitizeStoredSettings(raw: unknown): StoredSettings {
  let settings = DEFAULT_SETTINGS
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return settings
  const record = raw as Record<string, unknown>
  for (const key of ['owner', 'repo', 'branch', 'intervalMinutes', 'enabled'] as const) {
    if (!(key in record)) continue
    const attempt = applySettingsPatch(settings, { [key]: record[key] })
    if (attempt.errors.length === 0) settings = attempt.settings
  }
  // 令牌密文只认字符串；别的形态（旧版本、手改坏了）一律当作没有令牌
  return { ...settings, tokenEnc: typeof record.tokenEnc === 'string' ? record.tokenEnc : null }
}

/**
 * sync-state.json 决定「哪些远端文件会被删除」，所以写坏了宁可当作从没同步过：
 * 那样最坏结果只是重新上传一遍，而不会照着一份坏账去删远端的文件。
 */
export function sanitizeSyncState(raw: unknown): StoredState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  const { files } = record
  if (typeof record.repoKey !== 'string') return null
  if (!files || typeof files !== 'object' || Array.isArray(files)) return null
  const clean: FileState = {}
  for (const [path, sha] of Object.entries(files as Record<string, unknown>)) {
    if (typeof sha === 'string') clean[path] = sha
  }
  return {
    repoKey: record.repoKey,
    files: clean,
    lastCommit: typeof record.lastCommit === 'string' ? record.lastCommit : null,
    lastSyncAt: typeof record.lastSyncAt === 'string' ? record.lastSyncAt : null
  }
}
