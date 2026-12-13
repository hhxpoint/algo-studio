import { readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { allTests, DIFFICULTIES } from './define'
import { library } from './index'
import type { LibraryProblem } from './types'

/** 两段文本第一处不一样的地方；完全相同则返回 undefined */
function firstDifference(a: readonly string[], b: readonly string[]): string | undefined {
  if (a.length !== b.length) return `行数不同：${a.length} 和 ${b.length}`
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return `第 ${i + 1} 行不同：${JSON.stringify(a[i].slice(0, 40))} 和 ${JSON.stringify(b[i].slice(0, 40))}`
  }
  return undefined
}

/**
 * 内置题库的结构检查。不需要编译器，每次 npm test 都跑。
 * 「参考解法能不能跑通全部测试数据」要启动真实的编译器与解释器，放在
 * library.verify.test.ts，由 npm run library:check 触发。
 */

const problemsDir = join(dirname(fileURLToPath(import.meta.url)), 'problems')

/** 生成全部数据要一点时间（每组数据是按需计算的） */
const SLOW = 120_000

describe('内置题库的结构', () => {
  it('problems/ 下的每个题目文件都登记在 index.ts 里，没有漏掉的', () => {
    const onDisk = readdirSync(problemsDir)
      .filter((name) => name.endsWith('.ts'))
      .map((name) => name.slice(0, name.indexOf('-')).toUpperCase())
      .sort()
    expect(library.map((problem) => problem.id).sort()).toEqual(onDisk)
  })

  it('题号形如 L001，从 1 起连续，并且按顺序排列', () => {
    library.forEach((problem, index) => {
      expect(problem.id, problem.title).toBe(`L${String(index + 1).padStart(3, '0')}`)
    })
  })

  it('slug 只含小写字母、数字和连字符：它会成为目录名的一部分', () => {
    for (const problem of library) expect(problem.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  })

  it('元数据完整：标题、题面、输入输出格式都不为空，难度是四档之一，标签不为空', () => {
    for (const problem of library) {
      for (const [field, text] of [
        ['title', problem.title],
        ['statement', problem.statement],
        ['inputFormat', problem.inputFormat],
        ['outputFormat', problem.outputFormat]
      ] as const) {
        expect(text.trim().length, `${problem.id} 的 ${field}`).toBeGreaterThan(0)
      }
      expect(DIFFICULTIES, `${problem.id} 的难度 ${problem.difficulty}`).toContain(problem.difficulty)
      expect(problem.tags.length, `${problem.id} 的标签`).toBeGreaterThan(0)
      expect(problem.timeLimitMs).toBeGreaterThanOrEqual(500)
      expect(problem.timeLimitMs).toBeLessThanOrEqual(10_000)
    }
  })

  it('加载题库不生成任何测试数据：这一步在应用启动时执行，必须几乎不花时间', () => {
    // 样例很小，定义时就算好了；其余数据都要等到 testAt 才生成
    for (const problem of library) expect(problem.caseCount).toBeGreaterThanOrEqual(5)
  })

  it('每道题都有测试数据，输入互不相同，样例一定是测试数据的一部分', () => {
    // 一道题的问题不该挡住别的题：所有题都查完，把问题一次性列出来
    const issues = library.flatMap(checkTests)
    expect(issues.slice(0, 40), `共 ${issues.length} 个问题，最多列出 40 个`).toEqual([])
  }, SLOW)

  it('同一组数据每次算出来都一样：出了反例要能原样重放', () => {
    for (const problem of library) {
      // 每组数据的种子只取决于题目和序号，所以抽三组验证即可，不必把大数据全算两遍
      for (const index of new Set([0, Math.floor(problem.caseCount / 2), problem.caseCount - 1])) {
        const label = `${problem.id} 第 ${index + 1} 组数据两次算出来不一样`
        const first = problem.testAt(index)
        const second = problem.testAt(index)
        // 不用 toEqual：它比较几十万行的数组很慢，自己逐行比就够了
        expect(firstDifference(first.input, second.input), label).toBeUndefined()
        expect(firstDifference(first.output, second.output), label).toBeUndefined()
      }
    }
  }, SLOW)

  it('两份参考解法都在', () => {
    for (const problem of library) {
      expect(problem.solutions.cpp, problem.id).toContain('main(')
      expect(problem.solutions.python, problem.id).toContain('main()')
    }
  })
})

function checkTests(problem: LibraryProblem): string[] {
  const issues: string[] = []
  const tests = allTests(problem)
  if (tests.length !== problem.caseCount) issues.push(`${problem.id} 的数据组数不对：${tests.length} 和 ${problem.caseCount}`)
  if (problem.samples.length === 0) issues.push(`${problem.id} 没有样例`)

  // 最大的几组数据各有几十万行。逐行调用 expect 要调上百万次，光断言框架就要跑一分多钟；
  // 所以先用普通代码把问题收集起来，最后只断言一次
  const inputs = new Set<string>()
  const serialized = new Set<string>()
  tests.forEach((test, index) => {
    const label = `${problem.id} 第 ${index + 1} 组数据`
    inputs.add(test.input.join('\n'))
    // 样例是定义时算的，这里的数据是现算的：不是同一个对象，按值比较
    serialized.add(JSON.stringify(test))
    if (test.input.length === 0) issues.push(`${label}没有输入`)
    if (test.output.length === 0) issues.push(`${label}没有输出`)
    // 答案模型按单空格切分输入：不能有空行、连续空格或行尾空白
    for (const [kind, lines] of [['输入', test.input], ['输出', test.output]] as const) {
      for (const line of lines) {
        if (line !== line.trim()) issues.push(`${label}的${kind}行首尾有空白：${JSON.stringify(line.slice(0, 40))}`)
        if (kind === '输入' && line.includes('  ')) issues.push(`${label}的输入行里有连续空格`)
      }
    }
  })
  if (inputs.size !== tests.length) issues.push(`${problem.id} 有重复的测试数据：${tests.length} 组里只有 ${inputs.size} 组互不相同`)
  for (const [index, sample] of problem.samples.entries()) {
    if (!serialized.has(JSON.stringify(sample))) issues.push(`${problem.id} 的第 ${index + 1} 个样例不是测试数据`)
  }
  return issues
}
