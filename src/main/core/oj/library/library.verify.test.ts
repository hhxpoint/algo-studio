import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { runOnce } from '../../runner'
import { NO_TLE, cppAvailable, pythonAvailable } from '../../testing'
import { library } from './index'
import type { LibraryProblem } from './types'

/**
 * 用两份参考解法跑完全部测试数据，每一组都必须 AC。
 *
 * 这是对一道题最强的检查：标准答案模型（TypeScript）、参考解法（C++）、参考解法（Python）
 * 是三份独立的实现，它们在所有数据上结论一致，题面、数据、解法才算是互相对得上。
 *
 * 要启动真实的编译器与解释器，几十秒起步，所以不进 npm test。
 * npm run library:check 会带着 ALGO_VERIFY_LIBRARY=1 来跑；没有这个变量就整组跳过。
 * ALGO_LIBRARY_CHECK=1 表示「这是在正式校验题库」：工具链不可用时直接判失败，而不是跳过。
 */

const wanted = process.env['ALGO_VERIFY_LIBRARY'] === '1'
const strict = process.env['ALGO_LIBRARY_CHECK'] === '1'
const ready = cppAvailable && pythonAvailable

/** 同时最多跑几个进程。解释器启动是瓶颈，适度并发能省一半时间；再多会让计时失真 */
const CONCURRENCY = 4

/** 编译缓存放在固定的位置：题目没改的话，第二次校验不用重新编译 */
const buildRoot = join(process.cwd(), '.tmp', 'library-build')

async function pool<T>(items: readonly T[], worker: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const runners = Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]
      await worker(item)
    }
  })
  await Promise.all(runners)
}

const text = (lines: readonly string[]): string => `${lines.join('\n')}\n`

/**
 * 这里只验证「三份实现算出来一样」，不测性能，所以时限放得很宽：
 * 几个进程并发跑、杀毒软件扫描新生成的 exe，都会让计时失真。
 * 每道题最慢的一组数据会打印出来，时限要拿它在不并发时另测。
 */
const VERIFY_TIME_LIMIT_MS = NO_TLE

/**
 * 输出上限按期望输出的大小定。运行器默认只收 512KB，而大数据的答案有几十万行、好几 MB，
 * 照默认值会把正确的输出截断、判成 WA（Python 是最后一次性写出，被杀时一个字都没出来）。
 */
function outputLimitFor(expected: string): number {
  return Math.max(512 * 1024, 2 * Buffer.byteLength(expected, 'utf8') + 64 * 1024)
}

async function main(): Promise<void> {
  type Task = { problem: LibraryProblem; lang: 'cpp' | 'python'; index: number }
  const tasks: Task[] = []
  for (const problem of library) {
    const dir = join(buildRoot, problem.id)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'solution.cpp'), problem.solutions.cpp, 'utf8')
    writeFileSync(join(dir, 'solution.py'), problem.solutions.python, 'utf8')
    for (const lang of ['cpp', 'python'] as const) {
      for (let index = 0; index < problem.caseCount; index++) tasks.push({ problem, lang, index })
    }
  }

  const failures: string[] = []
  const slowest = new Map<string, number>()
  await pool(tasks, async ({ problem, lang, index }) => {
    const test = problem.testAt(index)
    const expected = text(test.output)
    const file = join(buildRoot, problem.id, lang === 'cpp' ? 'solution.cpp' : 'solution.py')
    const result = await runOnce({
      file,
      lang,
      stdin: text(test.input),
      expected,
      buildDir: join(buildRoot, problem.id, lang),
      timeLimitMs: VERIFY_TIME_LIMIT_MS,
      outputLimitBytes: outputLimitFor(expected)
    })
    const key = `${problem.id} ${lang}`
    slowest.set(key, Math.max(slowest.get(key) ?? 0, result.runMs))
    if (result.status !== 'AC') {
      failures.push(
        `${key} 第 ${index + 1} 组数据：${result.status}\n` +
          `  输入前 200 字符：${JSON.stringify(text(test.input).slice(0, 200))}\n` +
          (result.status === 'CE' ? `  编译输出：${result.compileOutput.slice(0, 600)}\n` : '') +
          (result.status === 'RE' ? `  标准错误：${result.stderr.slice(0, 300)}\n` : '') +
          `  期望前 200 字符：${JSON.stringify(text(test.output).slice(0, 200))}\n` +
          `  实际前 200 字符：${JSON.stringify(result.stdout.slice(0, 200))}`
      )
    }
  })

  const timing = [...slowest.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([key, ms]) => `${key}:${ms}ms`)
    .join(' ')
  console.log(`[library] 最慢的一组数据（${tasks.length} 组）：${timing}`)
  expect(failures, `\n${failures.join('\n')}`).toEqual([])
}

if (wanted && !ready) {
  if (strict) {
    it('校验内置题库需要可用的 C++ 编译器和 Python 解释器', () => {
      throw new Error(
        `没有找到可用的工具链（C++：${cppAvailable}，Python：${pythonAvailable}）。先运行 npm run fetch:toolchains`
      )
    })
  } else {
    it.skip('校验内置题库：没有可用的工具链，跳过', () => {})
  }
} else {
  const describeVerify = wanted ? describe : describe.skip
  describeVerify('参考解法跑完全部测试数据', () => {
    it(`C++ 与 Python 的参考解法在每道题的每组数据上都 AC`, main, 600_000)
  })
}
