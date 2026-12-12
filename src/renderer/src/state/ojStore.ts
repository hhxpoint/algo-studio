import { create } from 'zustand'
import type { OjId, ProblemBrief, ProblemDetail } from '../../../shared/api'
import { useWorkspace } from './store'
import { basename } from '../utils/path'

interface OjState {
  oj: OjId
  keyword: string
  results: ProblemBrief[]
  loading: boolean
  detail: ProblemDetail | null
  detailLoading: boolean
  error: string | null
  creating: boolean
  createdDir: string | null

  setOj: (oj: OjId) => void
  setKeyword: (keyword: string) => void
  search: () => Promise<void>
  open: (id: string) => Promise<void>
  back: () => void
  create: (id: string) => Promise<void>
}

export const useOj = create<OjState>((set, get) => ({
  oj: 'leetcode',
  keyword: '',
  results: [],
  loading: false,
  detail: null,
  detailLoading: false,
  error: null,
  creating: false,
  createdDir: null,

  setOj: (oj) => set({ oj, results: [], detail: null, error: null }),
  setKeyword: (keyword) => set({ keyword }),

  search: async () => {
    const { oj, keyword } = get()
    set({ loading: true, error: null, detail: null })
    try {
      const results = await window.api.ojSearch(oj, keyword)
      set({ results, loading: false })
    } catch (e) {
      set({
        loading: false,
        error: e instanceof Error ? e.message : String(e),
        results: []
      })
    }
  },

  open: async (id) => {
    const { oj } = get()
    set({ detailLoading: true, error: null, createdDir: null })
    try {
      const detail = await window.api.ojFetch(oj, id)
      set({ detail, detailLoading: false })
    } catch (e) {
      set({ detailLoading: false, error: e instanceof Error ? e.message : String(e) })
    }
  },

  back: () => set({ detail: null, error: null, createdDir: null }),

  create: async (id) => {
    const { oj } = get()
    set({ creating: true, error: null })
    try {
      const result = await window.api.ojCreate(oj, id)
      set({ creating: false, createdDir: result.dir })

      // 新目录要立刻出现在文件树里，并把代码骨架直接开成标签——少一次手动找文件
      const workspace = useWorkspace.getState()
      await workspace.refreshTree()
      const target =
        result.files.find((file) => /\.(cpp|cc|cxx|py)$/i.test(file)) ?? result.files[0]
      if (target) {
        const file = await window.api.readFile(target)
        workspace.openTab(file.path, basename(file.path), file.content)
      }
    } catch (e) {
      set({ creating: false, error: e instanceof Error ? e.message : String(e) })
    }
  }
}))
