import { app } from 'electron'
import { promises as fs } from 'node:fs'
import { stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { assertSessionSave, parseSession, type SessionData } from '../core/session-data'
import { handle } from './guard'

export type { SessionData } from '../core/session-data'

let cache: SessionData | null = null
// 标签变化与光标变化会各自触发保存；串行化写入，避免两次 rename 抢同一个 .tmp
let writeQueue: Promise<void> = Promise.resolve()

function sessionFile(): string {
  return join(app.getPath('userData'), 'session.json')
}

/** 读回上次的现场。文件不存在、被写坏、版本对不上，都当作没有会话 */
export async function readSession(): Promise<SessionData | null> {
  try {
    if (cache) return cache
    const parsed = parseSession(JSON.parse(await fs.readFile(sessionFile(), 'utf8')))
    if (!parsed) return null
    cache = parsed
    return parsed
  } catch {
    return null
  }
}

/**
 * 启动时要恢复的目录。上次的目录已经不在了（U 盘拔了、文件夹被删或改名）就不恢复：
 * 否则会「打开」一个不存在的目录，文件树空着，用户还以为文件都没了。
 */
export async function sessionRoot(): Promise<string | null> {
  const root = (await readSession())?.root
  if (!root) return null
  try {
    if ((await stat(root)).isDirectory()) return root
  } catch {
    // 目录不存在
  }
  console.warn(`[session] 上次的目录已经不在了，这次不恢复：${root}`)
  return null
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
  handle('session:save', (_event, data: unknown) => {
    // 形状不对就拒绝：一份坏数据存下来，下一次启动就会拿它去恢复
    const snapshot = assertSessionSave(data)
    const next = writeQueue.then(() => writeSession(snapshot))
    writeQueue = next.catch(() => {})
    return next
  })
}
