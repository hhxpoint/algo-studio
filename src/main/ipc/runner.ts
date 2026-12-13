import { app, ipcMain } from 'electron'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { detectToolchains, type LangId } from '../core/toolchain'
import { runOnce, type RunResult } from '../core/runner'
import { isInsideWorkspace } from './workspace'

const LANGS = new Set<LangId>(['cpp', 'python', 'java', 'rust'])
/** 样例输入的上限：判题用例不该有 8MB 以上的输入，超了多半是贴错了 */
const MAX_STDIN_BYTES = 8 * 1024 * 1024

/** 同一时刻只允许一个运行：判题本来就是串行的，并发只会让计时失真 */
let running = false

function buildDirFor(file: string): string {
  const hash = createHash('sha1').update(file).digest('hex').slice(0, 12)
  // 受限/便携环境可用 ALGO_BUILD_DIR 指到工作区可写目录；正常安装仍用 userData。
  const base = process.env['ALGO_BUILD_DIR'] || join(app.getPath('userData'), 'build')
  return join(base, hash)
}

export interface RunRequest {
  file: string
  lang: string
  stdin: string
  expected?: string | null
  timeLimitMs?: number
}

/** 渲染进程传来的请求逐字段校验；类型不对就明确拒绝，不做静默转换 */
function validateRunRequest(req: RunRequest): RunRequest {
  if (!req || typeof req !== 'object') throw new Error('缺少要运行的文件')
  if (typeof req.file !== 'string' || !req.file) throw new Error('缺少要运行的文件')
  if (req.stdin !== undefined && typeof req.stdin !== 'string') throw new Error('样例输入格式不对')
  if (req.expected !== undefined && req.expected !== null && typeof req.expected !== 'string') {
    throw new Error('期望输出格式不对')
  }
  if (req.timeLimitMs !== undefined && req.timeLimitMs !== null && typeof req.timeLimitMs !== 'number') {
    throw new Error('时限格式不对')
  }
  const stdin = req.stdin ?? ''
  if (Buffer.byteLength(stdin, 'utf8') > MAX_STDIN_BYTES) {
    throw new Error(`样例输入超过 ${MAX_STDIN_BYTES / 1024 / 1024}MB`)
  }
  return {
    file: req.file,
    lang: req.lang,
    stdin,
    expected: req.expected ?? null,
    timeLimitMs: req.timeLimitMs ?? undefined
  }
}

export function registerRunnerIpc(): void {
  ipcMain.handle('runner:toolchains', () => detectToolchains())

  ipcMain.handle('runner:run', async (_event, raw: RunRequest): Promise<RunResult> => {
    const req = validateRunRequest(raw)
    if (!isInsideWorkspace(req.file)) throw new Error('文件不在已打开的工作区内')
    if (!LANGS.has(req.lang as LangId)) throw new Error(`不支持的语言: ${req.lang}`)
    if (running) throw new Error('上一次运行还没结束')

    running = true
    try {
      return await runOnce({
        file: req.file,
        lang: req.lang as LangId,
        stdin: req.stdin ?? '',
        expected: req.expected ?? null,
        buildDir: buildDirFor(req.file),
        timeLimitMs: req.timeLimitMs
      })
    } finally {
      running = false
    }
  })
}
