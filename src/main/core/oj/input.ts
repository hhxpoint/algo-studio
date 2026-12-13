/**
 * 题库请求的入参。
 *
 * 它们来自渲染进程（按不可信对待），又会被拼进发往外站的请求里，
 * 所以不能是什么都行：长度要有上限，字符要有白名单。
 */

const MAX_LENGTH = 100

/** 搜索词：裁掉首尾空白、限制长度。不是文字就当作空 */
export function searchKeyword(value: unknown): string {
  return typeof value === 'string' ? value.trim().slice(0, MAX_LENGTH) : ''
}

/**
 * 题目标识：力扣的 slug（two-sum）、洛谷的题号（P1001）。
 * 只放行这两种形态会用到的字符，它没有机会带上路径、空白或查询串。
 */
export function problemId(value: unknown): string {
  if (typeof value !== 'string') throw new Error('题目标识必须是文字')
  const id = value.trim()
  if (!id || id.length > MAX_LENGTH) throw new Error('题目标识的长度不对')
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error('题目标识里有不能用的字符')
  return id
}
