import { app, BrowserWindow, ipcMain } from 'electron'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import {
  isDebugCommand,
  isDebugLang,
  type DebugCommand,
  type DebugStartRequest
} from '../../shared/debug'
import { DebugService } from '../core/debug/service'
import { isInsideWorkspace } from './workspace'

function buildDirFor(file: string): string {
  const hash = createHash('sha1').update(file).digest('hex').slice(0, 12)
  const base = process.env['ALGO_BUILD_DIR'] || join(app.getPath('userData'), 'build')
  return join(base, hash)
}

let service: DebugService | null = null

/** 运行/退出前把正在进行的调试会话停掉，避免两个进程同时占着构建目录 */
export async function stopActiveDebug(): Promise<void> {
  if (service) await service.stop().catch(() => {})
}

export async function disposeDebug(): Promise<void> {
  const active = service
  service = null
  if (active) await active.dispose().catch(() => {})
}

export function registerDebugIpc(): void {
  if (service) return
  const svc = new DebugService({
    buildDirFor,
    emit: (snapshot) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send('debug:state', snapshot)
      }
    }
  })
  service = svc

  ipcMain.handle('debug:state', () => svc.getSnapshot())

  ipcMain.handle('debug:start', async (_event, raw: unknown) => {
    if (!raw || typeof raw !== 'object') throw new Error('缺少调试参数')
    const req = raw as Partial<DebugStartRequest>
    if (typeof req.file !== 'string' || !req.file) throw new Error('缺少要调试的文件')
    if (!isInsideWorkspace(req.file)) throw new Error('文件不在已打开的工作区内')
    if (!isDebugLang(req.lang)) throw new Error('目前支持调试 C++ 和 Python 文件')
    const breakpoints = Array.isArray(req.breakpoints)
      ? req.breakpoints.filter(
          (line): line is number => typeof line === 'number' && Number.isFinite(line) && line > 0
        )
      : []
    return svc.start({
      file: req.file,
      lang: req.lang,
      stdin: typeof req.stdin === 'string' ? req.stdin : '',
      breakpoints
    })
  })

  ipcMain.handle('debug:command', async (_event, raw: unknown) => {
    if (!isDebugCommand(raw)) throw new Error('不支持的调试命令')
    await svc.command(raw as DebugCommand)
  })

  ipcMain.handle('debug:set-breakpoints', async (_event, raw: unknown) => {
    const lines = Array.isArray(raw)
      ? raw.filter((line): line is number => typeof line === 'number' && Number.isFinite(line) && line > 0)
      : []
    await svc.setBreakpoints(lines)
  })

  ipcMain.handle('debug:stop', async () => {
    await svc.stop()
  })
}
