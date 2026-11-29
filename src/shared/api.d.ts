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

export interface FileContent {
  path: string
  content: string
}

export interface SaveResult {
  path: string
  bytes: number
}

declare global {
  interface Window {
    api: {
      openFolder: () => Promise<WorkspaceInfo | null>
      loadTree: () => Promise<TreeNode[]>
      readFile: (target: string) => Promise<FileContent>
      writeFile: (target: string, content: string) => Promise<SaveResult>
      getRoot: () => Promise<string | null>
    }
  }
}
