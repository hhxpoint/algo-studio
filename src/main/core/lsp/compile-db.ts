import { promises as fs } from 'node:fs'
import * as path from 'node:path'

export const MAX_COMPILE_DB_FILES = 3000

const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  'out',
  'release',
  'dist',
  '.vite',
  '.cache',
  '.tmp',
  '__pycache__',
  '.idea',
  '.vs',
  'build'
])

const CPP_EXTENSIONS = new Set(['.cpp', '.cc', '.cxx', '.c', '.h', '.hpp', '.hh'])

export interface CompileEntry {
  directory: string
  file: string
  command: string
}

export function quoteArg(file: string): string {
  return `"${file.replace(/"/g, '\\"')}"`
}

/** 迭代式扫描，避免深目录递归爆栈；上限之外的文件静默跳过 */
export async function scanCppFiles(root: string, limit = MAX_COMPILE_DB_FILES): Promise<string[]> {
  const out: string[] = []
  const stack = [root]
  while (stack.length > 0 && out.length < limit) {
    const dir = stack.pop() as string
    let entries: Array<{ name: string; isDirectory: () => boolean; isFile: () => boolean }>
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (out.length >= limit) break
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.')) continue
        if (IGNORED_DIRS.has(entry.name)) continue
        stack.push(full)
      } else if (entry.isFile()) {
        if (CPP_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) out.push(full)
      }
    }
  }
  return out
}

export function entriesFor(root: string, files: string[], compiler: string): CompileEntry[] {
  return files.map((file) => ({
    directory: root,
    file,
    command: `${quoteArg(compiler)} -std=c++17 -fsyntax-only ${quoteArg(file)}`
  }))
}

export function entryFor(root: string, file: string, compiler: string): CompileEntry {
  return entriesFor(root, [file], compiler)[0]
}

/** 读上一次落盘的编译数据库；损坏或不存在都返回 null，让调用方回退到全量扫描 */
export async function readCompileDb(dir: string): Promise<CompileEntry[] | null> {
  try {
    const raw = await fs.readFile(path.join(dir, 'compile_commands.json'), 'utf8')
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return null
    const entries = parsed.filter(
      (item): item is CompileEntry =>
        Boolean(item) &&
        typeof (item as CompileEntry).directory === 'string' &&
        typeof (item as CompileEntry).file === 'string' &&
        typeof (item as CompileEntry).command === 'string'
    )
    return entries.length > 0 ? entries : null
  } catch {
    return null
  }
}

/** 原子写：clangd 会监听这个文件，绝不能让它读到半个 JSON */
export async function writeCompileDb(dir: string, entries: CompileEntry[]): Promise<void> {
  await fs.mkdir(dir, { recursive: true })
  const target = path.join(dir, 'compile_commands.json')
  const temp = `${target}.${process.pid}.tmp`
  await fs.writeFile(temp, JSON.stringify(entries, null, 2), 'utf8')
  await fs.rename(temp, target)
}
