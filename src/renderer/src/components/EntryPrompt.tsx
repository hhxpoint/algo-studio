import { useEffect, useRef, useState, type FormEvent } from 'react'

interface Props {
  title: string
  initial?: string
  confirmLabel: string
  onSubmit: (value: string) => Promise<void> | void
  onCancel: () => void
}

/** 新建/改名的输入框。Electron 里没有 window.prompt，只能用这种小对话框 */
export default function EntryPrompt({
  title,
  initial = '',
  confirmLabel,
  onSubmit,
  onCancel
}: Props) {
  const [value, setValue] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
    return () => cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !busy) onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onCancel])

  const submit = async (e: FormEvent): Promise<void> => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await onSubmit(value)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel()
      }}
    >
      <form className="modal" onSubmit={(e) => void submit(e)}>
        <div className="modal-title">{title}</div>
        <input
          ref={inputRef}
          className="modal-input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          spellCheck={false}
          aria-label={title}
        />
        {error ? <div className="modal-error">{error}</div> : null}
        <div className="modal-actions">
          <button type="button" className="ghost-btn" onClick={onCancel} disabled={busy}>
            取消
          </button>
          <button type="submit" className="primary-btn" disabled={busy || value.length === 0}>
            {busy ? '处理中…' : confirmLabel}
          </button>
        </div>
      </form>
    </div>
  )
}
