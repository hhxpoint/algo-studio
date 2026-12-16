import { existsSync } from 'node:fs'
import { delimiter, dirname, join } from 'node:path'

/**
 * 安装包内置的工具链目录。
 * - 打包后：resources/toolchains
 * - 开发/测试：<project>/vendor/toolchains
 * - 可用 ALGO_TOOLCHAIN_DIR 覆盖（测试/CI）
 */
export function toolchainRoot(): string | null {
  const candidates: Array<string | null> = []
  const override = process.env['ALGO_TOOLCHAIN_DIR']
  if (override) candidates.push(override)
  const resourcesPath = (process as NodeJS.Process & { resourcesPath?: string }).resourcesPath
  if (resourcesPath) candidates.push(join(resourcesPath, 'toolchains'))
  candidates.push(join(process.cwd(), 'vendor', 'toolchains'))
  for (const root of candidates) {
    if (root && existsSync(root)) return root
  }
  return null
}

function existing(root: string | null, relative: string): string | null {
  if (!root) return null
  const target = join(root, relative)
  return existsSync(target) ? target : null
}

export function bundledGpp(): string | null {
  return existing(toolchainRoot(), join('mingw64', 'bin', 'g++.exe'))
}

export function bundledPython(): string | null {
  return existing(toolchainRoot(), join('python', 'python.exe'))
}

export function bundledClangd(): string | null {
  return existing(toolchainRoot(), join('clangd', 'bin', 'clangd.exe'))
}

/** pyright 的 LSP 入口是 JS，由 Electron 以 Node 模式启动 */
export function bundledPyrightServer(): string | null {
  return existing(toolchainRoot(), join('pyright', 'langserver.index.js'))
}

/** C++ 调试用的 gdb；内置优先，其次系统 PATH 里找 gdb.exe */
export function findGdb(): string | null {
  const bundled = existing(toolchainRoot(), join('gdb', 'bin', 'gdb.exe'))
  if (bundled) return bundled
  const pathValue = process.env['Path'] ?? process.env['PATH'] ?? ''
  const exe = process.platform === 'win32' ? 'gdb.exe' : 'gdb'
  for (const dir of pathValue.split(delimiter)) {
    if (!dir) continue
    const candidate = join(dir, exe)
    if (existsSync(candidate)) return candidate
  }
  return null
}

export function gdbBinDir(gdbPath: string): string {
  return dirname(gdbPath)
}

export function toolchainBinDirs(): string[] {
  const root = toolchainRoot()
  if (!root) return []
  const dirs = [join(root, 'mingw64', 'bin'), join(root, 'python')]
  return dirs.filter((dir) => existsSync(dir))
}

/** 给编译/语言服务子进程补上内置工具链的 PATH */
export function withToolchainPath(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const dirs = toolchainBinDirs()
  if (dirs.length === 0) return env
  const current = env['Path'] ?? env['PATH'] ?? ''
  const prefix = dirs.join(delimiter)
  const next = current ? `${prefix}${delimiter}${current}` : prefix
  return { ...env, Path: next, PATH: next }
}
