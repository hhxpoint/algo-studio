import { useRun } from '../state/runStore'
import { useDebug } from '../state/debugStore'
import { firstDifference, STATUS_LABEL, type RunStatus } from '../../../shared/judge'
import type { DebugCommand } from '../../../shared/debug'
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
  canDebug: boolean
  debugDisabledReason: string | null
  onDebug: () => void
  height: number
}

export default function RunPanel({
  canRun,
  disabledReason,
  onRun,
  canDebug,
  debugDisabledReason,
  onDebug,
  height
}: Props) {
  const open = useRun((s) => s.open)
  const stdin = useRun((s) => s.stdin)
  const expected = useRun((s) => s.expected)
  const result = useRun((s) => s.result)
  const error = useRun((s) => s.error)
  const running = useRun((s) => s.running)
  const setStdin = useRun((s) => s.setStdin)
  const setExpected = useRun((s) => s.setExpected)
  const toggle = useRun((s) => s.toggle)
  const debug = useDebug((s) => s.snapshot)

  if (!open) return null

  const debugLive =
    debug.status === 'starting' || debug.status === 'running' || debug.status === 'paused'
  const debugPaused = debug.status === 'paused'
  const debugShown = debug.active || debug.status === 'error'

  const sendDebug = (cmd: DebugCommand): void => {
    void window.api.debugCommand(cmd).catch(() => {})
  }
  const stopDebug = (): void => {
    void window.api.debugStop().catch(() => {})
  }

  const debugText = debug.error
    ? [debug.error, debug.compileOutput, debug.output, debug.stderr].filter(Boolean).join('\n\n')
    : [debug.compileOutput, debug.output, debug.stderr].filter(Boolean).join('') ||
      (debug.status === 'starting'
        ? '正在启动调试…'
        : debug.status === 'paused'
          ? '(程序已暂停)'
          : '(没有输出)')

  const diff =
    !debugShown && result?.status === 'WA' && expected.trim()
      ? firstDifference(result.stdout, expected)
      : null

  return (
    <section className="runpanel" style={{ height, flexBasis: height }} data-testid="runpanel">
      <header className="runpanel-head">
        <button
          className="primary-btn run-btn"
          disabled={!canRun || running || debugLive}
          title={debugLive ? '先停止调试' : (disabledReason ?? 'Ctrl+Enter')}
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

        {debugLive ? (
          <>
            {debugPaused && (
              <>
                <button
                  className="ghost-btn debug-ctl debug-ctl-primary"
                  title="继续 (F5)"
                  onClick={() => sendDebug('continue')}
                  data-testid="debug-continue"
                >
                  <Icon kind="play" size={12} />
                  <span>继续</span>
                </button>
                <button
                  className="ghost-btn debug-ctl"
                  title="下一步，跳过函数调用 (F10)"
                  onClick={() => sendDebug('next')}
                  data-testid="debug-next"
                >
                  <Icon kind="step-over" size={13} />
                  <span>下一步</span>
                </button>
                <button
                  className="ghost-btn debug-ctl"
                  title="单步进入函数 (F11)"
                  onClick={() => sendDebug('step')}
                  data-testid="debug-step"
                >
                  <Icon kind="step-in" size={13} />
                  <span>进入</span>
                </button>
                <button
                  className="ghost-btn debug-ctl"
                  title="跳出当前函数"
                  onClick={() => sendDebug('out')}
                  data-testid="debug-out"
                >
                  <Icon kind="step-out" size={13} />
                  <span>跳出</span>
                </button>
              </>
            )}
            <button
              className="ghost-btn debug-ctl debug-ctl-stop"
              title="停止调试 (Shift+F5)"
              onClick={stopDebug}
              data-testid="debug-stop"
            >
              <Icon kind="stop" size={12} />
              <span>停止</span>
            </button>
          </>
        ) : (
          <button
            className="ghost-btn debug-btn"
            disabled={!canDebug || running}
            title={debugDisabledReason ?? '调试当前文件 (F5)；点行号左侧设断点'}
            onClick={onDebug}
            data-testid="debug-button"
          >
            <Icon kind="bug" size={13} />
            <span>调试</span>
          </button>
        )}

        {debugLive || debug.status === 'exited' ? (
          <span
            className={`run-status debug-status is-${
              debug.status === 'paused'
                ? 'warn'
                : debug.status === 'exited'
                  ? debug.exitCode === 0
                    ? 'ok'
                    : 'bad'
                  : 'ok'
            }`}
            data-testid="debug-status"
          >
            {debug.status === 'starting'
              ? '启动调试…'
              : debug.status === 'running'
                ? '调试运行中…'
                : debug.status === 'paused'
                  ? `已暂停 · 第 ${debug.stop?.line ?? '?'} 行`
                  : `调试结束 · 退出码 ${debug.exitCode ?? '?'}`}
          </span>
        ) : null}

        {debug.status === 'exited' && (
          <button className="ghost-btn debug-ctl" onClick={stopDebug} data-testid="debug-close">
            关闭
          </button>
        )}

        {!debugShown && result && (
          <>
            <span
              className={`run-status is-${STATUS_TONE[result.status]}`}
              data-testid="run-status"
            >
              {result.status} · {STATUS_LABEL[result.status]}
            </span>
            <span
              className="runpanel-meta"
              title={result.cached ? '源码未变，复用上一次的编译产物' : undefined}
            >
              {result.cached
                ? '编译缓存命中 · '
                : result.compileMs
                  ? `编译 ${result.compileMs} ms · `
                  : ''}
              运行 {result.timeMs} ms
            </span>
          </>
        )}
        {!debugShown && result?.truncated && <span className="runpanel-meta">输出已截断</span>}
        {!debugLive && !debugShown && <span className="runpanel-hint">Ctrl+Enter</span>}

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
          {debugShown && (
            <div className="debug-pane" data-testid="debug-pane">
              <div className="debug-vars-head">
                <span>变量</span>
                {debugPaused && debug.stop ? (
                  <span className="debug-vars-meta">
                    {debug.stop.function ? `${debug.stop.function}() · ` : ''}第 {debug.stop.line} 行
                  </span>
                ) : (
                  <span className="debug-vars-meta">
                    {debug.status === 'running'
                      ? '运行中…'
                      : debug.status === 'starting'
                        ? '启动中…'
                        : debug.status === 'exited'
                          ? '调试已结束'
                          : ''}
                  </span>
                )}
              </div>
              <div className="debug-vars" data-testid="debug-vars">
                {debugPaused && debug.stop ? (
                  debug.stop.variables.length > 0 ? (
                    debug.stop.variables.map((item) => (
                      <div className="debug-var" key={item.name}>
                        <span className="debug-var-name">{item.name}</span>
                        <span
                          className="debug-var-value"
                          title={item.type ? `${item.type} ${item.value}` : item.value}
                        >
                          {item.value}
                        </span>
                      </div>
                    ))
                  ) : (
                    <span className="debug-empty">当前作用域没有变量</span>
                  )
                ) : (
                  <span className="debug-empty">
                    {debug.status === 'running'
                      ? '程序运行中，暂停后显示变量'
                      : debug.status === 'starting'
                        ? '正在准备调试…'
                        : debug.status === 'exited'
                          ? '调试已结束'
                          : (debug.error ?? '')}
                  </span>
                )}
              </div>
            </div>
          )}
          <label className="run-label">输出</label>
          <pre className="run-output" data-testid="run-output">
            {debugShown
              ? debugText
              : error
                ? error
                : result
                  ? result.stdout || result.stderr || result.compileOutput || '(没有输出)'
                  : '按 Ctrl+Enter 运行'}
          </pre>
          {!debugShown && result?.compileOutput && result.status !== 'OK' && result.status !== 'AC' && (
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
