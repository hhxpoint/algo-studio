import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)

export type LangId = 'cpp' | 'python' | 'java' | 'rust'

export interface ToolchainInfo {
  id: LangId
  label: string
  available: boolean
  command: string
  version?: string
  hint?: string
}

interface Probe {
  id: LangId
  label: string
  command: string
  args: string[]
  versionArgs: string[]
  hint: string
}

const PROBES: Probe[] = [
  {
    id: 'cpp',
    label: 'C++',
    command: 'g++',
    args: ['--version'],
    versionArgs: ['--version'],
    hint: '未找到 g++。装 MSYS2 后把 C:\\msys64\\ucrt64\\bin 加进 PATH'
  },
  {
    id: 'python',
    label: 'Python',
    command: 'python',
    args: ['--version'],
    versionArgs: ['--version'],
    hint: '未找到 python。装 Python 3 时勾选 Add to PATH'
  },
  {
    id: 'java',
    label: 'Java',
    command: 'javac',
    args: ['-version'],
    versionArgs: ['-version'],
    hint: '未找到 javac。装 JDK 17+ 并配置 JAVA_HOME'
  },
  {
    id: 'rust',
    label: 'Rust',
    command: 'rustc',
    args: ['--version'],
    versionArgs: ['--version'],
    hint: '未找到 rustc。用 rustup 安装'
  }
]

let cache: ToolchainInfo[] | null = null

async function probe(meta: Probe): Promise<ToolchainInfo> {
  try {
    const { stdout, stderr } = await run(meta.command, meta.versionArgs, {
      timeout: 5000,
      windowsHide: true
    })
    const text = `${stdout}\n${stderr}`.trim()
    const version = text.split('\n')[0]?.trim().slice(0, 80)
    return { id: meta.id, label: meta.label, available: true, command: meta.command, version }
  } catch {
    return {
      id: meta.id,
      label: meta.label,
      available: false,
      command: meta.command,
      hint: meta.hint
    }
  }
}

/** 启动时探一次就够了，用户装完工具链重启应用即可 */
export async function detectToolchains(force = false): Promise<ToolchainInfo[]> {
  if (cache && !force) return cache
  cache = await Promise.all(PROBES.map(probe))
  return cache
}

export function getToolchain(list: ToolchainInfo[], id: LangId): ToolchainInfo | undefined {
  return list.find((t) => t.id === id)
}
