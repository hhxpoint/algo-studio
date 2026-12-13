import { useEffect, useMemo } from 'react'
import { useOj } from '../state/ojStore'
import { useRun } from '../state/runStore'
import { renderMarkdown } from '../utils/markdown'
import type { OjId } from '../../../shared/api'

/** 内置题库排在最前：它不联网，打开就能用 */
const OJ_ORDER: OjId[] = ['library', 'leetcode', 'luogu']
const OJ_LABEL: Record<OjId, string> = { library: '内置题库', leetcode: '力扣', luogu: '洛谷' }
/** 在线平台要发请求到外站，先说明一声 */
const OJ_HINT: Partial<Record<OjId, string>> = { leetcode: '需要联网', luogu: '需要联网' }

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

  // 默认就是内置题库：面板第一次出现时把题目列出来，不用用户先搜一次
  useEffect(() => {
    const { oj, results, loading, detail, search } = useOj.getState()
    if (oj === 'library' && results.length === 0 && !loading && !detail) void search()
  }, [])

  const html = useMemo(() => (detail ? renderMarkdown(detail.content) : ''), [detail])

  const isLibrary = oj === 'library'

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
          {OJ_ORDER.map((id) => (
            <button
              key={id}
              className={`oj-tab${oj === id ? ' is-active' : ''}`}
              title={OJ_HINT[id]}
              onClick={() => setOj(id)}
            >
              {OJ_LABEL[id]}
            </button>
          ))}
        </div>
        <div className="oj-search">
          <input
            value={keyword}
            placeholder={isLibrary ? '题名、题号或标签' : oj === 'luogu' ? '题号，如 P1001' : '题名或关键词'}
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
            {detail.tags?.map((tag) => (
              <span className="oj-badge" key={tag}>
                {tag}
              </span>
            ))}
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
              {loading
                ? '搜索中…'
                : isLibrary
                  ? keyword.trim()
                    ? `没有匹配「${keyword.trim()}」的题目`
                    : '题库里还没有题目'
                  : oj === 'luogu'
                    ? '输入关键词搜题（洛谷请直接填题号）'
                    : '输入关键词搜题'}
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
