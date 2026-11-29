/**
 * 判题逻辑。刻意不依赖 electron / fs，纯函数，单测直接跑。
 */

export type RunStatus = 'AC' | 'WA' | 'TLE' | 'RE' | 'CE' | 'OK'

export interface JudgeInput {
  compileFailed: boolean
  timedOut: boolean
  exitCode: number | null
  stdout: string
  /** 给了期望输出才判 AC/WA，没给就是 OK（只表示跑完了） */
  expected?: string | null
}

/**
 * 去掉行尾空白与末尾空行。竞赛题面里的样例经常带尾随空格，
 * 因为一个看不见的空格判 WA 是最劝退的体验。
 */
export function normalizeOutput(text: string): string {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n+$/, '')
}

export function compareOutput(actual: string, expected: string): boolean {
  return normalizeOutput(actual) === normalizeOutput(expected)
}

export function judgeRun(input: JudgeInput): RunStatus {
  if (input.compileFailed) return 'CE'
  if (input.timedOut) return 'TLE'
  if (input.exitCode !== 0) return 'RE'
  if (input.expected === null || input.expected === undefined) return 'OK'
  return compareOutput(input.stdout, input.expected) ? 'AC' : 'WA'
}

export interface Difference {
  /** 1-based，方便直接跳到编辑器行 */
  line: number
  expected: string
  actual: string
}

/** 找出第一处不同，UI 用它做红绿对照；完全相同返回 null */
export function firstDifference(actual: string, expected: string): Difference | null {
  const a = normalizeOutput(actual).split('\n')
  const e = normalizeOutput(expected).split('\n')
  const max = Math.max(a.length, e.length)
  for (let i = 0; i < max; i++) {
    if ((a[i] ?? '') !== (e[i] ?? '')) {
      return { line: i + 1, expected: e[i] ?? '(缺失)', actual: a[i] ?? '(缺失)' }
    }
  }
  return null
}

export const STATUS_LABEL: Record<RunStatus, string> = {
  AC: '通过',
  WA: '答案错误',
  TLE: '超时',
  RE: '运行错误',
  CE: '编译错误',
  OK: '运行完成'
}
