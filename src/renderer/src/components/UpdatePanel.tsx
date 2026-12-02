import { useEffect } from 'react'
import { useUpdate } from '../state/updateStore'

const STATE_TEXT: Record<string, string> = {
  idle: '已是最新',
  checking: '检查中…',
  available: '发现新版本',
  downloading: '下载中…',
  downloaded: '等待安装',
  error: '更新失败',
  disabled: '未启用'
}

export default function UpdatePanel({ onClose }: { onClose: () => void }) {
  const status = useUpdate((s) => s.status)
  const busy = useUpdate((s) => s.busy)
  const error = useUpdate((s) => s.error)
  const check = useUpdate((s) => s.check)
  const download = useUpdate((s) => s.download)
  const install = useUpdate((s) => s.install)

  useEffect(() => {
    if (!status) return
    // 首次打开且从未检查过才自动查一次；已经下载好的更新不要被重新检查覆盖
    if (status.state === 'idle' && !status.lastCheckedAt) void check()
  }, [status, check])

  const state = status?.state ?? 'idle'
  const percent = status?.percent ?? 0
  const disabled = state === 'disabled'

  return (
    <div className="palette-overlay" onMouseDown={onClose}>
      <div className="sync-panel update-panel" onMouseDown={(e) => e.stopPropagation()} data-testid="update-panel">
        <div className="sync-head">
          <span>检查更新</span>
          <button className="ghost-btn" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="update-body">
          <div className="update-versions">
            <div>
              <span className="update-label">当前版本</span>
              <code>v{status?.currentVersion ?? '0.0.0'}</code>
            </div>
            <div>
              <span className="update-label">最新版本</span>
              <code>{status?.version ? `v${status.version}` : '—'}</code>
            </div>
            <span className={`lsp-state is-${state === 'downloaded' ? 'ready' : state === 'error' ? 'error' : 'starting'}`}>
              {STATE_TEXT[state] ?? state}
            </span>
          </div>

          {status?.message && <div className="update-message">{status.message}</div>}
          {error && <div className="oj-error">{error}</div>}

          {state === 'downloading' && (
            <div className="update-progress" role="progressbar" aria-valuenow={percent}>
              <div className="update-progress-bar" style={{ width: `${percent}%` }} />
              <span>{percent}%</span>
            </div>
          )}

          {status?.notes && (state === 'available' || state === 'downloaded') ? (
            <pre className="update-notes">{status.notes}</pre>
          ) : null}

          <div className="update-note">
            更新从 GitHub Releases 获取。安装包没有代码签名，Windows 可能弹出 SmartScreen，需要点「更多信息 → 仍要运行」。
          </div>
        </div>

        <div className="sync-actions">
          <button
            className="ghost-btn"
            disabled={busy || state === 'checking' || state === 'downloading' || disabled}
            onClick={() => void check()}
            data-testid="update-check"
          >
            检查更新
          </button>
          {state === 'available' && (
            <button className="primary-btn" disabled={busy} onClick={() => void download()} data-testid="update-download">
              下载更新
            </button>
          )}
          {state === 'downloaded' && (
            <button className="primary-btn" disabled={busy} onClick={() => void install()} data-testid="update-install">
              重启并安装
            </button>
          )}
          <span className="sync-spacer" />
        </div>
      </div>
    </div>
  )
}
