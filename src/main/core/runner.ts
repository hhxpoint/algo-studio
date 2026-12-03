import { spawn, execFile } from 'node:child_process'
import { promises as fs } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { judgeRun, type RunStatus } from '../../shared/judge'
import type { LangId } from './toolchain'
import { bundledGpp, bundledPython, withToolchainPath } from './toolchains'

export interface RunParams {
  file: string
  lang: LangId
  stdin: string
  expected?: string | null
  buildDir: string
  timeLimitMs?: number
  outputLimitBytes?: number
}

export interface RunResult {
  status: RunStatus
  stdout: string
  stderr: string
  compileOutput: string
  exitCode: number | null
  timeMs: number
  truncated: boolean
}

const DEFAULT_TIME_LIMIT = 2000
const DEFAULT_OUTPUT_LIMIT = 512 * 1024

/** Windows 上只杀父进程会留下一堆孤儿；必须按进程树杀 */
export function killTree(pid: number): void {
  if (process.platform === 'win32') {
    execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => {})
  } else {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      // 进程已经没了
    }
  }
}

interface ExecResult {
  code: number | null
  signal: NodeJS.Signals | null
  stdout: string
  stderr: string
  timedOut: boolean
  truncated: boolean
  timeMs: number
}

interface ExecOptions {
  cwd: string
  stdin?: string
  timeLimitMs: number
  outputLimitBytes: number
  env?: NodeJS.ProcessEnv
}

function execWithLimits(file: string, args: string[], opts: ExecOptions): Promise<ExecResult> {
  return new Promise((resolve) => {
    const started = Date.now()
    let stdout = ''
    let stderr = ''
    let truncated = false
    let timedOut = false
    let settled = false

    const child = spawn(file, args, {
      cwd: opts.cwd,
      windowsHide: true,
      detached: process.platform !== 'win32',
      env: opts.env
    })

    const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({
        code,
        signal,
        stdout,
        stderr,
        timedOut,
        truncated,
        timeMs: Date.now() - started
      })
    }

    const absorb = (chunk: Buffer, sink: 'out' | 'err'): void => {
      if (stdout.length + stderr.length >= opts.outputLimitBytes) {
        truncated = true
        if (!timedOut && child.pid) killTree(child.pid)
        return
      }
      const text = chunk.toString('utf8')
      if (sink === 'out') stdout += text
      else stderr += text
    }

    child.stdout?.on('data', (c: Buffer) => absorb(c, 'out'))
    child.stderr?.on('data', (c: Buffer) => absorb(c, 'err'))

    const timer = setTimeout(() => {
      timedOut = true
      if (child.pid) killTree(child.pid)
    }, opts.timeLimitMs)

    child.on('error', (err) => {
      stderr += `\n${String(err)}`
      finish(null, null)
    })
    child.on('close', (code, signal) => finish(code, signal))

    if (child.stdin) {
      // 样例输入直接喂进去；用户程序如果不等输入也不会卡住
      child.stdin.end(opts.stdin ?? '')
    }
  })
}

interface Prepared {
  executable: string
  args: string[]
  compileOutput: string
  compileFailed: boolean
}

async function prepare(params: RunParams, buildDir: string, env: NodeJS.ProcessEnv): Promise<Prepared> {
  const source = params.file
  const stem = basename(source, extname(source))
  const timeLimitMs = params.timeLimitMs ?? DEFAULT_TIME_LIMIT
  const outputLimitBytes = params.outputLimitBytes ?? DEFAULT_OUTPUT_LIMIT
  const cwd = buildDir

  if (params.lang === 'cpp') {
    const exe = join(buildDir, `${stem}.exe`)
    const gpp = bundledGpp() ?? 'g++'
    const compile = await execWithLimits(
      gpp,
      [
        '-O2',
        '-std=c++17',
        '-Wall',
        '-static-libgcc',
        '-static-libstdc++',
        '-o',
        exe,
        source
      ],
      { cwd, timeLimitMs: 30000, outputLimitBytes, env }
    )
    const failed = compile.code !== 0
    return {
      executable: exe,
      args: [],
      compileOutput: `${compile.stdout}${compile.stderr}`.trim(),
      compileFailed: failed
    }
  }

  if (params.lang === 'rust') {
    const exe = join(buildDir, `${stem}.exe`)
    const compile = await execWithLimits('rustc', ['-O', '-o', exe, source], {
      cwd,
      timeLimitMs: 60000,
      outputLimitBytes,
      env
    })
    return {
      executable: exe,
      args: [],
      compileOutput: `${compile.stdout}${compile.stderr}`.trim(),
      compileFailed: compile.code !== 0
    }
  }

  if (params.lang === 'java') {
    const compile = await execWithLimits('javac', ['-encoding', 'UTF-8', '-d', buildDir, source], {
      cwd,
      timeLimitMs: 60000,
      outputLimitBytes,
      env
    })
    return {
      executable: 'java',
      args: ['-Dfile.encoding=UTF-8', '-cp', buildDir, stem],
      compileOutput: `${compile.stdout}${compile.stderr}`.trim(),
      compileFailed: compile.code !== 0
    }
  }

  // python：优先用安装包内置的 embeddable Python
  return {
    executable: bundledPython() ?? 'python',
    args: ['-X', 'utf8', source],
    compileOutput: '',
    compileFailed: false
  }
}

export async function runOnce(params: RunParams): Promise<RunResult> {
  await fs.mkdir(params.buildDir, { recursive: true })
  const tempDir = join(params.buildDir, 'tmp')
  await fs.mkdir(tempDir, { recursive: true })
  const env = withToolchainPath({
    ...process.env,
    TMP: tempDir,
    TEMP: tempDir,
    TMPDIR: tempDir
  })

  const prepared = await prepare(params, params.buildDir, env)
  if (prepared.compileFailed) {
    return {
      status: 'CE',
      stdout: '',
      stderr: '',
      compileOutput: prepared.compileOutput || '编译失败（编译器没有输出信息）',
      exitCode: null,
      timeMs: 0,
      truncated: false
    }
  }

  const exec = await execWithLimits(prepared.executable, prepared.args, {
    cwd: join(params.buildDir),
    stdin: params.stdin,
    timeLimitMs: params.timeLimitMs ?? DEFAULT_TIME_LIMIT,
    outputLimitBytes: params.outputLimitBytes ?? DEFAULT_OUTPUT_LIMIT,
    env
  })

  const status = judgeRun({
    compileFailed: false,
    timedOut: exec.timedOut,
    exitCode: exec.code,
    stdout: exec.stdout,
    expected: params.expected ?? null
  })

  return {
    status,
    stdout: exec.stdout,
    stderr: exec.stderr,
    compileOutput: prepared.compileOutput,
    exitCode: exec.code,
    timeMs: exec.timeMs,
    truncated: exec.truncated
  }
}
