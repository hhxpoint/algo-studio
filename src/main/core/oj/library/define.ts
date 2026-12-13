import { Reader } from './reader'
import { Rng, seedOf } from './rng'
import type { Difficulty, LibraryProblem, TestCase } from './types'

/** 一组测试数据的生成器：给定随机数发生器，返回输入的各行 */
export type CaseFactory = (rng: Rng) => string[]

/** 手工写定的几组输入（边界、样例）。把它们包成生成器，和随机的那些放在同一个列表里 */
export function fixed(...inputs: string[][]): CaseFactory[] {
  return inputs.map((input) => () => input)
}

/**
 * 题目定义。一个题目文件调用一次。
 *
 * 测试数据不在这里生成。题库在应用启动时就会加载，几十道题的数据全算出来要好几秒、
 * 占上百 MB 内存，而用户一次只会用到一道题。所以每组数据都延后到真正用到时才算
 * （testAt），用完就可以丢掉。题面里展示的样例很小，在定义时就算好。
 */
export interface ProblemSpec {
  id: string
  slug: string
  title: string
  difficulty: Difficulty
  tags: string[]
  timeLimitMs: number
  statement: string
  inputFormat: string
  outputFormat: string
  hint?: string
  /**
   * 标准答案模型：输入的各行 -> 输出的各行。
   * 它是独立于两份参考解法的第三份实现；数据小的时候应当用朴素做法，别和参考解法共用思路。
   */
  solve: (reader: Reader, lines: readonly string[]) => string[]
  /** 每组测试数据的生成器。前几组通常是手工写定的边界，后面是随机的 */
  cases: CaseFactory[]
  /** 题面里展示哪几组数据（在 cases 里的序号） */
  samples: number[]
  solutions: { cpp: string; python: string }
}

export const DIFFICULTIES: readonly Difficulty[] = ['入门', '普及-', '普及+/提高', '提高+/省选-']

export function defineProblem(spec: ProblemSpec): LibraryProblem {
  const { id, slug, title, difficulty, tags, timeLimitMs, statement, inputFormat, outputFormat, hint } = spec

  /** 第 index 组数据（从 0 数）。同一组每次算出来都一样：种子只取决于题目和序号 */
  const testAt = (index: number): TestCase => {
    const make = spec.cases[index]
    if (!make) throw new Error(`${id}：没有第 ${index + 1} 组测试数据`)
    const input = make(new Rng(seedOf(`${id}#${index}`)))
    if (input.length === 0) throw new Error(`${id}：第 ${index + 1} 组数据没有输入`)
    const reader = new Reader(input)
    const output = spec.solve(reader, input)
    // 模型没读完，多半是生成器多造了数据，或者题面写的输入格式和实际对不上
    if (reader.leftover > 0) {
      throw new Error(`${id}：第 ${index + 1} 组数据模型没有读完（还剩 ${reader.leftover} 个 token）`)
    }
    return { input, output }
  }

  for (const index of spec.samples) {
    if (!Number.isInteger(index) || index < 0 || index >= spec.cases.length) {
      throw new Error(`${id}：样例指向了不存在的测试点 ${index}`)
    }
  }

  return {
    id,
    slug,
    title,
    difficulty,
    tags: [...tags],
    timeLimitMs,
    statement,
    inputFormat,
    outputFormat,
    ...(hint ? { hint } : {}),
    samples: spec.samples.map((index) => testAt(index)),
    caseCount: spec.cases.length,
    testAt,
    solutions: spec.solutions
  }
}

/** 一道题的全部测试数据。只有校验工具和测试用得到；评测时请一组一组地取 */
export function allTests(problem: LibraryProblem): TestCase[] {
  return Array.from({ length: problem.caseCount }, (_, index) => problem.testAt(index))
}
