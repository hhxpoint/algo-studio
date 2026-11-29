export interface TreeNode {
  name: string
  path: string
  type: 'dir' | 'file'
  children?: TreeNode[]
}

export interface WorkspaceInfo {
  root: string
  name: string
  tree: TreeNode[]
}

export interface OpenFile {
  path: string
  name: string
  content: string
}
