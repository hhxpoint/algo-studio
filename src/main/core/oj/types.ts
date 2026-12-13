export type OjId = 'leetcode' | 'luogu'

export interface ProblemBrief {
  /** 平台内唯一编号，力扣是题号字符串，洛谷是 P1001 这种 */
  id: string
  title: string
  slug: string
  difficulty: string
  paidOnly?: boolean
  tags?: string[]
}

export interface Sample {
  input: string
  output: string
}

export interface ProblemDetail extends ProblemBrief {
  /** 题面 Markdown（已经做过 HTML->MD 转换） */
  content: string
  samples: Sample[]
  /** 平台给的代码骨架，有就用来生成初始文件 */
  codeTemplates: Record<string, string>
  url: string
}

export interface CreateProblemResult {
  dir: string
  /** 这次真正写下去的文件 */
  files: string[]
  /**
   * 已经存在、因此没有动的文件。
   * 「创建题解文件」对同一道题再点一次是常有的事，已经写好的题解不能被模板冲掉。
   */
  skipped: string[]
}
