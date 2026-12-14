import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const roots: string[] = []

/**
 * 建一个临时工作区。键是相对路径；以 / 结尾表示目录。
 * 统一放在系统临时目录下，测试结束由 cleanupWorkspaces 收掉。
 */
export function workspace(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'algo-ws-'))
  roots.push(root)
  for (const [rel, content] of Object.entries(files)) {
    const full = join(root, rel)
    if (rel.endsWith('/')) {
      mkdirSync(full, { recursive: true })
      continue
    }
    mkdirSync(dirname(full), { recursive: true })
    writeFileSync(full, content, 'utf8')
  }
  return root
}

export function cleanupWorkspaces(): void {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
}
