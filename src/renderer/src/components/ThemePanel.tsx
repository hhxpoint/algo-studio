import { useEffect } from 'react'
import { useUi } from '../state/uiStore'
import {
  ACCENTS,
  contrastText,
  DEFAULT_LAYOUT,
  effectiveAccent,
  THEMES,
  THEME_MAP
} from '../theme/themes'

export default function ThemePanel({ onClose }: { onClose: () => void }) {
  const themeId = useUi((s) => s.themeId)
  const accent = useUi((s) => s.accent)
  const sidebarWidth = useUi((s) => s.sidebarWidth)
  const runHeight = useUi((s) => s.runHeight)
  const setTheme = useUi((s) => s.setTheme)
  const setAccent = useUi((s) => s.setAccent)
  const resetLayout = useUi((s) => s.resetLayout)

  const current = THEME_MAP[themeId]
  const chosen = effectiveAccent(themeId, accent)

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="palette-overlay" onMouseDown={onClose}>
      <div
        className="sync-panel theme-panel"
        onMouseDown={(event) => event.stopPropagation()}
        data-testid="theme-panel"
      >
        <div className="sync-head">
          <span>外观</span>
          <button className="ghost-btn" onClick={onClose}>
            关闭
          </button>
        </div>

        <div className="theme-body">
          <section className="theme-section">
            <div className="theme-section-head">
              <span>主题</span>
              <span className="theme-current">
                当前：{current.name}
                {accent ? ` · 自定义强调色 ${accent}` : ''}
              </span>
            </div>
            <div className="theme-grid">
              {THEMES.map((theme) => {
                const cardAccent = effectiveAccent(theme.id, accent)
                const active = theme.id === themeId
                return (
                  <button
                    key={theme.id}
                    className={`theme-card${active ? ' is-active' : ''}`}
                    style={{
                      background: theme.palette.bg,
                      borderColor: active ? cardAccent : theme.palette.border
                    }}
                    onClick={() => setTheme(theme.id)}
                    aria-pressed={active}
                    data-testid={`theme-${theme.id}`}
                  >
                    <span className="theme-preview" style={{ background: theme.palette.bg }}>
                      <span
                        className="theme-preview-side"
                        style={{
                          background: theme.palette.bgElevated,
                          borderColor: theme.palette.border
                        }}
                      />
                      <span className="theme-preview-main">
                        <span
                          className="theme-preview-line"
                          style={{ background: theme.palette.syntax.keyword, width: '46%' }}
                        />
                        <span
                          className="theme-preview-line"
                          style={{ background: theme.palette.syntax.string, width: '68%' }}
                        />
                        <span
                          className="theme-preview-line"
                          style={{ background: theme.palette.syntax.function, width: '38%' }}
                        />
                        <span
                          className="theme-preview-line"
                          style={{ background: theme.palette.textFaint, width: '56%' }}
                        />
                        <span
                          className="theme-preview-accent"
                          style={{ background: cardAccent }}
                        />
                      </span>
                    </span>
                    <span
                      className="theme-card-meta"
                      style={{ background: theme.palette.bgElevated, color: theme.palette.text }}
                    >
                      <span className="theme-card-name">{theme.name}</span>
                      <span
                        className="theme-card-desc"
                        style={{ color: theme.palette.textFaint }}
                      >
                        {theme.description}
                      </span>
                      {active ? (
                        <span className="theme-check" style={{ color: cardAccent }}>
                          ✓
                        </span>
                      ) : null}
                    </span>
                  </button>
                )
              })}
            </div>
          </section>

          <section className="theme-section">
            <div className="theme-section-head">
              <span>强调色</span>
              <span className="theme-current">按钮、光标、选中行和括号高亮会一起变化</span>
            </div>
            <div className="accent-row">
              <button
                className={`accent-auto${accent ? '' : ' is-active'}`}
                onClick={() => setAccent(null)}
                title="跟随当前主题"
                aria-pressed={!accent}
              >
                跟随主题
              </button>
              {ACCENTS.map((option) => {
                const active = accent === option.value
                return (
                  <button
                    key={option.value}
                    className={`accent-dot${active ? ' is-active' : ''}`}
                    style={{ background: option.value }}
                    onClick={() => setAccent(option.value)}
                    title={option.name}
                    aria-label={`强调色：${option.name}`}
                    aria-pressed={active}
                  >
                    <span style={{ color: contrastText(option.value) }}>A</span>
                  </button>
                )
              })}
              <label className="accent-custom" title="自定义强调色">
                <input
                  type="color"
                  value={chosen}
                  onChange={(event) => setAccent(event.target.value)}
                  aria-label="自定义强调色"
                />
                <span>自定义</span>
              </label>
            </div>
          </section>

          <section className="theme-section">
            <div className="theme-section-head">
              <span>布局</span>
              <span className="theme-current">
                侧栏 {sidebarWidth}px · 运行面板 {runHeight}px
              </span>
            </div>
            <div className="theme-layout-row">
              <span className="theme-layout-hint">
                拖动文件树右侧、编辑器下方的分隔线调整大小；双击分隔线恢复默认。
              </span>
              <button className="ghost-btn" onClick={resetLayout} data-testid="theme-reset-layout">
                恢复默认布局
              </button>
            </div>
            <div className="theme-layout-hint is-dim">
              默认：侧栏 {DEFAULT_LAYOUT.sidebarWidth}px，运行面板 {DEFAULT_LAYOUT.runHeight}px。
              尺寸和主题会在下次启动时保留。
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}
