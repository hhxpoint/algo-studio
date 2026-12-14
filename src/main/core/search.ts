import { promises as fs } from 'node:fs'
import type { Dirent } from 'node:fs'
import { join, relative } from 'node:path'
import type { FileHits, SearchHit, SearchOutcome, SearchQuery } from '../../shared/search'
import { decodeText } from './file-text'
import { IGNORED_DIRS, isHiddenEntry, MAX_SCAN_DEPTH } from './workspace-rules'

export type { FileHits, SearchHit, SearchOutcome, SearchQuery } from '../../shared/search'

/**
 * 全工作区文字搜索。不依赖 electron，单测直接跑。
 *
 * 只按字面找一段文字，不把用户的输入当正则：JavaScript 的正则遇到灾难性回溯
 * 会把线程卡死，而主进程同时管着窗口、文件和运行器。要做正则得放到单独的线程里。
 */

export interface SearchLimits {
  /** 总共最多列出多少处匹配 */
  maxMatches: number
  /** 最多列出多少个文件 */
  maxFiles: number
  /** 单个文件里最多列出多少处：一个常见词在一个大文件里可能出现几千次 */
  maxHitsPerFile: number
  /** 最多看多少个文件，防止把整个磁盘翻一遍 */
  maxScannedFiles: number
  /** 超过这个大小的文件不看 */
  maxFileBytes: number
  /** 整体时间预算（毫秒）。到点就停下并标记结果不全：宁可结果不全，也不能卡住 */
  timeBudgetMs: number
}

export const DEFAULT_SEARCH_LIMITS: SearchLimits = {
  maxMatches: 2000,
  maxFiles: 200,
  maxHitsPerFile: 200,
  maxScannedFiles: 20000,
  maxFileBytes: 8 * 1024 * 1024,
  timeBudgetMs: 3000
}

/** 搜索词的长度上限。再长的「文字」多半是误粘贴 */
export const MAX_QUERY_LENGTH = 200
/** 预览最长这么多字符；再长的行只取匹配附近的一段 */
const PREVIEW_WIDTH = 240
/** 截取长行时，让匹配前面留这么多字符 */
const PREVIEW_LEAD = 60
/** 同时读几个文件。顺序读在冷缓存上太慢，开太多又会让主进程抢不到喘息 */
const READ_CONCURRENCY = 16

/**
 * 一个编译好的查找条件。
 * haystack 把原文变成「可搜索的文本」：区分大小写时就是原文，不区分时是把大写折成小写的副本。
 * 两种情况下同一个下标都指向原文字里的同一个字符。
 */
interface Matcher {
  length: number
  wholeWord: boolean
  haystack: (text: string) => string
  find: (hay: string, from: number) => number
}

/** 把 ASCII 大写字母折成小写。没有大写字母时原样返回，不复制 */
function foldAscii(text: string): string {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 65 || code > 90) continue
    let out = text.slice(0, i) + String.fromCharCode(code + 32)
    for (i = i + 1; i < text.length; i++) {
      const next = text.charCodeAt(i)
      out += String.fromCharCode(next >= 65 && next <= 90 ? next + 32 : next)
    }
    return out
  }
  return text
}

function compileMatcher(query: SearchQuery): Matcher {
  const needle = query.text
  const wholeWord = query.wholeWord === true
  const caseSensitive =
    query.caseSensitive === true || (query.caseSensitive !== false && /[A-Z]/.test(needle))
  if (caseSensitive) {
    return {
      length: needle.length,
      wholeWord,
      haystack: (text) => text,
      find: (hay, from) => hay.indexOf(needle, from)
    }
  }
  const folded = foldAscii(needle)
  return {
    length: needle.length,
    wholeWord,
    haystack: foldAscii,
    find: (hay, from) => hay.indexOf(folded, from)
  }
}

/** 算「整个单词」时，这些字符算单词的一部分 */
function isWordCode(code: number): boolean {
  return (
    (code >= 48 && code <= 57) ||
    (code >= 65 && code <= 90) ||
    (code >= 97 && code <= 122) ||
    code === 95 ||
    code > 0x7f
  )
}

function isWholeWord(text: string, start: number, end: number): boolean {
  if (start > 0 && isWordCode(text.charCodeAt(start - 1))) return false
  return end >= text.length || !isWordCode(text.charCodeAt(end))
}

/** 每一行的起点（\n 之后那个字符的下标） */
function lineStartsOf(text: string): number[] {
  const starts = [0]
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) starts.push(i + 1)
  return starts
}

/** 下标 index 落在第几行（从 0 数）。starts 有序，二分查找 */
function lineIndexOf(starts: number[], index: number): number {
  let low = 0
  let high = starts.length - 1
  while (low < high) {
    const mid = (low + high + 1) >> 1
    if (starts[mid] <= index) low = mid
    else high = mid - 1
  }
  return low
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff
}

function describeHit(text: string, starts: number[], start: number, length: number): SearchHit {
  const line = lineIndexOf(starts, start)
  const lineStart = starts[line]
  let lineEnd = line + 1 < starts.length ? starts[line + 1] - 1 : text.length
  // 行尾的 \r 不属于这一行的内容
  if (lineEnd > lineStart && text.charCodeAt(lineEnd - 1) === 13) lineEnd -= 1

  // 去掉开头的缩进（空格和制表符）
  let contentStart = lineStart
  while (contentStart < lineEnd) {
    const code = text.charCodeAt(contentStart)
    if (code !== 32 && code !== 9) break
    contentStart += 1
  }

  const lineWidth = lineEnd - contentStart
  const rel = start - contentStart
  let from = 0
  if (lineWidth > PREVIEW_WIDTH) {
    from = Math.max(0, Math.min(rel - PREVIEW_LEAD, lineWidth - PREVIEW_WIDTH))
  }
  let to = Math.min(lineEnd, contentStart + from + PREVIEW_WIDTH)
  // 别把一个 emoji（占两个字符位）从中间切开：切出来的半截会显示成乱码
  if (from > 0 && isLowSurrogate(text.charCodeAt(contentStart + from))) from -= 1
  if (to > contentStart + from && isHighSurrogate(text.charCodeAt(to - 1))) to -= 1
  return {
    line: line + 1,
    column: start - lineStart + 1,
    length,
    preview: text.slice(contentStart + from, to),
    offset: rel - from
  }
}

function collectHits(
  text: string,
  matcher: Matcher,
  maxHits: number
): { hits: SearchHit[]; truncated: boolean } {
  const hits: SearchHit[] = []
  if (matcher.length === 0 || text.length < matcher.length) return { hits, truncated: false }
  const hay = matcher.haystack(text)
  // 多数文件一处都没有：行首表等到真找到东西再算
  let starts: number[] | null = null
  const last = text.length - matcher.length
  let from = 0
  while (from <= last) {
    const start = matcher.find(hay, from)
    if (start < 0 || start > last) break
    const end = start + matcher.length
    // 从匹配的末尾继续：同一个位置不重复计数（aaaa 里找 aa 是 2 处，不是 3 处）
    from = end
    if (matcher.wholeWord && !isWholeWord(text, start, end)) continue
    if (hits.length >= maxHits) return { hits, truncated: true }
    starts ??= lineStartsOf(text)
    hits.push(describeHit(text, starts, start, matcher.length))
  }
  return { hits, truncated: false }
}

type FileOutcome =
  | { kind: 'hits'; file: FileHits }
  | { kind: 'none' }
  | { kind: 'skipped'; reason: 'notText' | 'tooLarge' | 'unreadable' }

async function searchFile(
  file: string,
  root: string,
  matcher: Matcher,
  maxFileBytes: number,
  maxHits: number
): Promise<FileOutcome> {
  let data: Buffer
  try {
    const stat = await fs.stat(file)
    if (!stat.isFile()) return { kind: 'skipped', reason: 'unreadable' }
    if (stat.size > maxFileBytes) return { kind: 'skipped', reason: 'tooLarge' }
    data = await fs.readFile(file)
  } catch {
    // 被占用、没权限、扫完之后被删了
    return { kind: 'skipped', reason: 'unreadable' }
  }
  let text: string
  try {
    text = decodeText(data)
  } catch {
    // 二进制、UTF-16、GBK：和「打开文件」的判断保持一致，这里也不去碰它们
    return { kind: 'skipped', reason: 'notText' }
  }
  // 编辑器不把 BOM 显示成一个字符，列号里也不该有它
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1)

  const { hits, truncated } = collectHits(text, matcher, maxHits)
  if (hits.length === 0) return { kind: 'none' }
  return {
    kind: 'hits',
    file: { path: file, relative: relative(root, file).split('\\').join('/'), hits, truncated }
  }
}

async function listFiles(
  root: string,
  maxFiles: number
): Promise<{ files: string[]; truncated: boolean }> {
  const files: string[] = []
  const stack: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }]
  while (stack.length > 0) {
    const { dir, depth } = stack.pop() as { dir: string; depth: number }
    let entries: Dirent[]
    try {
      entries = await fs.readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    // 按名字排序：截断时留下的是哪一部分也就确定了
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    const folders: string[] = []
    for (const entry of entries) {
      if (isHiddenEntry(entry.name) || IGNORED_DIRS.has(entry.name)) continue
      // 符号链接和 junction 两个判断都是 false，自然被跳过：它们指向工作区之外
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (depth < MAX_SCAN_DEPTH) folders.push(full)
      } else if (entry.isFile()) {
        if (files.length >= maxFiles) return { files, truncated: true }
        files.push(full)
      }
    }
    // 栈是后进先出，倒着放才能按名字顺序访问
    for (let i = folders.length - 1; i >= 0; i--) stack.push({ dir: folders[i], depth: depth + 1 })
  }
  return { files, truncated: false }
}

/**
 * 在工作区里搜索。哪些目录不进、哪些文件算文本，和文件树、「打开文件」用的是同一套规则。
 * 任何一项上限到了都会停下，并把 truncated 置为 true：调用方必须据此告诉用户「结果不全」。
 */
export async function searchWorkspace(
  root: string,
  query: SearchQuery,
  overrides: Partial<SearchLimits> = {}
): Promise<SearchOutcome> {
  if (typeof query?.text !== 'string' || query.text.length === 0) throw new Error('搜索词不能为空')
  const limits = { ...DEFAULT_SEARCH_LIMITS, ...overrides }
  const started = Date.now()
  const matcher = compileMatcher(query)

  const listing = await listFiles(root, limits.maxScannedFiles)
  const skipped = { notText: 0, tooLarge: 0, unreadable: 0 }
  const found: FileHits[] = []
  let matchCount = 0
  let searched = 0
  let truncated = listing.truncated

  for (let i = 0; i < listing.files.length; i += READ_CONCURRENCY) {
    if (
      matchCount >= limits.maxMatches ||
      found.length >= limits.maxFiles ||
      Date.now() - started > limits.timeBudgetMs
    ) {
      truncated = true
      break
    }
    const perFile = Math.min(limits.maxHitsPerFile, limits.maxMatches - matchCount)
    const batch = listing.files.slice(i, i + READ_CONCURRENCY)
    const outcomes = await Promise.all(
      batch.map((file) => searchFile(file, root, matcher, limits.maxFileBytes, perFile))
    )
    for (const outcome of outcomes) {
      if (outcome.kind === 'skipped') {
        skipped[outcome.reason] += 1
        continue
      }
      searched += 1
      if (outcome.kind === 'none') continue
      // 同一批里可能有多个文件都有匹配，文件的个数上限在这一批之内才会超
      if (found.length >= limits.maxFiles) {
        truncated = true
        continue
      }
      // 同一批的文件各自都能凑满配额，总数上限只能在收结果时再卡一次
      const room = limits.maxMatches - matchCount
      if (room <= 0) {
        truncated = true
        continue
      }
      if (outcome.file.hits.length > room) {
        outcome.file.hits = outcome.file.hits.slice(0, room)
        outcome.file.truncated = true
        truncated = true
      }
      found.push(outcome.file)
      matchCount += outcome.file.hits.length
      if (outcome.file.truncated) truncated = true
    }
  }

  const byPath = (a: FileHits, b: FileHits): number =>
    a.relative.localeCompare(b.relative, undefined, { numeric: true, sensitivity: 'base' })
  return {
    files: found.sort(byPath),
    matchCount,
    searched,
    truncated,
    skipped,
    elapsedMs: Date.now() - started
  }
}

/** IPC 入参逐字段校验：它来自渲染进程，类型不对就明确拒绝，不做静默转换 */
export function parseSearchRequest(raw: unknown): SearchQuery {
  if (!raw || typeof raw !== 'object') throw new Error('搜索请求格式不对')
  const { text, caseSensitive, wholeWord } = raw as Record<string, unknown>
  if (typeof text !== 'string' || text.length === 0) throw new Error('请输入要搜索的文字')
  if (text.length > MAX_QUERY_LENGTH) throw new Error(`搜索词太长（最多 ${MAX_QUERY_LENGTH} 个字符）`)
  if (caseSensitive !== undefined && typeof caseSensitive !== 'boolean') {
    throw new Error('「区分大小写」的格式不对')
  }
  if (wholeWord !== undefined && typeof wholeWord !== 'boolean') {
    throw new Error('「全词匹配」的格式不对')
  }
  return { text, caseSensitive: caseSensitive ?? 'smart', wholeWord: wholeWord === true }
}
