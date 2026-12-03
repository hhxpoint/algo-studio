import { useEffect, useState } from 'react'
import type { LspLanguage, LspStatus } from '../../../shared/lsp'
import { useLsp } from '../state/lspStore'

const STATE_TEXT: Record<string, string> = {
  unavailable: '未安装',
  stopped: '待启动',
  starting: '启动中…',
  indexing: '建索引…',
  ready: '已就绪',
  error: '出错'
}

interface RowProps {
  language: LspLanguage
  status?: LspStatus
  value: string
  busy: boolean
  onChange: (value: string) => void
}

function StatusRow({ language, status, value, busy, onChange }: RowProps) {
  const pick = async (): Promise<void> => {
    try {
      const picked = await window.api.lspPick()
      if (picked) onChange(picked)
    } catch {
      // 取消选择不是错误
    }
  }

  return (
    <div className="lsp-row">
      <div className="lsp-row-head">
        <div>
          <strong>{language === 'cpp' ? 'C++ · clangd' : 'Python · pyright'}</strong>
          <span className={`lsp-state is-${status?.state ?? 'unavailable'}`}>
            {STATE_TEXT[status?.state ?? 'unavailable']}
          </span>
        </div>
        <button className="ghost-btn" disabled={busy} onClick={() => void pick()}>
          浏览…
        </button>
      </div>

      <div className="lsp-cmd">
        {status?.command ? (
          <>
            <code>{status.command}</code>
            {status.version ? <span className="lsp-version">{status.version}</span> : null}
            <span className="lsp-source">
              {status.source === 'settings'
                ? '设置'
                : status.source === 'env'
                  ? '环境变量'
                  : status.source === 'bundled'
                    ? '内置'
                    : status.source === 'path'
                      ? 'PATH'
                      : '自动发现'}
            </span>
          </>
        ) : (
          <span className="lsp-missing">{status?.message ?? '尚未检测'}</span>
        )}
      </div>

      <label className="sync-field lsp-field">
        <span>可执行文件路径（留空则自动检测）</span>
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={
            language === 'cpp'
              ? 'C:\\Program Files\\LLVM\\bin\\clangd.exe'
              : 'C:\\Users\\me\\AppData\\Roaming\\npm\\pyright-langserver.cmd'
          }
          data-testid={`lsp-${language}-path`}
        />
      </label>
      <div className="lsp-hint">
        {status?.hint ??
          (status?.state === 'ready'
            ? '补全、悬停、F12 / Ctrl+Click 跳转已启用'
            : '打开对应文件时自动启动')}
      </div>
    </div>
  )
}

export default function LspPanel({ onClose }: { onClose: () => void }) {
  const statuses = useLsp((s) => s.statuses)
  const settings = useLsp((s) => s.settings)
  const busy = useLsp((s) => s.busy)
  const error = useLsp((s) => s.error)
  const save = useLsp((s) => s.save)
  const refresh = useLsp((s) => s.refresh)
  const restart = useLsp((s) => s.restart)

  const [paths, setPaths] = useState({ clangdPath: '', pyrightPath: '' })

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    if (!settings) return
    setPaths({ clangdPath: settings.clangdPath, pyrightPath: settings.pyrightPath })
  }, [settings])

  return (
    <div className="palette-overlay" onMouseDown={onClose}>
      <div className="sync-panel lsp-panel" onMouseDown={(e) => e.stopPropagation()} data-testid="lsp-panel">
        <div className="sync-head">
          <span>语言服务</span>
          <button className="ghost-btn" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="lsp-body">
          <StatusRow
            language="cpp"
            status={statuses.find((s) => s.language === 'cpp')}
            value={paths.clangdPath}
            busy={busy}
            onChange={(value) => setPaths((prev) => ({ ...prev, clangdPath: value }))}
          />
          <StatusRow
            language="python"
            status={statuses.find((s) => s.language === 'python')}
            value={paths.pyrightPath}
            busy={busy}
            onChange={(value) => setPaths((prev) => ({ ...prev, pyrightPath: value }))}
          />
          {error && <div className="oj-error">{error}</div>}
          <div className="lsp-note">
            clangd 需要 <code>g++</code> 才能拿到标准库头文件路径；pyright 需要 Python。路径留空时依次尝试环境变量、PATH
            和常见安装位置。
          </div>
        </div>

        <div className="sync-actions">
          <button className="ghost-btn" disabled={busy} onClick={() => void refresh(true)}>
            重新检测
          </button>
          <button className="ghost-btn" disabled={busy} onClick={() => void restart()}>
            重启服务
          </button>
          <span className="sync-spacer" />
          <button
            className="primary-btn"
            disabled={busy}
            onClick={() => void save(paths)}
            data-testid="lsp-save"
          >
            {busy ? '保存中…' : '保存并重启'}
          </button>
        </div>
      </div>
    </div>
  )
}
