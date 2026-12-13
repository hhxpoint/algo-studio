/**
 * 会话文件（session.json）的校验。
 *
 * 它跨启动保留现场：目录、打开的标签、活动标签、光标。
 * 读的时候文件可能被手改或写坏；写的时候数据来自渲染进程（按不可信对待）。
 * 两头都只认下面这个形状，别的宁可不要——恢复失败不该影响启动，坏数据更不该被存下来。
 */

export interface SessionData {
  version: 1
  root: string | null
  tabs: string[]
  active: string | null
  cursor: { path: string; line: number; column: number } | null
}

/** 标签开到几百个已经不正常；上限只是不让一份坏数据把文件撑大 */
const MAX_TABS = 500
const MAX_PATH = 4096

const pathLike = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_PATH

const positiveInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1

/**
 * 读回一份会话数据。整体不是对象、或者版本对不上：返回 null（当作没有会话）。
 * 单个字段坏了：丢掉那个字段，其余照常恢复——光标记录坏了不该让标签也恢复不出来。
 */
export function parseSession(raw: unknown): SessionData | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const record = raw as Record<string, unknown>
  if (record.version !== 1) return null

  const tabs = Array.isArray(record.tabs) ? record.tabs.filter(pathLike).slice(0, MAX_TABS) : []
  return {
    version: 1,
    root: pathLike(record.root) ? record.root : null,
    tabs,
    // 活动标签必须是还开着的那个，否则宁可落到第一个
    active: pathLike(record.active) && tabs.includes(record.active) ? record.active : null,
    cursor:
      record.cursor && typeof record.cursor === 'object' && !Array.isArray(record.cursor)
        ? readCursor(record.cursor as Record<string, unknown>)
        : null
  }
}

function readCursor(cursor: Record<string, unknown>): SessionData['cursor'] {
  const { path, line, column } = cursor
  if (!pathLike(path) || !positiveInt(line) || !positiveInt(column)) return null
  return { path, line, column }
}

/**
 * 渲染进程要保存的会话。形状不对就抛错、不写盘：
 * 一份坏数据一旦存下来，下一次启动就会拿它去恢复。
 */
export function assertSessionSave(data: unknown): SessionData {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('会话数据格式不对')
  const record = data as Record<string, unknown>
  if (record.version !== 1) throw new Error('会话数据格式不对')
  if (record.root !== null && !pathLike(record.root)) throw new Error('会话里的目录路径不对')
  if (!Array.isArray(record.tabs) || record.tabs.length > MAX_TABS || !record.tabs.every(pathLike)) {
    throw new Error('会话里的标签列表不对')
  }
  const session = parseSession(data)
  if (!session) throw new Error('会话数据格式不对')
  // parseSession 会悄悄丢掉坏掉的光标；保存的时候不替调用方遮丑
  if (record.cursor !== null && !session.cursor) throw new Error('会话里的光标位置不对')
  return session
}
