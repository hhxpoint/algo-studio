import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bundledGpp, bundledPython } from './toolchains'

/**
 * 真实子进程用例共用的脚手架。
 *
 * 「能不能跑」按运行器自己的解析顺序判断：先看安装包内置的工具链，再看 PATH。
 * 只看 PATH 会在「拉过 npm run fetch:toolchains、但没把 g++ 加进 PATH」的机器上
 * 把本来能跑的 C++ 用例整组跳过。
 */

function onPath(command: string, args: string[]): boolean {
  try {
    execFileSync(command, args, { stdio: 'ignore', windowsHide: true })
    return true
  } catch {
    return false
  }
}

/** CI 冷启动与 Defender 扫描会让解释器启动明显变慢；判题用例只验证结果，不测性能 */
export const NO_TLE = 10_000

export const pythonAvailable = Boolean(bundledPython()) || onPath('python', ['--version'])
export const cppAvailable = Boolean(bundledGpp()) || onPath('g++', ['--version'])

const dirs: string[] = []

/** 在 .tmp 下建一个一次性工作区并写入文件；用例结束后统一删除 */
export function workspace(files: Record<string, string>): string {
  const base = join(process.cwd(), '.tmp')
  mkdirSync(base, { recursive: true })
  const dir = mkdtempSync(join(base, 'algo-studio-test-'))
  dirs.push(dir)
  for (const [name, content] of Object.entries(files)) {
    const full = join(dir, name)
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, content, 'utf8')
  }
  return dir
}

export function cleanupWorkspaces(): void {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
}
