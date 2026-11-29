import { BrowserWindow, dialog, ipcMain } from 'electron'
import { promises as fs } from 'node:fs'
import type { Dirent } from 'node:fs'
import * as path from 'node:path'

const IGNORED = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  '.vite',
  '.cache',
  '__pycache__',
  '.idea',
  '.vs'
])

const MAX_ENTRIES = 4000
const MAX_DEPTH = 8
const MAX_FILE_BYTES = 8 * 1024 * 1024

export interface TreeNode {
  name: string
  path: string
  type: 'dir' | 'file'
  children?: TreeNode[]
}

let allowedRoot: string | null = null

/** 给题库等模块用：当前工作区根目录 */
export function getWorkspaceRoot(): string | null {
  return allowedRoot
}

/** 所有文件操作必须先过这一关：路径必须落在已授权工作区内 */
function assertInside(target: string): string {
  if (!allowedRoot) throw new Error('尚未打开工作区')
  const abs = path.resolve(target)
  const rel = path.relative(allowedRoot, abs)
  if (rel === '') return abs
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`路径越界: ${target}`)
  }
  return abs
}

/** 给其它 IPC 模块复用的同一套边界判断 */
export function isInsideWorkspace(target: string): boolean {
  if (!allowedRoot) return false
  const rel = path.relative(allowedRoot, path.resolve(target))
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

async function readTree(dir: string, depth: number, counter: { n: number }): Promise<TreeNode[]> {
  if (depth > MAX_DEPTH) return []
  let entries: Dirent[]
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return []
  }

  const dirs: TreeNode[] = []
  const files: TreeNode[] = []

  for (const entry of entries) {
    if (counter.n >= MAX_ENTRIES) break
    if (entry.name.startsWith('.') && entry.name !== '.gitignore') continue
    if (IGNORED.has(entry.name)) continue

    const full = path.join(dir, entry.name)
    counter.n += 1

    if (entry.isDirectory()) {
      dirs.push({
        name: entry.name,
        path: full,
        type: 'dir',
        children: await readTree(full, depth + 1, counter)
      })
    } else if (entry.isFile()) {
      files.push({ name: entry.name, path: full, type: 'file' })
    }
  }

  const byName = (a: TreeNode, b: TreeNode): number =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })

  dirs.sort(byName)
  files.sort(byName)
  return [...dirs, ...files]
}

let lastTree: TreeNode[] = []

/** 打开一个工作区：授权根、生成文件树、缓存。对话框与「恢复上次目录」共用这一条路径。 */
export async function openWorkspace(dir: string): Promise<{ root: string; name: string; tree: TreeNode[] }> {
  allowedRoot = path.resolve(dir)
  lastTree = await readTree(allowedRoot, 0, { n: 0 })
  return { root: allowedRoot, name: path.basename(allowedRoot), tree: lastTree }
}

export function registerWorkspaceIpc(): void {
  ipcMain.handle('workspace:open', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const result = await dialog.showOpenDialog(win!, {
      title: '打开刷题目录',
      properties: ['openDirectory']
    })
    if (result.canceled || !result.filePaths[0]) return null
    return openWorkspace(result.filePaths[0])
  })

  ipcMain.handle('workspace:tree', async () => {
    if (!allowedRoot) return []
    lastTree = await readTree(allowedRoot, 0, { n: 0 })
    return lastTree
  })

  ipcMain.handle('workspace:read', async (_event, target: string) => {
    const abs = assertInside(target)
    const stat = await fs.stat(abs)
    if (stat.size > MAX_FILE_BYTES) throw new Error('文件超过 8MB，暂不支持打开')
    const content = await fs.readFile(abs, 'utf8')
    return { path: abs, content }
  })

  ipcMain.handle('workspace:write', async (_event, target: string, content: string) => {
    const abs = assertInside(target)
    await fs.mkdir(path.dirname(abs), { recursive: true })
    await fs.writeFile(abs, content, 'utf8')
    return { path: abs, bytes: Buffer.byteLength(content, 'utf8') }
  })

  ipcMain.handle('workspace:root', () => allowedRoot)
}
