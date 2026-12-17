import { useEffect, useState } from 'react'
import ThemeSettings from './ThemeSettings'
import { useSettings, EDITOR_TAB_SIZES, EDITOR_DEFAULTS, FONT_MAX, FONT_MIN } from '../state/settingsStore'
import { useLsp } from '../state/lspStore'
import { useSync } from '../state/syncStore'
import { useUpdate } from '../state/updateStore'

type SettingsTab = 'appearance' | 'editor' | 'lsp' | 'sync' | 'update' | 'keys'

const TABS: Array<{ id: SettingsTab; label: string }> = [
  { id: 'appearance', label: '外观' },
  { id: 'editor', label: '编辑器' },
  { id: 'lsp', label: '语言服务' },
  { id: 'sync', label: '同步' },
  { id: 'update', label: '更新' },
  { id: 'keys', label: '快捷键' }
]

const SYNC_STATE_TEXT: Record<string, string> = {
  disabled: '未配置',
  idle: '待同步',
  syncing: '同步中…',
  ok: '已同步',
  error: '同步失败'
}

const UPDATE_STATE_TEXT: Record<string, string> = {
  idle: '已是最新',
  checking: '检查中…',
  available: '发现新版本',
  downloading: '下载中…',
  downloaded: '等待安装',
  error: '更新失败',
  disabled: '未启用'
}

const SHORTCUTS: Array<[string, string]> = [
  ['Ctrl + O', '打开目录'],
  ['Ctrl + P', '快速打开文件'],
  ['Ctrl + Shift + P', '命令面板'],
  ['Ctrl + Shift + F', '全工作区搜索'],
  ['Ctrl + S', '保存'],
  ['Ctrl + W', '关闭标签'],
  ['Ctrl + Enter', '运行当前文件'],
  ['F5', '调试当前文件 / 继续运行'],
  ['F10', '下一步（跳过函数调用）'],
  ['F11', '单步进入函数'],
  ['Shift + F5', '停止调试'],
  ['双击分隔线', '恢复默认分栏尺寸']
]

interface Props {
  onClose: () => void
  onOpenLsp: () => void
  onOpenSync: () => void
  onOpenUpdate: () => void
}

function Toggle({
  checked,
  onChange,
  label,
  hint
}: {
  checked: boolean
  onChange: (next: boolean) => void
  label: string
  hint: string
}) {
  return (
    <div className="settings-row">
      <div className="settings-row-text">
        <div className="settings-row-title">{label}</div>
        <div className="settings-row-hint">{hint}</div>
      </div>
      <button
        className={`settings-switch${checked ? ' is-on' : ''}`}
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
      >
        <span className="settings-switch-knob" />
      </button>
    </div>
  )
}

export default function SettingsPanel({ onClose, onOpenLsp, onOpenSync, onOpenUpdate }: Props) {
  const [tab, setTab] = useState<SettingsTab>('appearance')
  const editor = useSettings((s) => s.editor)
  const setEditor = useSettings((s) => s.setEditor)
  const resetEditor = useSettings((s) => s.resetEditor)
  const lspStatuses = useLsp((s) => s.statuses)
  const syncStatus = useSync((s) => s.status)
  const updateStatus = useUpdate((s) => s.status)
  const checkUpdate = useUpdate((s) => s.check)

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const setFontSize = (next: number): void => {
    setEditor({ fontSize: Math.min(FONT_MAX, Math.max(FONT_MIN, next)) })
  }

  return (
    <div className="palette-overlay" onMouseDown={onClose}>
      <div
        className="sync-panel settings-panel"
        onMouseDown={(event) => event.stopPropagation()}
        data-testid="settings-panel"
      >
        <div className="sync-head">
          <span>设置</span>
          <button className="ghost-btn" onClick={onClose} data-testid="settings-close">
            关闭
          </button>
        </div>

        <div className="settings-body">
          <nav className="settings-nav" aria-label="设置分类">
            {TABS.map((item) => (
              <button
                key={item.id}
                className={`settings-nav-item${tab === item.id ? ' is-active' : ''}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div className="settings-content">
            {tab === 'appearance' && <ThemeSettings />}

            {tab === 'editor' && (
              <div className="settings-section">
                <div className="settings-section-title">编辑器</div>
                <div className="settings-row">
                  <div className="settings-row-text">
                    <div className="settings-row-title">字号</div>
                    <div className="settings-row-hint">
                      编辑器正文字号，{FONT_MIN}–{FONT_MAX}
                    </div>
                  </div>
                  <div className="settings-stepper">
                    <button
                      className="settings-stepper-btn"
                      aria-label="减小字号"
                      disabled={editor.fontSize <= FONT_MIN}
                      onClick={() => setFontSize(editor.fontSize - 1)}
                      data-testid="settings-font-dec"
                    >
                      −
                    </button>
                    <span className="settings-stepper-value" data-testid="settings-font-value">
                      {editor.fontSize}
                    </span>
                    <button
                      className="settings-stepper-btn"
                      aria-label="增大字号"
                      disabled={editor.fontSize >= FONT_MAX}
                      onClick={() => setFontSize(editor.fontSize + 1)}
                      data-testid="settings-font-inc"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="settings-row">
                  <div className="settings-row-text">
                    <div className="settings-row-title">Tab 宽度</div>
                    <div className="settings-row-hint">按 Tab 插入的空格数</div>
                  </div>
                  <div className="settings-segmented">
                    {EDITOR_TAB_SIZES.map((size) => (
                      <button
                        key={size}
                        className={`settings-segment${editor.tabSize === size ? ' is-active' : ''}`}
                        onClick={() => setEditor({ tabSize: size })}
                        aria-pressed={editor.tabSize === size}
                      >
                        {size}
                      </button>
                    ))}
                  </div>
                </div>

                <Toggle
                  label="自动换行"
                  hint="长行折行显示，不出横向滚动条"
                  checked={editor.wordWrap}
                  onChange={(next) => setEditor({ wordWrap: next })}
                />
                <Toggle
                  label="显示小地图"
                  hint="右侧代码缩略图；少于 40 行时自动隐藏"
                  checked={editor.minimap}
                  onChange={(next) => setEditor({ minimap: next })}
                />
                <Toggle
                  label="连字"
                  hint={`把 != -> => 显示成合字（JetBrains Mono / Cascadia Code）`}
                  checked={editor.ligatures}
                  onChange={(next) => setEditor({ ligatures: next })}
                />

                <div className="settings-row">
                  <div className="settings-row-text">
                    <div className="settings-row-hint">
                      改动立即生效并记住；当前默认字号 {EDITOR_DEFAULTS.fontSize}、Tab {EDITOR_DEFAULTS.tabSize}。
                    </div>
                  </div>
                  <button
                    className="ghost-btn"
                    onClick={resetEditor}
                    data-testid="settings-editor-reset"
                  >
                    恢复默认
                  </button>
                </div>
              </div>
            )}

            {tab === 'lsp' && (
              <div className="settings-section">
                <div className="settings-section-title">语言服务（补全 / 悬停 / 跳转）</div>
                {lspStatuses.length === 0 ? (
                  <div className="settings-hint">还没有探测到语言服务状态。</div>
                ) : (
                  lspStatuses.map((status) => (
                    <div className="settings-row" key={status.language}>
                      <div className="settings-row-text">
                        <div className="settings-row-title">{status.label}</div>
                        <div className="settings-row-hint">
                          {status.message}
                          {status.command ? ` · ${status.command}` : ''}
                        </div>
                      </div>
                      <span
                        className={`settings-state is-${
                          status.state === 'ready'
                            ? 'ok'
                            : status.state === 'error'
                              ? 'bad'
                              : 'warn'
                        }`}
                      >
                        {status.state === 'ready' ? '就绪' : status.state === 'error' ? '异常' : '进行中'}
                      </span>
                    </div>
                  ))
                )}
                <div className="settings-hint">
                  补全、悬停、诊断、F12 / Ctrl+Click 跳转由本机的 clangd / pyright 提供；
                  路径、重启与手动指定都在语言服务面板里。
                </div>
                <div className="settings-actions">
                  <button className="ghost-btn" onClick={onOpenLsp} data-testid="settings-open-lsp">
                    打开语言服务设置…
                  </button>
                </div>
              </div>
            )}

            {tab === 'sync' && (
              <div className="settings-section">
                <div className="settings-section-title">同步到 GitHub</div>
                <div className="settings-row">
                  <div className="settings-row-text">
                    <div className="settings-row-title">状态</div>
                    <div className="settings-row-hint">
                      {syncStatus?.message ?? '还没有配置。配置仓库后，题解会定时 commit + push。'}
                    </div>
                  </div>
                  <span className={`settings-state is-${syncStatus?.state === 'ok' ? 'ok' : syncStatus?.state === 'error' ? 'bad' : 'warn'}`}>
                    {SYNC_STATE_TEXT[syncStatus?.state ?? 'disabled'] ?? '—'}
                  </span>
                </div>
                <div className="settings-hint">
                  只有同步 GitHub 时联网；仓库名、token 与立即同步都在同步面板里。
                </div>
                <div className="settings-actions">
                  <button className="ghost-btn" onClick={onOpenSync} data-testid="settings-open-sync">
                    打开同步设置…
                  </button>
                </div>
              </div>
            )}

            {tab === 'update' && (
              <div className="settings-section">
                <div className="settings-section-title">更新</div>
                <div className="settings-row">
                  <div className="settings-row-text">
                    <div className="settings-row-title">当前版本</div>
                    <div className="settings-row-hint">
                      {updateStatus?.currentVersion ?? '—'} ·{' '}
                      {UPDATE_STATE_TEXT[updateStatus?.state ?? 'idle'] ?? '—'}
                      {updateStatus?.version ? ` · 最新 ${updateStatus.version}` : ''}
                    </div>
                  </div>
                </div>
                <div className="settings-hint">
                  应用启动 8 秒后自动检查（仅安装版）；发现新版本后由你确认下载与安装。
                </div>
                <div className="settings-actions">
                  <button
                    className="ghost-btn"
                    disabled={updateStatus?.state === 'checking'}
                    onClick={() => {
                      void checkUpdate()
                      onOpenUpdate()
                    }}
                    data-testid="settings-check-update"
                  >
                    检查更新…
                  </button>
                </div>
              </div>
            )}

            {tab === 'keys' && (
              <div className="settings-section">
                <div className="settings-section-title">快捷键</div>
                <div className="settings-keys">
                  {SHORTCUTS.map(([keys, label]) => (
                    <div className="settings-key-row" key={keys}>
                      <kbd>{keys}</kbd>
                      <span>{label}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
