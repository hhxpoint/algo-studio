import { ipcMain } from 'electron'
import { parseSearchRequest, searchWorkspace } from '../core/search'
import type { SearchOutcome } from '../../shared/search'
import { getWorkspaceRoot } from './workspace'

export function registerSearchIpc(): void {
  // 搜索范围由主进程决定（当前工作区），渲染进程只给条件：它没有机会让主进程去翻别的目录
  ipcMain.handle('search:run', async (_event, raw: unknown): Promise<SearchOutcome> => {
    const query = parseSearchRequest(raw)
    const root = getWorkspaceRoot()
    if (!root) throw new Error('先打开一个目录，再搜索')
    return searchWorkspace(root, query)
  })
}
