import { useRef, useState } from 'react'
import type { SearchHit, SearchOutcome } from '../../../shared/search'
import Icon from './Icon'

interface Props {
  rootName: string | null
  onOpen: (path: string, line: number, column: number) => void
}

function baseName(relative: string): string {
  const parts = relative.split('/')
  return parts[parts.length - 1] ?? relative
}

function Preview({ hit }: { hit: SearchHit }) {
  const before = hit.preview.slice(0, hit.offset)
  const match = hit.preview.slice(hit.offset, hit.offset + hit.length)
  const after = hit.preview.slice(hit.offset + hit.length)
  return (
    <span className="search-preview">
      {before}
      <mark>{match}</mark>
      {after}
    </span>
  )
}

export default function SearchPanel({ rootName, onOpen }: Props) {
  const [text, setText] = useState('')
  const [caseSensitive, setCaseSensitive] = useState(false)
  const [wholeWord, setWholeWord] = useState(false)
  const [running, setRunning] = useState(false)
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 连续回车时只让最后一次的结果上屏：旧的慢查询不能盖掉新的
  const seqRef = useRef(0)

  const run = async (): Promise<void> => {
    if (!rootName || !text || running) return
    const seq = ++seqRef.current
    setRunning(true)
    setError(null)
    try {
      const result = await window.api.searchRun({ text, caseSensitive, wholeWord })
      if (seq === seqRef.current) setOutcome(result)
    } catch (e) {
      if (seq === seqRef.current) {
        setOutcome(null)
        setError(e instanceof Error ? e.message : String(e))
      }
    } finally {
      if (seq === seqRef.current) setRunning(false)
    }
  }

  return (
    <div className="search-panel">
      <form
        className="search-form"
        onSubmit={(e) => {
          e.preventDefault()
          void run()
        }}
      >
        <div className="search-input-row">
          <Icon kind="search" size={13} className="search-input-icon" />
          <input
            className="search-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="在工作区中搜索…"
            spellCheck={false}
            autoFocus
            aria-label="搜索文字"
          />
          {text ? (
            <button
              type="button"
              className="search-clear"
              title="清空"
              onClick={() => {
                setText('')
                setOutcome(null)
                setError(null)
              }}
            >
              ×
            </button>
          ) : null}
        </div>
        <div className="search-options">
          <button
            type="button"
            className={`search-toggle${caseSensitive ? ' is-on' : ''}`}
            aria-pressed={caseSensitive}
            title="区分大小写（默认智能：查找词里有大写才区分）"
            onClick={() => setCaseSensitive((v) => !v)}
          >
            Aa
          </button>
          <button
            type="button"
            className={`search-toggle${wholeWord ? ' is-on' : ''}`}
            aria-pressed={wholeWord}
            title="全词匹配"
            onClick={() => setWholeWord((v) => !v)}
          >
            ab
          </button>
          <button type="submit" className="search-go" disabled={!text || !rootName || running}>
            {running ? '搜索中…' : '搜索'}
          </button>
        </div>
      </form>

      {error ? <div className="search-status is-error">{error}</div> : null}

      {outcome ? (
        <div className="search-status">
          <span>
            {outcome.matchCount} 处匹配 · {outcome.files.length} 个文件 · {outcome.elapsedMs} ms
          </span>
          {outcome.truncated ? <span className="search-warn">结果不全</span> : null}
          {outcome.skipped.notText + outcome.skipped.tooLarge + outcome.skipped.unreadable > 0 ? (
            <span className="search-skipped">
              跳过 {outcome.skipped.notText} 个非文本
              {outcome.skipped.tooLarge > 0 ? `、${outcome.skipped.tooLarge} 个超大` : ''}
              {outcome.skipped.unreadable > 0 ? `、${outcome.skipped.unreadable} 个读不了` : ''}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="search-results">
        {!rootName ? (
          <div className="search-empty">先打开一个目录，再搜索</div>
        ) : outcome && outcome.files.length === 0 ? (
          <div className="search-empty">没有找到「{text}」</div>
        ) : outcome ? (
          outcome.files.map((file) => (
            <div className="search-file" key={file.path}>
              <div className="search-file-head" title={file.path}>
                <Icon name={baseName(file.relative)} size={13} />
                <span className="search-file-name">{file.relative}</span>
                <span className="search-file-count">{file.hits.length}</span>
              </div>
              {file.hits.map((hit, index) => (
                <button
                  type="button"
                  className="search-hit"
                  key={`${hit.line}:${hit.column}:${index}`}
                  onClick={() => onOpen(file.path, hit.line, hit.column)}
                  title={`第 ${hit.line} 行，第 ${hit.column} 列`}
                >
                  <span className="search-hit-line">{hit.line}</span>
                  <Preview hit={hit} />
                </button>
              ))}
              {file.truncated ? (
                <div className="search-file-more">这个文件的匹配太多，只列了前 {file.hits.length} 处</div>
              ) : null}
            </div>
          ))
        ) : (
          <div className="search-empty">
            输入文字后按回车。
            <br />
            搜索范围是整个目录，规则和文件树一致。
          </div>
        )}
      </div>
    </div>
  )
}
