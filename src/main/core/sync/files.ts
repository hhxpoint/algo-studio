import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { join, relative, sep } from 'node:path'

/** 同步时跳过的目录：构建产物、依赖、本地临时目录 */
const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  'out',
  'dist',
  'release',
  '.tmp',
  '.vite',
  '.cache',
  '__pycache__'
])

/** 单个文件上限，超过的不推（题解仓里不该出现大文件） */
export const MAX_FILE_BYTES = 2 * 1024 * 1024

export interface FileChange {
  /** 仓库内相对路径，永远用 / */
  path: string
  /** git blob 的 sha1 */
  sha: string
  content?: Buffer
  deleted?: boolean
}

export type FileState = Record<string, string>

/**
 * git 的 blob 哈希：sha1("blob <字节数>\0" + 内容)。
 * 必须和 GitHub 算出来的一致，否则每次同步都会以为文件变了，重复上传。
 */
export function gitBlobSha(content: Buffer): string {
  const header = Buffer.from(`blob ${content.length}\0`, 'utf8')
  return createHash('sha1').update(header).update(content).digest('hex')
}

function toPosix(path: string): string {
  return path.split(sep).join('/')
}

async function walk(root: string, dir: string, out: string[]): Promise<void> {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue
      await walk(root, join(dir, entry.name), out)
    } else if (entry.isFile()) {
      out.push(join(dir, entry.name))
    }
  }
}

/** 扫一遍工作区，返回 路径 -> 内容 */
export async function readWorkspaceFiles(root: string): Promise<Map<string, Buffer>> {
  const paths: string[] = []
  await walk(root, root, paths)
  const files = new Map<string, Buffer>()
  for (const full of paths) {
    try {
      const stat = await fs.stat(full)
      if (stat.size > MAX_FILE_BYTES) continue
      files.set(toPosix(relative(root, full)), await fs.readFile(full))
    } catch {
      // 读不到就跳过，一次同步失败不该让整个流程停下来
    }
  }
  return files
}

export interface DiffResult {
  changes: FileChange[]
  nextState: FileState
}

/** 和上次同步的状态比，算出要传什么、要删什么 */
export async function collectChanges(root: string, previous: FileState): Promise<DiffResult> {
  const files = await readWorkspaceFiles(root)
  const changes: FileChange[] = []
  const nextState: FileState = {}

  for (const [path, content] of files) {
    const sha = gitBlobSha(content)
    nextState[path] = sha
    if (previous[path] !== sha) {
      changes.push({ path, sha, content })
    }
  }

  for (const path of Object.keys(previous)) {
    if (!(path in nextState)) {
      changes.push({ path, sha: '', deleted: true })
    }
  }

  changes.sort((a, b) => a.path.localeCompare(b.path))
  return { changes, nextState }
}
