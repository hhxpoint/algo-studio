import { createProblemFiles, fetchProblem, search, type OjId } from '../core/oj'
import { problemId, searchKeyword } from '../core/oj/input'
import { handle } from './guard'
import { getWorkspaceRoot } from './workspace'

const OJS = new Set<OjId>(['library', 'leetcode', 'luogu'])

function assertOj(value: unknown): OjId {
  if (!OJS.has(value as OjId)) throw new Error(`不支持的平台: ${String(value)}`)
  return value as OjId
}

export function registerOjIpc(): void {
  handle('oj:search', async (_event, oj: unknown, keyword: unknown) =>
    search(assertOj(oj), searchKeyword(keyword))
  )

  handle('oj:fetch', async (_event, oj: unknown, id: unknown) =>
    fetchProblem(assertOj(oj), problemId(id))
  )

  handle('oj:create', async (_event, oj: unknown, id: unknown) => {
    const platform = assertOj(oj)
    const root = getWorkspaceRoot()
    if (!root) throw new Error('先打开一个目录，题解要落到那个目录里')
    const detail = await fetchProblem(platform, problemId(id))
    return createProblemFiles(root, platform, detail)
  })
}
