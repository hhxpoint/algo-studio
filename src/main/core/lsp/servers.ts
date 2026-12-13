import { execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import * as path from 'node:path'
import { promisify } from 'node:util'
import type { LspLanguage, LspSettings } from '../../../shared/lsp'
import { bundledClangd, bundledGpp, bundledPyrightServer, withToolchainPath } from '../toolchains'
import { testEnv } from '../test-hooks'

const execFileAsync = promisify(execFile)

export type ServerSource = 'settings' | 'env' | 'bundled' | 'path' | 'common'

export interface DetectedServer {
  language: LspLanguage
  command: string
  args: string[]
  source: ServerSource
  version: string | null
  /** 假服务器等特殊场景需要的额外环境变量 */
  env?: NodeJS.ProcessEnv
}

export interface DetectOptions {
  settings: LspSettings
  env: NodeJS.ProcessEnv
}

async function existsFile(target: string): Promise<boolean> {
  try {
    const stat = await fs.stat(target)
    return stat.isFile()
  } catch {
    return false
  }
}

async function listDirSafe(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    return entries.filter((e) => e.isDirectory()).map((e) => e.name)
  } catch {
    return []
  }
}

async function fromPath(command: string): Promise<string | null> {
  try {
    const resolver = process.platform === 'win32' ? 'where.exe' : 'which'
    const { stdout } = await execFileAsync(resolver, [command], {
      timeout: 3000,
      windowsHide: true
    })
    const first = stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find(Boolean)
    return first ?? null
  } catch {
    return null
  }
}

async function versionOf(command: string, args: string[]): Promise<string | null> {
  // .cmd / .bat 交给 shell 才能跑；这里只用于展示版本，失败不影响启动
  if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(command)) return null
  try {
    const { stdout, stderr } = await execFileAsync(command, args, {
      timeout: 5000,
      windowsHide: true
    })
    const text = `${stdout}\n${stderr}`.trim()
    return text.split(/\r?\n/)[0]?.trim().slice(0, 160) || null
  } catch {
    return null
  }
}

function unique(paths: Array<string | null | undefined>): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of paths) {
    if (!item) continue
    const key = process.platform === 'win32' ? item.toLowerCase() : item
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }
  return out
}

function programFilesRoots(env: NodeJS.ProcessEnv): string[] {
  return unique([
    env['ProgramFiles'],
    env['ProgramW6432'],
    env['ProgramFiles(x86)'],
    'C:\\Program Files',
    'C:\\Program Files (x86)'
  ])
}

async function clangdCandidates(env: NodeJS.ProcessEnv): Promise<string[]> {
  const candidates: Array<string | null> = []

  const localAppData = env['LOCALAPPDATA']
  const userProfile = env['USERPROFILE']
  const appData = env['APPDATA']

  candidates.push(
    localAppData ? path.join(localAppData, 'Programs', 'LLVM', 'bin', 'clangd.exe') : null,
    'C:\\msys64\\ucrt64\\bin\\clangd.exe',
    'C:\\msys64\\mingw64\\bin\\clangd.exe'
  )

  for (const root of programFilesRoots(env)) {
    candidates.push(path.join(root, 'LLVM', 'bin', 'clangd.exe'))

    const vsRoot = path.join(root, 'Microsoft Visual Studio', '2022')
    for (const edition of await listDirSafe(vsRoot)) {
      candidates.push(
        path.join(vsRoot, edition, 'VC', 'Tools', 'Llvm', 'x64', 'bin', 'clangd.exe'),
        path.join(vsRoot, edition, 'VC', 'Tools', 'Llvm', 'bin', 'clangd.exe')
      )
    }

    const jbRoot = path.join(root, 'JetBrains')
    for (const app of await listDirSafe(jbRoot)) {
      candidates.push(path.join(jbRoot, app, 'bin', 'clang', 'win', 'x64', 'clangd.exe'))
    }
  }

  if (localAppData) {
    const toolbox = path.join(localAppData, 'JetBrains', 'Toolbox', 'apps')
    for (const app of await listDirSafe(toolbox)) {
      if (!/clion/i.test(app)) continue
      const appRoot = path.join(toolbox, app)
      for (const channel of await listDirSafe(appRoot)) {
        const channelRoot = path.join(appRoot, channel)
        for (const build of await listDirSafe(channelRoot)) {
          candidates.push(path.join(channelRoot, build, 'bin', 'clang', 'win', 'x64', 'clangd.exe'))
        }
      }
    }
  }

  if (userProfile) {
    const vscodeExt = path.join(userProfile, '.vscode', 'extensions')
    for (const dir of await listDirSafe(vscodeExt)) {
      if (!/clangd/i.test(dir)) continue
      const extRoot = path.join(vscodeExt, dir)
      for (const sub of await listDirSafe(extRoot)) {
        if (!/^clangd_/i.test(sub)) continue
        candidates.push(path.join(extRoot, sub, 'bin', 'clangd.exe'))
      }
    }
  }

  if (appData) {
    candidates.push(path.join(appData, 'npm', 'clangd.exe'))
  }

  return unique(candidates)
}

async function pyrightCandidates(env: NodeJS.ProcessEnv): Promise<string[]> {
  const candidates: Array<string | null> = []
  const localAppData = env['LOCALAPPDATA']
  const userProfile = env['USERPROFILE']
  const appData = env['APPDATA']

  if (appData) {
    candidates.push(
      path.join(appData, 'npm', 'pyright-langserver.cmd'),
      path.join(appData, 'npm', 'pyright-langserver')
    )
  }
  if (localAppData) {
    const pythonRoot = path.join(localAppData, 'Programs', 'Python')
    for (const dir of await listDirSafe(pythonRoot)) {
      if (!/^Python3/i.test(dir)) continue
      candidates.push(
        path.join(pythonRoot, dir, 'Scripts', 'pyright-langserver.exe'),
        path.join(pythonRoot, dir, 'Scripts', 'pyright-langserver.cmd')
      )
    }
  }
  if (userProfile) {
    candidates.push(
      path.join(userProfile, '.local', 'bin', 'pyright-langserver.exe'),
      path.join(userProfile, '.local', 'bin', 'pyright-langserver')
    )
  }
  candidates.push(
    'C:\\msys64\\ucrt64\\bin\\pyright-langserver.exe',
    'C:\\msys64\\ucrt64\\bin\\pyright-langserver'
  )
  return unique(candidates)
}

/**
 * 找一个可用的语言服务。
 * 优先级：显式设置 > 环境变量 > PATH > 常见安装位置。
 * 设置里写了但文件不存在时继续往下找，并把原因留给 status 的 hint 展示。
 */
export async function detectServer(
  language: LspLanguage,
  opts: DetectOptions
): Promise<{ server: DetectedServer | null; hint: string | null }> {
  const { settings, env } = opts

  // 冒烟 / 集成测试：用 Electron 自身当 Node 跑假 LSP 服务器。
  // 这个开关只在非正式安装包里读得到——否则一个环境变量就能让安装包去执行指定路径上的脚本
  const fakeServer = testEnv('ALGO_LSP_FAKE_SERVER')
  if (fakeServer) {
    return {
      server: {
        language,
        command: process.execPath,
        args: [fakeServer],
        source: 'env',
        version: 'fake',
        env: { ELECTRON_RUN_AS_NODE: '1' }
      },
      hint: null
    }
  }

  const explicit = language === 'cpp' ? settings.clangdPath.trim() : settings.pyrightPath.trim()
  const envPath = language === 'cpp' ? env['ALGO_CLANGD_PATH']?.trim() : env['ALGO_PYRIGHT_PATH']?.trim()
  const pathCommand = language === 'cpp' ? 'clangd' : 'pyright-langserver'
  const candidates = language === 'cpp' ? await clangdCandidates(env) : await pyrightCandidates(env)

  const choices: Array<{
    command: string | null
    source: ServerSource
    args?: string[]
    env?: NodeJS.ProcessEnv
    version?: string
  }> = [
    { command: explicit || null, source: 'settings' },
    { command: envPath || null, source: 'env' }
  ]

  if (language === 'cpp') {
    const builtin = bundledClangd()
    if (builtin) choices.push({ command: builtin, source: 'bundled' })
  } else {
    const builtin = bundledPyrightServer()
    if (builtin) {
      choices.push({
        command: process.execPath,
        source: 'bundled',
        args: [builtin, '--stdio'],
        env: { ELECTRON_RUN_AS_NODE: '1', ...withToolchainPath(env) },
        version: 'bundled pyright'
      })
    }
  }

  choices.push({ command: await fromPath(pathCommand), source: 'path' })
  for (const candidate of candidates) {
    choices.push({ command: candidate, source: 'common' })
  }

  for (const choice of choices) {
    if (!choice.command) continue
    if (!(await existsFile(choice.command))) continue

    const args = choice.args ?? (language === 'python' ? ['--stdio'] : [])
    const version = choice.version ?? (await versionOf(choice.command, ['--version']))
    return {
      server: {
        language,
        command: choice.command,
        args,
        source: choice.source,
        version,
        env: choice.env
      },
      hint: null
    }
  }

  const missingHint =
    language === 'cpp'
      ? '未找到 clangd。装 LLVM 后把 bin 加进 PATH，或在「语言服务」里指定 clangd.exe 的路径。'
      : '未找到 pyright-langserver。运行 npm i -g pyright，或在「语言服务」里指定 pyright-langserver 的路径。'
  return { server: null, hint: missingHint }
}

/** clangd 需要 g++ 的 include 路径；没有 g++ 也能跑，只是标准库补全会残 */
export async function resolveGxx(env: NodeJS.ProcessEnv): Promise<string | null> {
  const explicit = env['ALGO_GXX_PATH']?.trim()
  if (explicit && (await existsFile(explicit))) return explicit

  const builtin = bundledGpp()
  if (builtin) return builtin

  const fromEnvPath = await fromPath('g++')
  if (fromEnvPath) return fromEnvPath

  const candidates = [
    'C:\\msys64\\ucrt64\\bin\\g++.exe',
    'C:\\msys64\\mingw64\\bin\\g++.exe',
    'C:\\Program Files\\mingw64\\bin\\g++.exe'
  ]
  for (const candidate of candidates) {
    if (await existsFile(candidate)) return candidate
  }
  return null
}

/** clangd 的启动参数。compile-commands-dir 由 manager 生成后传入。 */
export function clangdArgs(server: DetectedServer, gxx: string | null, dbDir: string | null): string[] {
  if (server.version === 'fake') return server.args

  const args = [
    '--clang-tidy=false',
    '--log=error',
    '--header-insertion=never'
  ]
  if (gxx) args.push(`--query-driver=${gxx}`)
  if (dbDir) args.push(`--compile-commands-dir=${dbDir}`)
  return args
}

export function sourceLabel(source: ServerSource | null): string {
  switch (source) {
    case 'settings':
      return '设置'
    case 'env':
      return '环境变量'
    case 'bundled':
      return '内置'
    case 'path':
      return 'PATH'
    case 'common':
      return '自动发现'
    default:
      return '未发现'
  }
}
