import { create } from 'zustand'
import type { TreeNode } from '../types'
import {
  clearDocuments,
  closeDocument,
  isDocumentDirty,
  markDocumentSaved,
  moveDocumentUnder,
  openDocument,
  setDocumentText
} from './documents'

export interface Tab {
  path: string
  name: string
  /** 由 documents.ts 的内容与保存基线比较得出，只在翻转时更新 */
  dirty: boolean
}

interface WorkspaceStore {
  root: string | null
  rootName: string | null
  tree: TreeNode[]
  tabs: Tab[]
  activePath: string | null
  restoreCursor: { path: string; line: number; column: number } | null

  setWorkspace: (root: string, name: string, tree: TreeNode[]) => void
  refreshTree: () => Promise<void>
  openTab: (path: string, name: string, content: string) => void
  closeTab: (path: string) => void
  closeAll: () => void
  activate: (path: string) => void
  updateDocument: (path: string, text: string) => void
  markSaved: (path: string, written?: string) => void
  renamePath: (from: string, to: string, name: string) => void
  setRestoreCursor: (cursor: WorkspaceStore['restoreCursor']) => void
  consumeRestoreCursor: () => void
}

function withDirty(tabs: Tab[], path: string, dirty: boolean): Tab[] {
  const index = tabs.findIndex((tab) => tab.path === path)
  if (index === -1 || tabs[index].dirty === dirty) return tabs
  const next = tabs.slice()
  next[index] = { ...next[index], dirty }
  return next
}

export const useWorkspace = create<WorkspaceStore>((set, get) => ({
  root: null,
  rootName: null,
  tree: [],
  tabs: [],
  activePath: null,
  restoreCursor: null,

  setWorkspace: (root, rootName, tree) => set({ root, rootName, tree }),

  refreshTree: async () => {
    const root = get().root
    if (!root) return
    try {
      const tree = await window.api.loadTree()
      // 扫描期间可能已经切换工作区：旧结果不能盖掉新树
      if (get().root === root) set({ tree })
    } catch {
      // 目录被移走/无权限时保持旧树，不要打断编辑
    }
  },

  openTab: (path, name, content) => {
    openDocument(path, content)
    set((s) => {
      const existing = s.tabs.find((t) => t.path === path)
      if (existing) return { activePath: path }
      return {
        tabs: [...s.tabs, { path, name, dirty: false }],
        activePath: path
      }
    })
  },

  closeTab: (path) => {
    closeDocument(path)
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
    })
  },

  closeAll: () => {
    clearDocuments()
    set({ tabs: [], activePath: null })
  },

  activate: (path) => set({ activePath: path }),

  // 打字走这里：正文写进 documents，只有脏标记翻转才 set() 一次
  updateDocument: (path, text) => {
    if (setDocumentText(path, text) !== true) return
    const dirty = isDocumentDirty(path)
    set((s) => ({ tabs: withDirty(s.tabs, path, dirty) }))
  },

  markSaved: (path, written) => {
    const dirty = markDocumentSaved(path, written)
    set((s) => ({ tabs: withDirty(s.tabs, path, dirty) }))
  },

  renamePath: (from, to, name) => {
    moveDocumentUnder(from, to)
    set((s) => {
      const remap = (path: string): string => {
        if (path === from) return to
        if (path.startsWith(`${from}/`) || path.startsWith(`${from}\\`)) {
          return to + path.slice(from.length)
        }
        return path
      }
      let changed = false
      const tabs = s.tabs.map((tab) => {
        const path = remap(tab.path)
        if (path === tab.path) return tab
        changed = true
        return { ...tab, path, name: tab.path === from ? name : tab.name }
      })
      const activePath = s.activePath ? remap(s.activePath) : null
      const restoreCursor = s.restoreCursor
        ? { ...s.restoreCursor, path: remap(s.restoreCursor.path) }
        : null
      return changed ? { tabs, activePath, restoreCursor } : { activePath, restoreCursor }
    })
  },

  setRestoreCursor: (restoreCursor) => set({ restoreCursor }),
  consumeRestoreCursor: () => set({ restoreCursor: null })
}))

/** 活动标签：用 path 取，避免每次选择器都返回新对象 */
export const useActiveTab = (): Tab | null => {
  const tabs = useWorkspace((s) => s.tabs)
  const activePath = useWorkspace((s) => s.activePath)
  return tabs.find((t) => t.path === activePath) ?? null
}
