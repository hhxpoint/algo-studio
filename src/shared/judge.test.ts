import { describe, expect, it } from 'vitest'
import { compareOutput, firstDifference, judgeRun, normalizeOutput } from './judge'

describe('normalizeOutput', () => {
  it('吃掉落行尾空白与末尾空行', () => {
    expect(normalizeOutput('1 2  \r\n3\t\r\n\r\n')).toBe('1 2\n3')
  })

  it('保留行内空格', () => {
    expect(normalizeOutput('1 2 3')).toBe('1 2 3')
  })

  it('把 CR 统一成 LF', () => {
    expect(normalizeOutput('a\rb')).toBe('a\nb')
  })
})

describe('compareOutput', () => {
  it('行尾空格不算错', () => {
    expect(compareOutput('3 \n', '3')).toBe(true)
  })

  it('数字不对就是不对', () => {
    expect(compareOutput('4', '3')).toBe(false)
  })

  it('多输出一行就算错', () => {
    expect(compareOutput('3\n4', '3')).toBe(false)
  })
})

describe('judgeRun', () => {
  const base = { compileFailed: false, timedOut: false, exitCode: 0, stdout: '3' }

  it('编译失败优先于一切', () => {
    expect(judgeRun({ ...base, compileFailed: true, timedOut: true })).toBe('CE')
  })

  it('超时判 TLE', () => {
    expect(judgeRun({ ...base, timedOut: true, exitCode: null })).toBe('TLE')
  })

  it('非零退出判 RE', () => {
    expect(judgeRun({ ...base, exitCode: 1 })).toBe('RE')
  })

  it('没给期望输出就是 OK', () => {
    expect(judgeRun(base)).toBe('OK')
  })

  it('给了期望就比答案', () => {
    expect(judgeRun({ ...base, expected: '3' })).toBe('AC')
    expect(judgeRun({ ...base, stdout: '4', expected: '3' })).toBe('WA')
  })
})

describe('firstDifference', () => {
  it('完全一致返回 null', () => {
    expect(firstDifference('1\n2', '1\n2')).toBeNull()
  })

  it('定位到第一处不同的行号（1-based）', () => {
    const diff = firstDifference('1\n9\n3', '1\n2\n3')
    expect(diff).toEqual({ line: 2, expected: '2', actual: '9' })
  })

  it('少输出一行时把缺失标出来', () => {
    const diff = firstDifference('1', '1\n2')
    expect(diff?.line).toBe(2)
    expect(diff?.actual).toBe('(缺失)')
  })
})
