import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { fuzzyFilter, fuzzyPositions } from '../utils/fuzzy'

export interface PaletteItem {
  id: string
  label: string
  hint?: string
  run: () => void
}

const MAX_ROWS = 60

interface Props {
  open: boolean
  placeholder: string
  items: PaletteItem[]
  emptyText?: string
  onClose: () => void
}

/** 把 [from, from + text.length) 区间里的命中字符标亮，连续命中合并成一段 */
function mark(text: string, hits: Set<number>, from: number): ReactNode {
  if (hits.size === 0) return text
  const out: ReactNode[] = []
  for (let i = 0; i < text.length; ) {
    const on = hits.has(from + i)
    let j = i + 1
    while (j < text.length && hits.has(from + j) === on) j++
    const part = text.slice(i, j)
    out.push(on ? <mark key={i}>{part}</mark> : <span key={i}>{part}</span>)
    i = j
  }
  return out
}

export default function Palette({ open, placeholder, items, emptyText, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    setQuery('')
    setIndex(0)
    // 面板一开就聚焦，否则要先点一下输入框才能打字
    requestAnimationFrame(() => inputRef.current?.focus())
  }, [open])

  // Esc 在整个窗口都生效：焦点跑到别处时也能关掉
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const filtered = useMemo(
    () => fuzzyFilter(items, query, (i) => `${i.label} ${i.hint ?? ''}`),
    [items, query]
  )

  useEffect(() => {
    setIndex((i) => (i >= filtered.length ? 0 : i))
  }, [filtered.length])

  // 键盘选中项必须始终可见
  useEffect(() => {
    if (!open) return
    listRef.current?.querySelector('.palette-row.is-active')?.scrollIntoView({ block: 'nearest' })
  }, [open, index, filtered])

  if (!open) return null

  const visible = filtered.slice(0, MAX_ROWS)

  const run = (item: PaletteItem | undefined): void => {
    if (!item) return
    item.run()
    onClose()
  }

  return (
    <div className="palette-overlay" onMouseDown={onClose}>
      <div className="palette" onMouseDown={(e) => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="palette-input"
          value={query}
          placeholder={placeholder}
          onChange={(e) => {
            setQuery(e.target.value)
            setIndex(0)
          }}
          onKeyDown={(e) => {
            // 输入法组字期间，回车和方向键归输入法
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === 'Escape') {
              e.preventDefault()
              onClose()
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              setIndex((i) => (visible.length ? (i + 1) % visible.length : 0))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setIndex((i) => (visible.length ? (i - 1 + visible.length) % visible.length : 0))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              run(filtered[index])
            }
          }}
        />
        <div className="palette-list" ref={listRef}>
          {filtered.length === 0 && <div className="palette-empty">{emptyText ?? '没有匹配项'}</div>}
          {visible.map((item, i) => {
            const hits = new Set(fuzzyPositions(query, `${item.label} ${item.hint ?? ''}`))
            return (
            <div
              key={item.id}
              className={`palette-row${i === index ? ' is-active' : ''}`}
              onMouseEnter={() => setIndex(i)}
              onClick={() => run(item)}
            >
              <span className="palette-label">{mark(item.label, hits, 0)}</span>
              {item.hint && (
                <span className="palette-hint">{mark(item.hint, hits, item.label.length + 1)}</span>
              )}
            </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
