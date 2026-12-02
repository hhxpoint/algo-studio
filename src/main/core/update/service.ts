import type { UpdateStatus } from '../../../shared/update'

export interface UpdateInfo {
  version?: string
  releaseName?: string | null
  releaseNotes?: string | Array<{ version: string; note: string | null }> | null
}

export interface DownloadProgress {
  percent?: number
  transferred?: number
  total?: number
}

export interface UpdaterEvents {
  'checking-for-update': () => void
  'update-available': (info: UpdateInfo) => void
  'update-not-available': (info: UpdateInfo) => void
  'download-progress': (progress: DownloadProgress) => void
  'update-downloaded': (info: UpdateInfo) => void
  error: (error: Error) => void
}

export interface UpdaterAdapter {
  on<K extends keyof UpdaterEvents>(event: K, handler: UpdaterEvents[K]): void
  check(): Promise<unknown>
  download(): Promise<unknown>
  quitAndInstall(): void
}

export interface UpdateServiceOptions {
  currentVersion: string
  adapter: UpdaterAdapter | null
  disabled?: boolean
  disabledReason?: string
  onStatus?: (status: UpdateStatus) => void
}

function notesText(notes: UpdateInfo['releaseNotes']): string | null {
  if (!notes) return null
  if (typeof notes === 'string') return notes.trim() || null
  const parts = notes
    .map((item) => {
      const body = typeof item?.note === 'string' ? item.note.trim() : ''
      if (!body) return ''
      return item.version ? `## ${item.version}\n${body}` : body
    })
    .filter(Boolean)
  return parts.length ? parts.join('\n\n') : null
}

/** electron-updater 的 HTTP 错误会带 headers 和整段 stack；界面只留第一行。 */
function summarizeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  const first = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean)
  const text = first || '未知错误'
  return text.length > 300 ? `${text.slice(0, 300)}…` : text
}

/**
 * 纯状态机：不 import electron / electron-updater，方便单测。
 * 真正的 electron-updater 适配在 electron-updater.ts，IPC 负责广播。
 */
export class UpdateService {
  private readonly options: UpdateServiceOptions
  private status: UpdateStatus

  constructor(options: UpdateServiceOptions) {
    this.options = options
    const disabled = options.disabled || !options.adapter
    this.status = {
      state: disabled ? 'disabled' : 'idle',
      currentVersion: options.currentVersion,
      version: null,
      notes: null,
      percent: 0,
      message: disabled
        ? (options.disabledReason ?? '当前构建未启用自动更新')
        : '尚未检查更新',
      lastCheckedAt: null
    }

    if (options.adapter) {
      options.adapter.on('checking-for-update', () => this.set({ state: 'checking', message: '正在检查更新…' }))
      options.adapter.on('update-available', (info) => {
        const version = info.version ?? null
        this.set({
          state: 'available',
          version,
          notes: notesText(info.releaseNotes),
          percent: 0,
          message: version ? `发现新版本 v${version}` : '发现新版本',
          lastCheckedAt: new Date().toISOString()
        })
      })
      options.adapter.on('update-not-available', () => {
        this.set({
          state: 'idle',
          version: null,
          notes: null,
          percent: 0,
          message: '已是最新版本',
          lastCheckedAt: new Date().toISOString()
        })
      })
      options.adapter.on('download-progress', (progress) => {
        const percent = Math.max(0, Math.min(100, Math.round(progress.percent ?? 0)))
        this.set({ state: 'downloading', percent, message: `正在下载更新 ${percent}%` })
      })
      options.adapter.on('update-downloaded', (info) => {
        const version = info.version ?? this.status.version
        this.set({
          state: 'downloaded',
          version,
          notes: notesText(info.releaseNotes) ?? this.status.notes,
          percent: 100,
          message: version ? `v${version} 已下载，重启后安装` : '更新已下载，重启后安装'
        })
      })
      options.adapter.on('error', (error) => {
        this.set({
          state: 'error',
          percent: 0,
          message: `更新失败：${summarizeError(error)}`
        })
      })
    }
  }

  getStatus(): UpdateStatus {
    return { ...this.status }
  }

  check(): UpdateStatus {
    if (!this.options.adapter || this.status.state === 'disabled') return this.getStatus()
    if (
      this.status.state === 'checking' ||
      this.status.state === 'downloading' ||
      this.status.state === 'downloaded'
    ) {
      return this.getStatus()
    }
    this.set({ state: 'checking', message: '正在检查更新…', percent: 0 })
    void this.options.adapter.check().catch((error: unknown) => {
      this.fail(error)
    })
    return this.getStatus()
  }

  download(): UpdateStatus {
    if (!this.options.adapter || this.status.state !== 'available') return this.getStatus()
    this.set({ state: 'downloading', percent: 0, message: '开始下载更新…' })
    void this.options.adapter.download().catch((error: unknown) => {
      this.fail(error)
    })
    return this.getStatus()
  }

  install(): UpdateStatus {
    if (!this.options.adapter || this.status.state !== 'downloaded') return this.getStatus()
    this.set({ message: '正在重启并安装更新…' })
    try {
      this.options.adapter.quitAndInstall()
    } catch (error) {
      this.fail(error)
    }
    return this.getStatus()
  }

  private fail(error: unknown): void {
    this.set({
      state: 'error',
      percent: 0,
      message: `更新失败：${summarizeError(error)}`
    })
  }

  private set(patch: Partial<UpdateStatus>): void {
    this.status = { ...this.status, ...patch }
    this.options.onStatus?.({ ...this.status })
  }
}
