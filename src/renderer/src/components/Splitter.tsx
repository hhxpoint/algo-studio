import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent
} from 'react'

type Orientation = 'vertical' | 'horizontal'

interface Props {
  orientation: Orientation
  value: number
  min: number
  max: number
  defaultValue: number
  onChange: (value: number) => void
  label: string
  testId?: string
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)))
}

/**
 * 分栏拖拽条。
 *
 * 不用第三方 split-pane：这里只需要两条线，自己写能把指针捕获、双击复位、
 * 键盘调整和窗口边界钳制都做干净，也不额外增加依赖。
 */
export default function Splitter({
  orientation,
  value,
  min,
  max,
  defaultValue,
  onChange,
  label,
  testId
}: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const startRef = useRef({ pointer: 0, value: 0 })
  const draggingRef = useRef(false)
  const [dragging, setDragging] = useState(false)

  const parentLimit = useCallback((): number => {
    const parent = ref.current?.parentElement
    if (!parent) return max
    const size =
      orientation === 'vertical' ? parent.clientWidth : parent.clientHeight
    // 给编辑区留足空间：侧栏至少让出 420px，运行面板之上至少留 150px
    const reserve = orientation === 'vertical' ? 420 : 150
    const byParent = size - reserve - (orientation === 'horizontal' ? 34 : 0)
    return clamp(Math.min(max, byParent), min, max)
  }, [max, min, orientation])

  const finish = useCallback(() => {
    draggingRef.current = false
    setDragging(false)
    document.body.classList.remove('is-resizing', 'is-resizing-col', 'is-resizing-row')
  }, [])

  useEffect(
    () => () => {
      document.body.classList.remove('is-resizing', 'is-resizing-col', 'is-resizing-row')
    },
    []
  )

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) return
    event.preventDefault()
    // 合成拖拽（自动化测试）不一定有活动的 pointer，捕获失败也要继续
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // 忽略：没有指针捕获时仍可依赖事件冒泡拖动
    }
    draggingRef.current = true
    startRef.current = {
      pointer: orientation === 'vertical' ? event.clientX : event.clientY,
      value
    }
    setDragging(true)
    document.body.classList.add(
      'is-resizing',
      orientation === 'vertical' ? 'is-resizing-col' : 'is-resizing-row'
    )
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>): void => {
    // 用 ref 而不是 state：快速拖动时第一个 move 可能早于 React 重渲染
    if (!draggingRef.current) return
    const current = orientation === 'vertical' ? event.clientX : event.clientY
    const delta =
      orientation === 'vertical'
        ? current - startRef.current.pointer
        : startRef.current.pointer - current
    onChange(clamp(startRef.current.value + delta, min, parentLimit()))
  }

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>): void => {
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch {
      // 指针已经被系统释放
    }
    finish()
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const step = event.shiftKey ? 48 : 16
    let next: number | null = null
    if (orientation === 'vertical') {
      if (event.key === 'ArrowLeft') next = value - step
      else if (event.key === 'ArrowRight') next = value + step
    } else {
      if (event.key === 'ArrowUp') next = value + step
      else if (event.key === 'ArrowDown') next = value - step
    }
    if (event.key === 'Home') next = min
    else if (event.key === 'End') next = parentLimit()
    if (next === null) return
    event.preventDefault()
    onChange(clamp(next, min, parentLimit()))
  }

  return (
    <div
      ref={ref}
      className={`splitter is-${orientation}${dragging ? ' is-dragging' : ''}`}
      role="separator"
      aria-orientation={orientation}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      title="拖动调整大小；双击恢复默认"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onLostPointerCapture={finish}
      onDoubleClick={() => onChange(defaultValue)}
      onKeyDown={onKeyDown}
      data-testid={testId}
    >
      <span className="splitter-grip" aria-hidden="true" />
      {dragging ? (
        <span className="splitter-badge">{Math.round(value)} px</span>
      ) : null}
    </div>
  )
}
