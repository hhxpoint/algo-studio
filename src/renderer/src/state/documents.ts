/**
 * 文档正文不进 React 状态。
 *
 * 每敲一个字符都 `set()` 一次 zustand，会让 App / 文件树 / 标签栏 / 运行面板
 * 整棵树重渲染——这是「不够丝滑」最大的来源。正文放在这张普通 Map 和 Monaco
 * 模型里，store 只保留 path / name / dirty；只有「脏 → 干净」翻转时才通知 React。
 */

export interface DocumentEntry {
  text: string
  /** 最后一次真正写进磁盘的内容，用来算脏标记（撤销回去就不脏了） */
  saved: string
}

const documents = new Map<string, DocumentEntry>()

export function openDocument(path: string, text: string): void {
  // 已经打开的文档不覆盖：可能正带着未保存的修改
  if (!documents.has(path)) documents.set(path, { text, saved: text })
}

export function documentText(path: string): string | undefined {
  return documents.get(path)?.text
}

export function isDocumentDirty(path: string): boolean {
  const entry = documents.get(path)
  return entry ? entry.text !== entry.saved : false
}

/**
 * 写入编辑器内容。返回「脏标记是否翻转」：
 * null = 文档没登记，false = 脏状态没变，true = 需要让 React 重渲染一次。
 */
export function setDocumentText(path: string, text: string): boolean | null {
  const entry = documents.get(path)
  if (!entry) return null
  if (entry.text === text) return false
  const wasDirty = entry.text !== entry.saved
  entry.text = text
  const dirty = text !== entry.saved
  return dirty !== wasDirty
}

/**
 * 保存完成后更新基线。传 written 时以「真正写进磁盘的内容」为准，
 * 避免写盘期间继续打字导致的基线错位。返回保存后是否仍然脏。
 */
export function markDocumentSaved(path: string, written?: string): boolean {
  const entry = documents.get(path)
  if (!entry) return false
  entry.saved = written ?? entry.text
  return entry.text !== entry.saved
}

export function closeDocument(path: string): void {
  documents.delete(path)
}

/** 文件或目录改名后把正文和保存基线一起搬到新路径：未保存的修改不会丢 */
export function moveDocumentUnder(from: string, to: string): void {
  for (const [path, entry] of Array.from(documents)) {
    if (path === from) {
      documents.delete(path)
      documents.set(to, entry)
    } else if (path.startsWith(`${from}/`) || path.startsWith(`${from}\\`)) {
      const next = to + path.slice(from.length)
      documents.delete(path)
      documents.set(next, entry)
    }
  }
}

export function clearDocuments(): void {
  documents.clear()
}

/** 仅测试用：按路径取快照，生产代码请用上面的语义函数 */
export function inspectDocument(path: string): Readonly<DocumentEntry> | undefined {
  return documents.get(path)
}
