import { useMemo } from 'react'
import { useOj } from '../state/ojStore'
import { useRun } from '../state/runStore'
import { renderMarkdown } from '../utils/markdown'
import type { OjId } from '../../../shared/api'

const OJ_LABEL: Record<OjId, string> = { leetcode: '力扣', luogu: '洛谷' }

export default function ProblemPanel() {
  const oj = useOj((s) => s.oj)
  const keyword = useOj((s) => s.keyword)
  const results = useOj((s) => s.results)
  const loading = useOj((s) => s.loading)
  const detail = useOj((s) => s.detail)
  const detailLoading = useOj((s) => s.detailLoading)
  const error = useOj((s) => s.error)
  const creating = useOj((s) => s.creating)
  const created = useOj((s) => s.created)
  const setOj = useOj((s) => s.setOj)
  const setKeyword = useOj((s) => s.setKeyword)
  const search = useOj((s) => s.search)
  const open = useOj((s) => s.open)
  const back = useOj((s) => s.back)
  const create = useOj((s) => s.create)

  const html = useMemo(() => (detail ? renderMarkdown(detail.content) : ''), [detail])

  // 这道题的目录建过一次之后，按钮的实际作用就是「打开已有的题解」：主进程不会覆盖任何已有文件
  const createLabel = creating ? '创建中…' : created ? '打开题解文件' : '创建题解文件'
  const createdMessage = created
    ? created.created === 0
      ? `题解目录已存在，没有改动任何文件：${created.dir}`
      : created.skipped > 0
        ? `补建了 ${created.created} 个文件，${created.skipped} 个已有文件保持原样：${created.dir}`
        : `已创建：${created.dir}`
    : ''

  const fillSample = (index: number): void => {
    if (!detail) return
    const sample = detail.samples[index]
    if (!sample) return
    const run = useRun.getState()
    run.setOpen(true)
    run.setStdin(sample.input)
    run.setExpected(sample.output)
  }

  return (
    <div className="oj" data-testid="problem-panel">
      <div className="oj-toolbar">
        <div className="oj-switch">
          {(['leetcode', 'luogu'] as OjId[]).map((id) => (
            <button
              key={id}
              className={`oj-tab${oj === id ? ' is-active' : ''}`}
              onClick={() => setOj(id)}
            >
              {OJ_LABEL[id]}
            </button>
          ))}
        </div>
        <div className="oj-search">
          <input
            value={keyword}
            placeholder={oj === 'luogu' ? '题号，如 P1001' : '题名或关键词'}
            onChange={(e) => setKeyword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void search()
            }}
            data-testid="oj-keyword"
          />
          <button className="ghost-btn" onClick={() => void search()} disabled={loading}>
            {loading ? '…' : '搜索'}
          </button>
        </div>
      </div>

      {error && <div className="oj-error">{error}</div>}

      {detail ? (
        <div className="oj-detail">
          <div className="oj-detail-head">
            <button className="ghost-btn" onClick={back}>
              ← 返回
            </button>
            <span className="oj-detail-title">
              {detail.id}. {detail.title}
            </span>
            <span className="oj-badge">{detail.difficulty}</span>
          </div>

          <div className="oj-actions">
            <button
              className="primary-btn"
              disabled={creating}
              // 取题面、建题解用的都是 slug：力扣的 id 是题号（"1"），接口不认
              onClick={() => void create(detail.slug)}
              data-testid="oj-create"
            >
              {createLabel}
            </button>
            <button className="ghost-btn" onClick={() => void open(detail.slug)}>
              刷新
            </button>
          </div>
          {createdMessage && <div className="oj-created">{createdMessage}</div>}

          {detail.samples.length > 0 && (
            <div className="oj-samples">
              {detail.samples.map((sample, i) => (
                <div className="oj-sample" key={i}>
                  <div className="oj-sample-head">
                    <span>样例 {i + 1}</span>
                    <button className="ghost-btn" onClick={() => fillSample(i)}>
                      填入运行面板
                    </button>
                  </div>
                  <pre className="oj-sample-io">输入： {sample.input}</pre>
                  <pre className="oj-sample-io">输出： {sample.output}</pre>
                </div>
              ))}
            </div>
          )}

          <div className="oj-content markdown" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      ) : (
        <div className="oj-list" data-testid="oj-list">
          {detailLoading && <div className="oj-empty">正在拉题面…</div>}
          {!detailLoading && results.length === 0 && (
            <div className="oj-empty">
              {loading ? '搜索中…' : '输入关键词搜题（洛谷请直接填题号）'}
            </div>
          )}
          {results.map((p) => (
            <button key={p.slug} className="oj-row" onClick={() => void open(p.slug)}>
              <span className="oj-row-id">{p.id}</span>
              <span className="oj-row-title">{p.title}</span>
              {p.difficulty && <span className="oj-row-diff">{p.difficulty}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
