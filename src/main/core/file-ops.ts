import { promises as fs } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * 文件树上的操作：新建、改名、删除。不依赖 electron，单测直接跑（删除动作由调用方注入）。
 *
 * 三条原则：
 * - 名字先按 Windows 的规则验一遍：这个应用主要跑在 Windows 上，非法的名字要么建不出来，
 *   要么建出来之后别的程序打不开；
 * - 只在目标不存在时才创建或改名，由文件系统来保证（独占创建标志），不覆盖任何已有的东西；
 * - 删除一律进回收站，不做永久删除：手一滑删掉写了半天的题解，还能找回来。
 */

/** Windows 不让用在文件名里的字符（含路径分隔符和控制字符） */
const FORBIDDEN = /[<>:"/\\|?*\u0000-\u001f]/
/** Windows 的保留设备名：CON、PRN、AUX、NUL、COM1-9、LPT1-9，带不带扩展名都算 */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i
/** NTFS 的文件名上限（按 UTF-16 计） */
const MAX_NAME_LENGTH = 255

/** 文件或文件夹的名字是否可用。不可用就抛出一句给用户看的话 */
export function validateEntryName(name: unknown): string {
  if (typeof name !== 'string' || name.length === 0) throw new Error('请输入名称')
  if (name !== name.trim()) throw new Error('名称首尾不能是空白')
  if (name.length > MAX_NAME_LENGTH) throw new Error(`名称太长（最多 ${MAX_NAME_LENGTH} 个字符）`)
  if (name === '.' || name === '..') throw new Error('这个名字不能用')
  if (FORBIDDEN.test(name)) throw new Error('名称里有不能用的字符：\\ / : * ? " < > |')
  if (RESERVED.test(name)) throw new Error(`「${name}」是 Windows 保留的名字，换一个吧`)
  // Windows 会悄悄丢掉结尾的句点，建出来的文件名和输入的对不上
  if (name.endsWith('.')) throw new Error('名称不能以句点结尾')
  return name
}

export interface FileOpsDeps {
  /** 当前工作区根目录：根目录本身不能被改名或删除 */
  root: string
  /** 把一个路径移进回收站。注入进来是为了能单测 */
  trash: (target: string) => Promise<void>
  /** 读写某个路径之前必须过的那道关（工作区边界） */
  assertAllowed: (target: string) => Promise<string> | string
}

export type EntryKind = 'file' | 'dir'

/** 把文件系统的错误码翻译成用户看得懂的话；认不出的原样抛出 */
function friendly(error: unknown, fallback: string): Error {
  const code = (error as NodeJS.ErrnoException)?.code
  if (code === 'EEXIST') return new Error('已经有同名的文件或目录了')
  if (code === 'ENOENT') return new Error('目标不存在：可能刚被移动或删除，请刷新文件树')
  if (code === 'EPERM' || code === 'EACCES') return new Error('没有权限，或者它正在被别的程序使用')
  if (code === 'EBUSY') return new Error('它正在被别的程序使用，关掉之后再试')
  return error instanceof Error ? error : new Error(fallback)
}

/** 确认一个路径存在，并且不是指向工作区外面的符号链接 */
async function assertRealEntry(target: string, root: string): Promise<void> {
  const stat = await fs.lstat(target).catch((error: unknown) => {
    throw friendly(error, '无法访问这个路径')
  })
  if (stat.isSymbolicLink()) throw new Error('不处理符号链接：它指向的内容不在工作区里')
  if (target === root) throw new Error('工作区根目录本身不能改名或删除')
}

/** 新建一个空文件或空目录，返回它的绝对路径 */
export async function createEntry(
  deps: FileOpsDeps,
  target: string,
  kind: EntryKind
): Promise<string> {
  if (typeof target !== 'string' || !target) throw new Error('缺少路径')
  if (kind !== 'file' && kind !== 'dir') throw new Error('只能新建文件或目录')
  validateEntryName(target.split(/[\\/]/).pop() ?? '')
  const abs = await deps.assertAllowed(target)
  try {
    if (kind === 'dir') {
      await fs.mkdir(abs)
    } else {
      // wx：只在文件不存在时创建。不用「先查再写」，那两步之间别人可能已经建了同名文件
      await fs.writeFile(abs, '', { encoding: 'utf8', flag: 'wx' })
    }
  } catch (error) {
    throw friendly(error, '创建失败')
  }
  return abs
}

/** 改名（只能改最后一级的名字，不能借它把文件挪走），返回新旧路径 */
export async function renameEntry(
  deps: FileOpsDeps,
  target: string,
  name: unknown
): Promise<{ from: string; to: string }> {
  if (typeof target !== 'string' || !target) throw new Error('缺少路径')
  const newName = validateEntryName(name)
  const abs = await deps.assertAllowed(target)
  await assertRealEntry(abs, deps.root)
  const to = join(dirname(abs), newName)
  if (to === abs) return { from: abs, to }
  await deps.assertAllowed(to)
  // Windows 上改名不会顶掉已有的目录，但会顶掉已有的文件；POSIX 上两者都会顶掉。先确认目标不存在
  if (await fs.lstat(to).then(() => true, () => false)) throw new Error('已经有同名的文件或目录了')
  try {
    await fs.rename(abs, to)
  } catch (error) {
    throw friendly(error, '改名失败')
  }
  return { from: abs, to }
}

/** 移进回收站，返回被移走的路径 */
export async function trashEntry(deps: FileOpsDeps, target: string): Promise<string> {
  if (typeof target !== 'string' || !target) throw new Error('缺少路径')
  const abs = await deps.assertAllowed(target)
  await assertRealEntry(abs, deps.root)
  try {
    await deps.trash(abs)
  } catch (error) {
    throw friendly(error, '移进回收站失败')
  }
  return abs
}
