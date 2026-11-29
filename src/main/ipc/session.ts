import { app, ipcMain } from 'electron'
import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'

/** 跨启动保留的最小现场：目录、打开的标签、活动标签、光标 */
export interface SessionData {
  version: 1
  root: string | null
  tabs: string[]
  active: string | null
  cursor: { path: string; line: number; column: number } | null
}

let cache: SessionData | null = null

function sessionFile(): string {
  return join(app.getPath('userData'), 'session.json')
}

export async function readSession(): Promise<SessionData | null> {
  if (cache) return cache
  try {
    const raw = await fs.readFile(sessionFile(), 'utf8')
    const parsed = JSON.parse(raw) as SessionData
    if (parsed?.version !== 1) return null
    cache = parsed
    return parsed
  } catch {
    return null
  }
}

async function writeSession(data: SessionData): Promise<void> {
  const target = sessionFile()
  await fs.mkdir(dirname(target), { recursive: true })
  // 原子写：先写临时文件再 rename，半截文件不会污染下一次启动
  const tmp = `${target}.tmp`
  await fs.writeFile(tmp, JSON.stringify(data, null, 2), 'utf8')
  await fs.rename(tmp, target)
  cache = data
}

export function registerSessionIpc(): void {
  ipcMain.handle('session:load', () => readSession())
  ipcMain.handle('session:save', async (_event, data: SessionData) => {
    if (!data || data.version !== 1) throw new Error('会话数据格式不对')
    await writeSession(data)
  })
}
