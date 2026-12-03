import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { bundledGpp, bundledPython } from './toolchains'

const run = promisify(execFile)

export type LangId = 'cpp' | 'python' | 'java' | 'rust'

export interface ToolchainInfo {
  id: LangId
  label: string
  available: boolean
  command: string
  version?: string
  hint?: string
  bundled?: boolean
}

interface Probe {
  id: LangId
  label: string
  candidates: () => string[]
  versionArgs: string[]
  hint: string
}

const PROBES: Probe[] = [
  {
    id: 'cpp',
    label: 'C++',
    candidates: () => [bundledGpp(), 'g++'].filter(Boolean) as string[],
    versionArgs: ['--version'],
    hint: '未找到 g++。安装包应自带；开发环境请运行 npm run fetch:toolchains'
  },
  {
    id: 'python',
    label: 'Python',
    candidates: () => [bundledPython(), 'python'].filter(Boolean) as string[],
    versionArgs: ['--version'],
    hint: '未找到 Python。安装包应自带；开发环境请运行 npm run fetch:toolchains'
  },
  {
    id: 'java',
    label: 'Java',
    candidates: () => ['javac'],
    versionArgs: ['-version'],
    hint: '未找到 javac。Java 暂需自行安装 JDK 17+ 并配置 JAVA_HOME'
  },
  {
    id: 'rust',
    label: 'Rust',
    candidates: () => ['rustc'],
    versionArgs: ['--version'],
    hint: '未找到 rustc。Rust 暂需自行安装 rustup'
  }
]

let cache: ToolchainInfo[] | null = null

async function probe(meta: Probe): Promise<ToolchainInfo> {
  for (const command of meta.candidates()) {
    try {
      const { stdout, stderr } = await run(command, meta.versionArgs, {
        timeout: 5000,
        windowsHide: true
      })
      const text = `${stdout}\n${stderr}`.trim()
      const version = text.split('\n')[0]?.trim().slice(0, 80)
      return {
        id: meta.id,
        label: meta.label,
        available: true,
        command,
        version,
        bundled:
          (meta.id === 'cpp' && command === bundledGpp()) ||
          (meta.id === 'python' && command === bundledPython())
      }
    } catch {
      // 试下一个候选
    }
  }
  return {
    id: meta.id,
    label: meta.label,
    available: false,
    command: meta.candidates()[0] ?? meta.id,
    hint: meta.hint
  }
}

/** 启动时探一次；内置工具链随安装包发布，用户不需要配 PATH */
export async function detectToolchains(force = false): Promise<ToolchainInfo[]> {
  if (cache && !force) return cache
  cache = await Promise.all(PROBES.map(probe))
  return cache
}

export function getToolchain(list: ToolchainInfo[], id: LangId): ToolchainInfo | undefined {
  return list.find((t) => t.id === id)
}
