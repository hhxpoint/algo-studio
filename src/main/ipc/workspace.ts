import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { promises as fs, watch, type FSWatcher } from 'node:fs'
import type { Dirent } from 'node:fs'
import * as path from 'node:path'
import {
  createEntry,
  renameEntry,
  trashEntry,
  type FileOpsDeps
} from '../core/file-ops'
import { IGNORED_DIRS, isHiddenEntry, MAX_SCAN_DEPTH } from '../core/workspace-rules'

const MAX_ENTRIES = 4000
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
  if (depth > MAX_SCAN_DEPTH) return []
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
    if (isHiddenEntry(entry.name)) continue
    if (IGNORED_DIRS.has(entry.name)) continue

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
let treePromise: Promise<TreeNode[]> | null = null
let treeGeneration = 0
let watcher: FSWatcher | null = null
let notifyTimer: ReturnType<typeof setTimeout> | null = null

function shouldIgnoreWatch(rel: string): boolean {
  const parts = rel.replace(/\\/g, '/').split('/')
  return parts.some((part) => !part || part.startsWith('.') || IGNORED_DIRS.has(part))
}

function broadcastTreeChanged(): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('workspace:tree-changed')
  }
}

function scheduleTreeChanged(): void {
  if (notifyTimer) clearTimeout(notifyTimer)
  notifyTimer = setTimeout(() => {
    notifyTimer = null
    broadcastTreeChanged()
  }, 350)
}

function startWatcher(root: string): void {
  stopWorkspaceWatcher()
  try {
    watcher = watch(root, { recursive: true }, (_event, filename) => {
      const rel = typeof filename === 'string' ? filename : String(filename ?? '')
      if (rel && shouldIgnoreWatch(rel)) return
      scheduleTreeChanged()
    })
    watcher.on('error', () => stopWorkspaceWatcher())
  } catch {
    // 某些网络盘 / 受限目录不支持递归监听：退化成手动刷新，不影响其它功能
    watcher = null
  }
}

export function stopWorkspaceWatcher(): void {
  if (notifyTimer) {
    clearTimeout(notifyTimer)
    notifyTimer = null
  }
  watcher?.close()
  watcher = null
}

/** 打开一个工作区：授权根、生成文件树、缓存。对话框与「恢复上次目录」共用这一条路径。 */
export async function openWorkspace(dir: string): Promise<{ root: string; name: string; tree: TreeNode[] }> {
  const root = path.resolve(dir)
  const generation = ++treeGeneration
  allowedRoot = root
  startWatcher(root)
  // 根目录在扫描前就已授权：窗口可以立刻启动，渲染进程的 getRoot 不会拿到 null
  const pending = readTree(root, 0, { n: 0 })
  treePromise = pending
  const tree = await pending
  // 扫描期间用户又打开了别的目录：这次结果只返回给调用方，不能覆盖全局缓存
  if (generation === treeGeneration) {
    lastTree = tree
    if (treePromise === pending) treePromise = null
  }
  return { root, name: path.basename(root), tree }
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
    const generation = treeGeneration
    if (treePromise) {
      const pending = treePromise
      const tree = await pending
      if (generation === treeGeneration) {
        lastTree = tree
        if (treePromise === pending) treePromise = null
      }
      return tree
    }
    const tree = await readTree(allowedRoot, 0, { n: 0 })
    if (generation === treeGeneration) lastTree = tree
    return tree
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

  // 文件树上的操作。路径一律先过工作区边界这道关；名字的规则和不覆盖的保证在 core/file-ops 里
  const fileOps = (): FileOpsDeps => ({
    root: allowedRoot ?? '',
    trash: (target) => shell.trashItem(target),
    assertAllowed: (target) => assertInside(target)
  })

  ipcMain.handle('workspace:create', async (_event, target: unknown, kind: unknown) => {
    if (kind !== 'file' && kind !== 'dir') throw new Error('只能新建文件或目录')
    return { path: await createEntry(fileOps(), target as string, kind) }
  })

  ipcMain.handle('workspace:rename', async (_event, target: unknown, name: unknown) =>
    renameEntry(fileOps(), target as string, name)
  )

  ipcMain.handle('workspace:trash', async (_event, target: unknown) => ({
    path: await trashEntry(fileOps(), target as string)
  }))

  ipcMain.handle('workspace:reveal', async (_event, target: unknown) => {
    if (typeof target !== 'string' || !target) throw new Error('缺少路径')
    shell.showItemInFolder(assertInside(target))
  })

  ipcMain.handle('workspace:root', () => allowedRoot)
}
