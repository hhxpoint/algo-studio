import { useRun } from '../state/runStore'
import { firstDifference, STATUS_LABEL, type RunStatus } from '../../../shared/judge'
import Icon from './Icon'

const STATUS_TONE: Record<RunStatus, string> = {
  AC: 'ok',
  OK: 'ok',
  WA: 'bad',
  TLE: 'warn',
  RE: 'bad',
  CE: 'bad'
}

interface Props {
  canRun: boolean
  disabledReason: string | null
  onRun: () => void
  height: number
}

export default function RunPanel({ canRun, disabledReason, onRun, height }: Props) {
  const open = useRun((s) => s.open)
  const stdin = useRun((s) => s.stdin)
  const expected = useRun((s) => s.expected)
  const result = useRun((s) => s.result)
  const error = useRun((s) => s.error)
  const running = useRun((s) => s.running)
  const setStdin = useRun((s) => s.setStdin)
  const setExpected = useRun((s) => s.setExpected)
  const toggle = useRun((s) => s.toggle)

  if (!open) return null

  const diff =
    result?.status === 'WA' && expected.trim()
      ? firstDifference(result.stdout, expected)
      : null

  return (
    <section
      className="runpanel"
      style={{ height, flexBasis: height }}
      data-testid="runpanel"
    >
      <header className="runpanel-head">
        <button
          className="primary-btn run-btn"
          disabled={!canRun || running}
          title={disabledReason ?? 'Ctrl+Enter'}
          onClick={onRun}
          data-testid="run-button"
        >
          {running ? (
            <span className="run-spinner" aria-hidden="true" />
          ) : (
            <Icon kind="play" size={12} />
          )}
          <span>{running ? '运行中…' : '运行'}</span>
        </button>
        <span className="runpanel-hint">Ctrl+Enter</span>

        {result && (
          <span className={`run-status is-${STATUS_TONE[result.status]}`} data-testid="run-status">
            {result.status} · {STATUS_LABEL[result.status]}
          </span>
        )}
        {result && (
          <span className="runpanel-meta" title={result.cached ? '源码未变，复用上一次的编译产物' : undefined}>
            {result.cached
              ? '编译缓存命中 · '
              : result.compileMs
                ? `编译 ${result.compileMs} ms · `
                : ''}
            运行 {result.timeMs} ms
          </span>
        )}
        {result?.truncated && <span className="runpanel-meta">输出已截断</span>}

        <span className="runpanel-spacer" />
        <button className="ghost-btn" onClick={toggle} title="收起面板">
          收起
        </button>
      </header>

      <div className="runpanel-body">
        <div className="run-col">
          <label className="run-label" htmlFor="run-stdin">
            输入
          </label>
          <textarea
            id="run-stdin"
            className="run-textarea"
            spellCheck={false}
            value={stdin}
            onChange={(e) => setStdin(e.target.value)}
            placeholder={'样例输入，例如：\n1 2'}
            data-testid="run-stdin"
          />
          <label className="run-label" htmlFor="run-expected">
            期望输出
            <span className="run-label-hint">（留空则只运行，不判对错）</span>
          </label>
          <textarea
            id="run-expected"
            className="run-textarea"
            spellCheck={false}
            value={expected}
            onChange={(e) => setExpected(e.target.value)}
            placeholder="例如：3"
            data-testid="run-expected"
          />
        </div>

        <div className="run-col">
          <label className="run-label">输出</label>
          <pre className="run-output" data-testid="run-output">
            {error
              ? error
              : result
                ? result.stdout || result.stderr || result.compileOutput || '(没有输出)'
                : '按 Ctrl+Enter 运行'}
          </pre>
          {result?.compileOutput && result.status !== 'OK' && result.status !== 'AC' && (
            <details className="run-details">
              <summary>编译输出</summary>
              <pre className="run-output is-small">{result.compileOutput}</pre>
            </details>
          )}
          {diff && (
            <div className="run-diff" data-testid="run-diff">
              <div>第 {diff.line} 行不一致</div>
              <div className="run-diff-line">
                期望：<code>{diff.expected}</code>
              </div>
              <div className="run-diff-line">
                实际：<code>{diff.actual}</code>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
