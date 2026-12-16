import { create } from 'zustand'
import { IDLE_DEBUG, type DebugSnapshot } from '../../../shared/debug'

interface DebugState {
  snapshot: DebugSnapshot
  /** 每个文件的断点行号（升序）；只在内存里，重启后不保留 */
  breakpoints: Record<string, number[]>

  setSnapshot: (snapshot: DebugSnapshot) => void
  toggleBreakpoint: (file: string, line: number) => void
  clearBreakpoints: (file: string) => void
}

function isLive(snapshot: DebugSnapshot): boolean {
  return (
    snapshot.status === 'starting' || snapshot.status === 'running' || snapshot.status === 'paused'
  )
}

export const useDebug = create<DebugState>((set, get) => ({
  snapshot: { ...IDLE_DEBUG },
  breakpoints: {},

  setSnapshot: (snapshot) => set({ snapshot }),

  toggleBreakpoint: (file, line) => {
    if (!Number.isFinite(line) || line <= 0) return
    const current = get().breakpoints[file] ?? []
    const next = current.includes(line)
      ? current.filter((item) => item !== line)
      : [...current, line].sort((a, b) => a - b)
    const breakpoints = { ...get().breakpoints }
    if (next.length > 0) breakpoints[file] = next
    else delete breakpoints[file]
    set({ breakpoints })

    // 正在调试同一个文件时，把断点变更同步给调试器（暂停时才能改，运行中先记着）
    const snapshot = get().snapshot
    if (snapshot.active && snapshot.file === file && (snapshot.status === 'paused' || snapshot.status === 'running')) {
      void window.api.debugSetBreakpoints(next).catch(() => {})
    }
  },

  clearBreakpoints: (file) => {
    const breakpoints = { ...get().breakpoints }
    if (!(file in breakpoints)) return
    delete breakpoints[file]
    set({ breakpoints })
    const snapshot = get().snapshot
    if (snapshot.active && snapshot.file === file) {
      void window.api.debugSetBreakpoints([]).catch(() => {})
    }
  }
}))

export function debugSessionLive(snapshot: DebugSnapshot): boolean {
  return isLive(snapshot)
}
