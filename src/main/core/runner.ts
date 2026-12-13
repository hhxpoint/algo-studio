import { spawn, execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { promises as fs } from 'node:fs'
import { basename, dirname, extname, join } from 'node:path'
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
  /** 编译耗时；命中缓存时为 0 */
  compileMs: number
  /** 只跑程序的耗时 */
  runMs: number
  /** 源码与编译参数都没变，直接复用了上一次的可执行文件 */
  cached: boolean
}

const DEFAULT_TIME_LIMIT = 2000
const MAX_TIME_LIMIT = 60_000
const DEFAULT_OUTPUT_LIMIT = 512 * 1024
const MAX_OUTPUT_LIMIT = 8 * 1024 * 1024
const CPP_FLAGS = ['-O2', '-std=c++17', '-Wall', '-static-libgcc', '-static-libstdc++']

export interface Limits {
  timeLimitMs: number
  outputLimitBytes: number
}

/**
 * 这两个值来自渲染进程，按「没给 / 给了 / 大得离谱」三种情况处理：
 * - 非数字、0、负数都当作没给。它们以前会原样传给 setTimeout，等于 0ms，
 *   程序还没起跑就判 TLE；
 * - 正常的正数四舍五入后原样使用；
 * - 特别大的数等于不设限，所以要有上限。
 */
export function resolveLimits(timeLimitMs?: unknown, outputLimitBytes?: unknown): Limits {
  return {
    timeLimitMs: normalizeLimit(timeLimitMs, MAX_TIME_LIMIT, DEFAULT_TIME_LIMIT),
    outputLimitBytes: normalizeLimit(outputLimitBytes, MAX_OUTPUT_LIMIT, DEFAULT_OUTPUT_LIMIT)
  }
}

function normalizeLimit(value: unknown, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return fallback
  return Math.min(max, Math.round(value))
}

/**
 * taskkill 按 Windows 的代码页输出（中文系统是 GBK）。直接当 UTF-8 解码会变成乱码，
 * 写进日志后谁也看不懂，所以先严格按 UTF-8 试，不行再按 GBK 试。
 */
function decodeConsoleOutput(data: Buffer): string {
  for (const encoding of ['utf-8', 'gbk']) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(data)
    } catch {
      // 不是这种编码，试下一种
    }
  }
  return data.toString('utf8')
}

/** Windows 上只杀父进程会留下一堆孤儿；必须按进程树杀 */
export function killTree(pid: number): void {
  if (process.platform === 'win32') {
    execFile(
      'taskkill',
      ['/pid', String(pid), '/T', '/F'],
      { windowsHide: true, encoding: 'buffer' },
      (err, stdout, stderr) => {
        // 128 = 进程已经自己退出了，不算错；真正的失败要留痕，
        // 否则界面上只会看到「一直在运行」，日志里什么都查不到
        if (err && err.code !== 128) {
          const detail = decodeConsoleOutput(
            Buffer.isBuffer(stderr) && stderr.length ? stderr : (stdout as Buffer)
          ).trim()
          console.warn(`[runner] 按进程树结束 ${pid} 失败（code=${err.code}）: ${detail || err.message}`)
        }
      }
    )
  } else {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      // 进程已经没了
    }
  }
}

/** 强杀之后等这么久还没结束，就不依赖 taskkill，直接用进程句柄终止 */
const FORCE_KILL_DELAY = 2000
/** 再等这么久仍未结束，就关掉管道并把已有结果交还给界面，不能让「运行中…」永远挂着 */
const GIVE_UP_DELAY = 6000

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
    // 输出先按字节攒着，结束时再整体解码。逐 chunk 调 toString('utf8') 会把
    // 恰好跨在两个 chunk 上的多字节字符（中文、emoji）切成 U+FFFD。
    const outChunks: Buffer[] = []
    const errChunks: Buffer[] = []
    let receivedBytes = 0
    let spawnError = ''
    let truncated = false
    let timedOut = false
    let stopped = false
    let settled = false

    const child = spawn(file, args, {
      cwd: opts.cwd,
      windowsHide: true,
      detached: process.platform !== 'win32',
      env: opts.env
    })

    const decode = (chunks: Buffer[], tail: string): string =>
      Buffer.concat(chunks).toString('utf8') + tail

    const finish = (code: number | null, signal: NodeJS.Signals | null): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({
        code,
        signal,
        stdout: decode(outChunks, ''),
        stderr: decode(errChunks, spawnError),
        timedOut,
        truncated,
        timeMs: Date.now() - started
      })
    }

    /**
     * 超时和输出越限都走这里，而且全程只执行一次。
     *
     * 输出越限之后数据还会继续到：如果每个 chunk 都去拉一个 taskkill，而一次 taskkill 要
     * 将近一秒，几百毫秒里就能堆出几百个 taskkill，互相拖死，程序反而迟迟杀不掉
     * （实测 12 秒内拉起 582 个）。之后的 chunk 直接丢弃就好，不必重复动手。
     */
    const stop = (): void => {
      if (stopped) return
      stopped = true
      if (child.pid) killTree(child.pid)
      // taskkill 依赖 WMI，可能被策略拦截，也可能迟迟不返回。逐级兜底。
      const forceKill = setTimeout(() => {
        if (settled) return
        child.kill('SIGKILL')
      }, FORCE_KILL_DELAY)
      forceKill.unref?.()
      const giveUp = setTimeout(() => {
        if (settled) return
        // 到这一步还活着已经是个例：关掉我们这一端的管道（它下一次写就会失败），
        // 带着已知的超时 / 截断标记把结果交还，不让界面永远停在「运行中…」
        child.stdout?.destroy()
        child.stderr?.destroy()
        child.stdin?.destroy()
        finish(child.exitCode, child.signalCode)
      }, GIVE_UP_DELAY)
      giveUp.unref?.()
    }

    const absorb = (chunk: Buffer, sink: 'out' | 'err'): void => {
      receivedBytes += chunk.length
      if (receivedBytes > opts.outputLimitBytes) {
        // 超限后不再追加，也不再等它自己结束：输出炸弹必须当场杀掉
        truncated = true
        stop()
        return
      }
      if (sink === 'out') outChunks.push(chunk)
      else errChunks.push(chunk)
    }

    child.stdout?.on('data', (c: Buffer) => absorb(c, 'out'))
    child.stderr?.on('data', (c: Buffer) => absorb(c, 'err'))

    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, opts.timeLimitMs)

    child.on('error', (err) => {
      spawnError += `\n${String(err)}`
      finish(null, null)
    })
    child.on('close', (code, signal) => finish(code, signal))

    if (child.stdin) {
      // 样例输入直接喂进去；用户程序如果不等输入也不会卡住。
      // 没写完的那部分会在子进程退出后以 EPIPE / EOF 收场（Windows 上是 write EOF）——
      // 这是「程序没读完输入」的正常结局，不是主进程的错误。不接住的话它会变成
      // 主进程的未捕获异常，整个应用弹出脚本错误对话框。
      child.stdin.on('error', () => {})
      child.stdin.end(opts.stdin ?? '')
    }
  })
}

interface Prepared {
  executable: string
  args: string[]
  compileOutput: string
  compileFailed: boolean
  compileMs: number
  cached: boolean
}

/**
 * 编译缓存的键：源码内容 + 编译器 + 参数，任何一项变了都必须重新编译。
 * 编译器不只看路径：升级安装包会原地替换内置的 GCC，路径不变但已经是另一个编译器，
 * 所以把 g++ 本体的大小和修改时间也算进去。
 */
export function compileCacheKey(
  source: Buffer,
  gpp: string,
  flags: readonly string[],
  compiler: { size: number; mtimeMs: number } | null
): string {
  const stamp = compiler ? `${compiler.size}:${Math.trunc(compiler.mtimeMs)}` : 'unknown'
  return createHash('sha1')
    .update(source)
    .update('\0')
    .update(gpp)
    .update('\0')
    .update(flags.join(' '))
    .update('\0')
    .update(stamp)
    .digest('hex')
    .slice(0, 16)
}

async function readCompilerStamp(gpp: string): Promise<{ size: number; mtimeMs: number } | null> {
  try {
    const stat = await fs.stat(gpp)
    return { size: stat.size, mtimeMs: stat.mtimeMs }
  } catch {
    // 编译器不存在：让后面的编译去报错，这里不拦
    return null
  }
}

async function readTextSafe(file: string): Promise<string> {
  try {
    return await fs.readFile(file, 'utf8')
  } catch {
    return ''
  }
}

/** 编译产物已经存在且不是空文件。它只会由一次完整的编译改名而来，存在就是完整可用的 */
async function isBuilt(exe: string): Promise<boolean> {
  try {
    return (await fs.stat(exe)).size > 0
  } catch {
    return false
  }
}

/** 临时文件生成后这么久之内，可能是别的进程正在进行的编译，清理时先放过它 */
const FRESH_TEMP_MS = 60_000

/** 只保留当前指纹的产物；旧版本的 `<stem>.exe` 也顺手清掉 */
async function pruneStaleArtifacts(buildDir: string, stem: string, keepHash: string): Promise<void> {
  try {
    const keep = new Set([`${stem}.${keepHash}.exe`, `${stem}.${keepHash}.log`])
    const entries = await fs.readdir(buildDir)
    await Promise.all(
      entries
        .filter(
          (name) =>
            name.startsWith(`${stem}.`) &&
            !keep.has(name) &&
            /\.(exe|log|tmp)$/i.test(name)
        )
        .map(async (name) => {
          try {
            const full = join(buildDir, name)
            if (/\.tmp$/i.test(name) && Date.now() - (await fs.stat(full)).mtimeMs < FRESH_TEMP_MS) return
            await fs.rm(full, { force: true })
          } catch {
            // 被占用或已经不在了：留着下次再清
          }
        })
    )
  } catch {
    // 清理失败不影响运行
  }
}

interface CompileOptions {
  cwd: string
  outputLimitBytes: number
  env: NodeJS.ProcessEnv
  /** 源文件名（不含扩展名）和这次编译的指纹：清理旧产物时要知道该保留哪些 */
  stem: string
  hash: string
}

/**
 * 编译一份 C++ 源码。exe 是编译缓存的键：源码、编译器、参数任一不同，exe 就不同。
 * 调用方负责保证同一进程里同一个 exe 同时只有一个编译在进行（见 compiling）。
 */
async function compileCpp(
  gpp: string,
  source: string,
  exe: string,
  logPath: string,
  opts: CompileOptions
): Promise<Prepared> {
  // 先写到临时文件再改名成正式产物：中途失败不会留下一个「看起来存在」的半成品 exe。
  // 临时文件名带上进程号：两个进程同时编译同一份源码时，不会往同一个文件里写
  const tempExe = `${exe}.${process.pid}.tmp`
  await fs.rm(tempExe, { force: true }).catch(() => {})
  const compile = await execWithLimits(gpp, [...CPP_FLAGS, '-o', tempExe, source], {
    cwd: opts.cwd,
    timeLimitMs: 30000,
    outputLimitBytes: opts.outputLimitBytes,
    env: opts.env
  })
  const compileOutput = `${compile.stdout}${compile.stderr}`.trim()
  if (compile.code !== 0) {
    await fs.rm(tempExe, { force: true }).catch(() => {})
    return {
      executable: exe,
      args: [],
      compileOutput: compileOutput || '编译失败（编译器没有输出信息）',
      compileFailed: true,
      compileMs: compile.timeMs,
      cached: false
    }
  }
  await fs.rm(exe, { force: true }).catch(() => {})
  try {
    await fs.rename(tempExe, exe)
  } catch (error) {
    // 目标位置上已经有编好的程序——另一个进程抢先编完了，甚至正在运行它。Windows 上运行中的
    // 程序不能被覆盖，也不需要覆盖：同一份源码编出来的是同一个程序，直接用现成的
    if (!(await isBuilt(exe))) throw error
    await fs.rm(tempExe, { force: true }).catch(() => {})
  }
  await fs.writeFile(logPath, compileOutput, 'utf8').catch(() => {})
  await pruneStaleArtifacts(dirname(exe), opts.stem, opts.hash)
  return {
    executable: exe,
    args: [],
    compileOutput,
    compileFailed: false,
    compileMs: compile.timeMs,
    cached: false
  }
}

/**
 * 正在进行的 C++ 编译，按目标文件区分。
 *
 * 同一份源码的几个请求同时到达时，都还没有到编译产物，都会走编译这一步。各编各的会出事：
 * 它们的临时文件和目标文件是同一个名字，先编完的那个把程序跑起来之后，后面的改名就会
 * 撞上「运行中的 exe 不能被覆盖」（Windows 上是 EBUSY），整个请求直接失败。所以只让第一个
 * 真的编译，其余的等它编完直接用结果。
 */
const compiling = new Map<string, Promise<Prepared>>()

async function prepare(params: RunParams, buildDir: string, env: NodeJS.ProcessEnv): Promise<Prepared> {
  const source = params.file
  const stem = basename(source, extname(source))
  const { outputLimitBytes } = resolveLimits(params.timeLimitMs, params.outputLimitBytes)
  const cwd = buildDir

  if (params.lang === 'cpp') {
    const gpp = bundledGpp() ?? 'g++'
    let hash = 'fallback'
    try {
      const [content, compiler] = await Promise.all([fs.readFile(source), readCompilerStamp(gpp)])
      hash = compileCacheKey(content, gpp, CPP_FLAGS, compiler)
    } catch {
      // 源码读不到就让编译器去报错，别在这里吞掉原因
    }
    const exe = join(buildDir, `${stem}.${hash}.exe`)
    const logPath = join(buildDir, `${stem}.${hash}.log`)

    if (await isBuilt(exe)) {
      return {
        executable: exe,
        args: [],
        compileOutput: await readTextSafe(logPath),
        compileFailed: false,
        compileMs: 0,
        cached: true
      }
    }

    // 另一个请求正在编同一份源码：等它，别再编一遍
    const inflight = compiling.get(exe)
    if (inflight) {
      const prepared = await inflight
      // 编译的活不是这次干的：不占编译时间；编失败了就照实报告失败
      return { ...prepared, compileMs: 0, cached: !prepared.compileFailed }
    }

    const task = compileCpp(gpp, source, exe, logPath, { cwd, outputLimitBytes, env, stem, hash }).finally(() => {
      if (compiling.get(exe) === task) compiling.delete(exe)
    })
    compiling.set(exe, task)
    return task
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
      compileFailed: compile.code !== 0,
      compileMs: compile.timeMs,
      cached: false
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
      compileFailed: compile.code !== 0,
      compileMs: compile.timeMs,
      cached: false
    }
  }

  // python：优先用安装包内置的 embeddable Python
  return {
    executable: bundledPython() ?? 'python',
    args: ['-X', 'utf8', source],
    compileOutput: '',
    compileFailed: false,
    compileMs: 0,
    cached: false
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

  const limits = resolveLimits(params.timeLimitMs, params.outputLimitBytes)
  const prepared = await prepare(params, params.buildDir, env)
  if (prepared.compileFailed) {
    return {
      status: 'CE',
      stdout: '',
      stderr: '',
      compileOutput: prepared.compileOutput || '编译失败（编译器没有输出信息）',
      exitCode: null,
      timeMs: 0,
      truncated: false,
      compileMs: prepared.compileMs,
      runMs: 0,
      cached: prepared.cached
    }
  }

  const exec = await execWithLimits(prepared.executable, prepared.args, {
    cwd: join(params.buildDir),
    stdin: params.stdin,
    timeLimitMs: limits.timeLimitMs,
    outputLimitBytes: limits.outputLimitBytes,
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
    truncated: exec.truncated,
    compileMs: prepared.compileMs,
    runMs: exec.timeMs,
    cached: prepared.cached
  }
}
