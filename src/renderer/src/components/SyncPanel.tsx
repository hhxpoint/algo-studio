import { useEffect, useState } from 'react'
import type { SyncSettingsPatch } from '../../../shared/api'
import { useSync } from '../state/syncStore'

export default function SyncPanel({ onClose }: { onClose: () => void }) {
  const settings = useSync((s) => s.settings)
  const busy = useSync((s) => s.busy)
  const error = useSync((s) => s.error)
  const save = useSync((s) => s.save)
  const test = useSync((s) => s.test)
  const syncNow = useSync((s) => s.syncNow)

  const [owner, setOwner] = useState(settings?.owner ?? '')
  const [repo, setRepo] = useState(settings?.repo ?? 'algo-solutions')
  const [branch, setBranch] = useState(settings?.branch ?? 'main')
  const [interval, setIntervalMinutes] = useState(settings?.intervalMinutes ?? 5)
  const [token, setToken] = useState('')
  const [enabled, setEnabled] = useState(settings?.enabled ?? false)
  const [probe, setProbe] = useState<string | null>(null)

  useEffect(() => {
    setOwner(settings?.owner ?? '')
    setRepo(settings?.repo ?? 'algo-solutions')
    setBranch(settings?.branch ?? 'main')
    setIntervalMinutes(settings?.intervalMinutes ?? 5)
    setEnabled(settings?.enabled ?? false)
  }, [settings])

  const patch = (): SyncSettingsPatch => ({
    owner: owner.trim(),
    repo: repo.trim(),
    branch: branch.trim() || 'main',
    intervalMinutes: interval,
    enabled,
    ...(token.trim() ? { token: token.trim() } : {})
  })

  return (
    <div className="palette-overlay" onMouseDown={onClose}>
      <div className="sync-panel" onMouseDown={(e) => e.stopPropagation()}>
        <div className="sync-head">
          <span>同步到 GitHub</span>
          <button className="ghost-btn" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="sync-body">
          <label className="sync-field">
            <span>仓库所有者</span>
            <input value={owner} onChange={(e) => setOwner(e.target.value)} placeholder="hhxpoint" />
          </label>
          <label className="sync-field">
            <span>仓库名</span>
            <input value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="algo-solutions" />
          </label>
          <label className="sync-field">
            <span>分支</span>
            <input value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="main" />
          </label>
          <label className="sync-field">
            <span>间隔（分钟）</span>
            <input
              type="number"
              min={1}
              max={60}
              value={interval}
              onChange={(e) => setIntervalMinutes(Number(e.target.value) || 5)}
            />
          </label>
          <label className="sync-field sync-field-wide">
            <span>
              Personal Access Token
              {settings?.hasToken ? '（已保存，留空则不修改）' : ''}
            </span>
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="ghp_… / github_pat_…"
              data-testid="sync-token"
            />
          </label>

          <label className="sync-check">
            <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
            <span>开启定时同步</span>
          </label>

          {probe && <div className="sync-hint">{probe}</div>}
          {error && <div className="oj-error">{error}</div>}
        </div>

        <div className="sync-actions">
          <button
            className="ghost-btn"
            disabled={busy}
            onClick={() => {
              void test(patch())
                .then((msg) => setProbe(`连接成功：${msg}`))
                .catch(() => setProbe(null))
            }}
          >
            测试连接
          </button>
          {/* 令牌存进去之后，这里是唯一能把它删掉的地方 */}
          {settings?.hasToken && (
            <button
              className="ghost-btn"
              disabled={busy}
              title="删掉本机保存的令牌，不影响 GitHub 上的仓库"
              data-testid="sync-clear-token"
              onClick={() => void save({ clearToken: true })}
            >
              清除令牌
            </button>
          )}
          <button
            className="ghost-btn"
            disabled={busy || !settings?.enabled}
            onClick={() => void syncNow()}
          >
            立即同步
          </button>
          <span className="sync-spacer" />
          <button className="primary-btn" disabled={busy} onClick={() => void save(patch())}>
            {busy ? '保存中…' : '保存'}
          </button>
        </div>
      </div>
    </div>
  )
}
