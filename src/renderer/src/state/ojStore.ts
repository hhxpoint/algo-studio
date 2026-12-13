import { create } from 'zustand'
import type { OjId, ProblemBrief, ProblemDetail } from '../../../shared/api'
import { useWorkspace } from './store'
import { basename } from '../utils/path'

/** 「创建题解文件」的结果：目录、这次写了几个、有几个因为已存在而没动 */
export interface CreatedProblem {
  dir: string
  created: number
  skipped: number
}

interface OjState {
  oj: OjId
  keyword: string
  results: ProblemBrief[]
  loading: boolean
  detail: ProblemDetail | null
  detailLoading: boolean
  error: string | null
  creating: boolean
  created: CreatedProblem | null

  setOj: (oj: OjId) => void
  setKeyword: (keyword: string) => void
  search: () => Promise<void>
  open: (id: string) => Promise<void>
  back: () => void
  create: (id: string) => Promise<void>
}

/** 每次搜索递增。先发出的搜索可能后返回（网络慢），过期的结果不能盖掉新的 */
let searchSeq = 0

export const useOj = create<OjState>((set, get) => ({
  // 内置题库完全离线，打开就能用，所以是默认来源
  oj: 'library',
  keyword: '',
  results: [],
  loading: false,
  detail: null,
  detailLoading: false,
  error: null,
  creating: false,
  created: null,

  // 内置题库不联网，切过去或一输入就当场搜；在线平台要发请求，等用户按回车或点搜索
  setOj: (oj) => {
    set({ oj, results: [], detail: null, error: null, created: null })
    if (oj === 'library') void get().search()
  },
  setKeyword: (keyword) => {
    set({ keyword })
    if (get().oj === 'library') void get().search()
  },

  search: async () => {
    const { oj, keyword } = get()
    const seq = ++searchSeq
    set({ loading: true, error: null, detail: null })
    try {
      const results = await window.api.ojSearch(oj, keyword)
      if (seq === searchSeq) set({ results, loading: false })
    } catch (e) {
      if (seq !== searchSeq) return
      set({
        loading: false,
        error: e instanceof Error ? e.message : String(e),
        results: []
      })
    }
  },

  /** slug 是取题面的标识（力扣 two-sum、洛谷 P1001），不是列表里显示的题号 */
  open: async (slug) => {
    const { oj } = get()
    set({ detailLoading: true, error: null, created: null })
    try {
      const detail = await window.api.ojFetch(oj, slug)
      set({ detail, detailLoading: false })
    } catch (e) {
      set({ detailLoading: false, error: e instanceof Error ? e.message : String(e) })
    }
  },

  back: () => set({ detail: null, error: null, created: null }),

  create: async (slug) => {
    const { oj } = get()
    set({ creating: true, error: null })
    try {
      // 主进程只补上缺的文件：已经写好的题解不会被模板冲掉
      const result = await window.api.ojCreate(oj, slug)
      set({ creating: false, created: { dir: result.dir, created: result.files.length, skipped: result.skipped.length } })

      // 新目录要立刻出现在文件树里，并把代码直接开成标签——少一次手动找文件
      const workspace = useWorkspace.getState()
      await workspace.refreshTree()
      // 优先打开这次新建的骨架；目录已存在时打开已有的 solution.cpp（主进程没有覆盖它）
      const isCode = (file: string): boolean => /\.(cpp|cc|cxx|py)$/i.test(file)
      const target =
        result.files.find(isCode) ??
        result.skipped.find((file) => isCode(file) && basename(file) === 'solution.cpp') ??
        result.files[0] ??
        result.skipped[0]
      if (target) {
        const file = await window.api.readFile(target)
        workspace.openTab(file.path, basename(file.path), file.content)
      }
    } catch (e) {
      set({ creating: false, error: e instanceof Error ? e.message : String(e) })
    }
  }
}))
