import { app } from 'electron'
import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'
import { handle } from './guard'

/** 跨启动保留的最小现场：目录、打开的标签、活动标签、光标 */
export interface SessionData {
  version: 1
  root: string | null
  tabs: string[]
  active: string | null
  cursor: { path: string; line: number; column: number } | null
}

let cache: SessionData | null = null
// 标签变化与光标变化会各自触发保存；串行化写入，避免两次 rename 抢同一个 .tmp
let writeQueue: Promise<void> = Promise.resolve()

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
  handle('session:load', () => readSession())
  handle('session:save', (_event, data: SessionData) => {
    if (!data || data.version !== 1) throw new Error('会话数据格式不对')
    const snapshot = data
    const next = writeQueue.then(() => writeSession(snapshot))
    writeQueue = next.catch(() => {})
    return next
  })
}
