import { create } from 'zustand'
import type { TreeNode } from '../types'

export interface Tab {
  path: string
  name: string
  content: string
  /** 最后一次落盘的内容，用来判断脏标记，比布尔量可靠（撤销回去就不脏了） */
  saved: string
}

interface WorkspaceStore {
  root: string | null
  rootName: string | null
  tree: TreeNode[]
  tabs: Tab[]
  activePath: string | null
  restoreCursor: { path: string; line: number; column: number } | null

  setWorkspace: (root: string, name: string, tree: TreeNode[]) => void
  openTab: (path: string, name: string, content: string) => void
  closeTab: (path: string) => void
  closeAll: () => void
  activate: (path: string) => void
  updateContent: (path: string, content: string) => void
  markSaved: (path: string) => void
  setRestoreCursor: (cursor: WorkspaceStore['restoreCursor']) => void
  consumeRestoreCursor: () => void
}

export const useWorkspace = create<WorkspaceStore>((set) => ({
  root: null,
  rootName: null,
  tree: [],
  tabs: [],
  activePath: null,
  restoreCursor: null,

  setWorkspace: (root, rootName, tree) => set({ root, rootName, tree }),

  openTab: (path, name, content) =>
    set((s) => {
      const existing = s.tabs.find((t) => t.path === path)
      if (existing) return { activePath: path }
      return {
        tabs: [...s.tabs, { path, name, content, saved: content }],
        activePath: path
      }
    }),

  closeTab: (path) =>
    set((s) => {
      const index = s.tabs.findIndex((t) => t.path === path)
      if (index === -1) return s
      const tabs = s.tabs.filter((t) => t.path !== path)
      let activePath = s.activePath
      if (s.activePath === path) {
        const next = tabs[index] ?? tabs[index - 1] ?? null
        activePath = next?.path ?? null
      }
      return { tabs, activePath }
    }),

  closeAll: () => set({ tabs: [], activePath: null }),

  activate: (path) => set({ activePath: path }),

  updateContent: (path, content) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.path === path ? { ...t, content } : t))
    })),

  markSaved: (path) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.path === path ? { ...t, saved: t.content } : t))
    })),

  setRestoreCursor: (restoreCursor) => set({ restoreCursor }),
  consumeRestoreCursor: () => set({ restoreCursor: null })
}))

/** 活动标签：用 path 取，避免每次选择器都返回新对象 */
export const useActiveTab = (): Tab | null => {
  const tabs = useWorkspace((s) => s.tabs)
  const activePath = useWorkspace((s) => s.activePath)
  return tabs.find((t) => t.path === activePath) ?? null
}
