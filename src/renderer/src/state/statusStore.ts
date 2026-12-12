import { create } from 'zustand'

interface CursorState {
  line: number
  column: number
  setCursor: (line: number, column: number) => void
}

/**
 * 光标位置单独放一个 store：它每次按键都会变，挂在 App 上会让整棵树跟着重渲染。
 * 只有状态栏那一小块订阅它。
 */
export const useCursor = create<CursorState>((set) => ({
  line: 1,
  column: 1,
  setCursor: (line, column) =>
    set((state) => (state.line === line && state.column === column ? state : { line, column }))
}))
