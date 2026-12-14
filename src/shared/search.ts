/**
 * 全工作区搜索的数据形状。主进程算、渲染进程显示，两边共用这一份定义。
 */

export interface SearchQuery {
  /** 要找的文字，按字面匹配 */
  text: string
  /**
   * 区分大小写。默认 'smart'：查找词里有大写字母才区分（搜 Foo 不匹配 foo，搜 foo 两者都算）
   */
  caseSensitive?: boolean | 'smart'
  /** 只算整个单词：前后不能紧挨着字母、数字、下划线，也不能是汉字等非 ASCII 字符 */
  wholeWord?: boolean
}

export interface SearchHit {
  /** 行和列都从 1 数；列和编辑器一样按 UTF-16 计 */
  line: number
  column: number
  /** 匹配的长度（字符数） */
  length: number
  /** 匹配所在的那一行的片段，开头的缩进去掉了 */
  preview: string
  /** 匹配在 preview 里从第几个字符开始（从 0 数） */
  offset: number
}

export interface FileHits {
  /** 绝对路径 */
  path: string
  /** 相对工作区的路径，分隔符统一成 /，给界面显示用 */
  relative: string
  hits: SearchHit[]
  /** 这个文件里的匹配太多，只列了前面一部分 */
  truncated: boolean
}

export interface SearchOutcome {
  files: FileHits[]
  /** 列出来的匹配总数（已经受上限约束） */
  matchCount: number
  /** 一共读了多少个文本文件 */
  searched: number
  /** 提前停下，结果不全：超出了某项上限或时间预算 */
  truncated: boolean
  /** 没能搜的文件 */
  skipped: { notText: number; tooLarge: number; unreadable: number }
  elapsedMs: number
}
