/**
 * 内置题库：题面、测试数据、参考解法都是自己写的，随安装包分发，不依赖网络。
 *
 * 一道题的内容分三层，互相独立、互为佐证：
 * - 题目描述与数据范围（题面）；
 * - 测试数据：由确定性的生成器按需产生输入，期望输出由「标准答案模型」算出。模型用
 *   TypeScript 写，是独立于参考解法的另一份实现；
 * - 参考解法：C++ 与 Python 各一份。
 *
 * 校验工具会让两份参考解法跑完全部测试数据。三份实现在所有数据上结论一致，
 * 这道题才算合格。新增题目只要写一个文件、在 index.ts 里登记一行。
 *
 * 测试数据不在加载时生成：几十道题全算出来要好几秒、占上百 MB 内存。每组数据在
 * 真正用到时才算（testAt），内存里同一时刻只留一组。
 */

/** 难度沿用应用里已有的五档写法 */
export type Difficulty = '入门' | '普及-' | '普及+/提高' | '提高+/省选-'

export interface TestCase {
  /** 每个元素是一行，行尾不带换行 */
  input: string[]
  /** 每个元素是一行 */
  output: string[]
}

export interface LibraryProblem {
  /** 稳定标识，形如 L001。题解目录名是 `${id}-${slug}`，定下来就不要再改 */
  id: string
  /** 英文短名，用在目录名和搜索里 */
  slug: string
  title: string
  difficulty: Difficulty
  tags: string[]
  /** 单组测试数据的时限 */
  timeLimitMs: number
  /** 题目描述（Markdown） */
  statement: string
  /** 输入格式 */
  inputFormat: string
  /** 输出格式 */
  outputFormat: string
  /** 提示。界面上默认折叠，不直接剧透 */
  hint?: string
  /** 展示在题面里的样例。一定是测试数据的一部分 */
  samples: TestCase[]
  /** 一共有多少组测试数据 */
  caseCount: number
  /**
   * 取第 index 组测试数据（从 0 数）。按需计算，用完即可丢弃：
   * 题库启动时不生成任何数据，内存里同一时刻只需要留着一组。
   * 同一组每次算出来都一样。
   */
  testAt: (index: number) => TestCase
  /** 参考解法。校验工具用它们跑通全部测试数据；界面上默认不展示 */
  solutions: { cpp: string; python: string }
}
