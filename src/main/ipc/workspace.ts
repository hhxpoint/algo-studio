import { BrowserWindow, dialog } from 'electron'
import { promises as fs, watch, type FSWatcher } from 'node:fs'
import type { Dirent } from 'node:fs'
import * as path from 'node:path'
import { readTextFile } from '../core/file-io'
import { createWorkspaceBoundary } from '../core/workspace-path'
import { handle } from './guard'

const IGNORED = new Set([
  'node_modules',
  '.git',
  'dist',
  'out',
  'release',
  'build',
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

const boundary = createWorkspaceBoundary()

/** 给题库等模块用：当前工作区根目录 */
export function getWorkspaceRoot(): string | null {
  return boundary.root()
}

/**
 * 给其它 IPC 模块复用的同一道关：读写某个路径之前必须调用。
 * 先做词法判断，再把符号链接 / junction 解析成真实路径判断一次——
 * 工作区里一个指向外面的 junction，词法上是在工作区内的。
 */
export function assertInsideWorkspace(target: string): Promise<string> {
  return boundary.assertAllowed(target)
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

    // 符号链接与 junction 既不算目录也不算文件，不会出现在树里：
    // 它们指向的内容在工作区之外，本来也不该从这里打开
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
  return parts.some((part) => !part || part.startsWith('.') || IGNORED.has(part))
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
  boundary.authorize(root)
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
  handle('workspace:open', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options = { title: '打开刷题目录', properties: ['openDirectory' as const] }
    const result = win && !win.isDestroyed() ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
    if (result.canceled || !result.filePaths[0]) return null
    return openWorkspace(result.filePaths[0])
  })

  handle('workspace:tree', async () => {
    const root = boundary.root()
    if (!root) return []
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
    const tree = await readTree(root, 0, { n: 0 })
    if (generation === treeGeneration) lastTree = tree
    return tree
  })

  handle('workspace:read', async (_event, target: string) => {
    const abs = await boundary.assertAllowed(target)
    // 二进制 / UTF-16 / 非 UTF-8 的文件会在这里被拒绝，而不是打开成乱码再在保存时写坏
    const content = await readTextFile(abs, MAX_FILE_BYTES)
    return { path: abs, content }
  })

  handle('workspace:write', async (_event, target: string, content: string) => {
    if (typeof content !== 'string') throw new Error('文件内容格式不对')
    const abs = await boundary.assertAllowed(target)
    await fs.mkdir(path.dirname(abs), { recursive: true })
    await fs.writeFile(abs, content, 'utf8')
    return { path: abs, bytes: Buffer.byteLength(content, 'utf8') }
  })

  handle('workspace:root', () => boundary.root())
}
