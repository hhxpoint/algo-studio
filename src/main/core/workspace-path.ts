import { promises as fs } from 'node:fs'
import * as path from 'node:path'

/**
 * 工作区边界：主进程所有「按路径读写文件」的入口都要先过这一关（交付纪律 D5）。
 * 不依赖 electron，单测直接跑。
 */

export class PathOutsideWorkspaceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PathOutsideWorkspaceError'
  }
}

/** 词法判断：target 是否落在 root 之内（只看路径字符串，不看磁盘） */
function inside(root: string, target: string): boolean {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/**
 * 真实路径：已经存在的那一段穿透符号链接与 junction，还不存在的那一段按原样接回去。
 * 只比较解析后的字符串是不够的——工作区里一个指向 C:\Windows 的 junction，
 * 词法上在工作区内，实际读写的是工作区之外。
 */
export async function realPathOf(target: string): Promise<string> {
  let current = path.resolve(target)
  const missing: string[] = []
  for (;;) {
    try {
      return path.join(await fs.realpath(current), ...missing)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      const parent = path.dirname(current)
      if (parent === current) return path.join(current, ...missing)
      missing.unshift(path.basename(current))
      current = parent
    }
  }
}

export interface WorkspaceBoundary {
  /** 授权一个目录作为工作区根 */
  authorize(dir: string): void
  root(): string | null
  /**
   * 判断 target 能否访问，通过则返回它的绝对路径。
   * 先做词法判断，再解析链接后判断一次。
   */
  assertAllowed(target: string): Promise<string>
  /**
   * 只做词法判断的同步版本，给「只需要一个快速否决」的只读过滤用。
   * 读写入口请用 assertAllowed。
   */
  isAllowedLexical(target: string): boolean
}

export function createWorkspaceBoundary(): WorkspaceBoundary {
  let root: string | null = null
  return {
    authorize(dir) {
      root = path.resolve(dir)
    },
    root() {
      return root
    },
    async assertAllowed(target) {
      if (!root) throw new Error('尚未打开工作区')
      if (typeof target !== 'string' || !target) throw new Error('缺少文件路径')
      const abs = path.resolve(target)
      if (!inside(root, abs)) throw new PathOutsideWorkspaceError(`路径越界: ${target}`)
      const [realRoot, real] = await Promise.all([realPathOf(root), realPathOf(abs)])
      if (!inside(realRoot, real)) {
        throw new PathOutsideWorkspaceError(`路径越界（符号链接指向工作区之外）: ${target}`)
      }
      return abs
    },
    isAllowedLexical(target) {
      return root !== null && typeof target === 'string' && inside(root, path.resolve(target))
    }
  }
}
