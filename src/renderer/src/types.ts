// 渲染进程的领域类型统一从 shared/api.d.ts 取，避免两处各写一份 TreeNode 漂移。
export type { TreeNode, WorkspaceInfo, FileContent } from '../../shared/api'

/** 编辑器里打开的一个文件（比 FileContent 多一个显示名） */
export interface OpenFile {
  path: string
  name: string
  content: string
}
