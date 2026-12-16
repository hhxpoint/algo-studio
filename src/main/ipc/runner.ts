import { app, ipcMain } from 'electron'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { detectToolchains, type LangId } from '../core/toolchain'
import { runOnce, type RunResult } from '../core/runner'
import { isInsideWorkspace } from './workspace'
import { stopActiveDebug } from './debug'

const LANGS = new Set<LangId>(['cpp', 'python', 'java', 'rust'])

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

export function registerRunnerIpc(): void {
  ipcMain.handle('runner:toolchains', () => detectToolchains())

  ipcMain.handle('runner:run', async (_event, req: RunRequest): Promise<RunResult> => {
    if (!req || typeof req.file !== 'string') throw new Error('缺少要运行的文件')
    if (!isInsideWorkspace(req.file)) throw new Error('文件不在已打开的工作区内')
    if (!LANGS.has(req.lang as LangId)) throw new Error(`不支持的语言: ${req.lang}`)
    if (running) throw new Error('上一次运行还没结束')

    // 调试会话和普通运行共用构建目录，先停掉调试再跑
    await stopActiveDebug()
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
