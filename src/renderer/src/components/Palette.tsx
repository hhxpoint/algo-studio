import { useEffect, useMemo, useRef, useState } from 'react'
import { fuzzyFilter } from '../utils/fuzzy'

export interface PaletteItem {
  id: string
  label: string
  hint?: string
  run: () => void
}

interface Props {
  open: boolean
  placeholder: string
  items: PaletteItem[]
  emptyText?: string
  onClose: () => void
}

export default function Palette({ open, placeholder, items, emptyText, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)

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

  if (!open) return null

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
            if (e.key === 'Escape') {
              e.preventDefault()
              onClose()
            } else if (e.key === 'ArrowDown') {
              e.preventDefault()
              setIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setIndex((i) => (filtered.length ? (i - 1 + filtered.length) % filtered.length : 0))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              run(filtered[index])
            }
          }}
        />
        <div className="palette-list">
          {filtered.length === 0 && <div className="palette-empty">{emptyText ?? '没有匹配项'}</div>}
          {filtered.slice(0, 60).map((item, i) => (
            <div
              key={item.id}
              className={`palette-row${i === index ? ' is-active' : ''}`}
              onMouseEnter={() => setIndex(i)}
              onClick={() => run(item)}
            >
              <span className="palette-label">{item.label}</span>
              {item.hint && <span className="palette-hint">{item.hint}</span>}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
