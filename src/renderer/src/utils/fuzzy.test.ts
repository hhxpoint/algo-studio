import { describe, expect, it } from 'vitest'
import { fuzzyFilter, fuzzyPositions, fuzzyScore } from './fuzzy'

describe('fuzzyScore', () => {
  it('空查询匹配一切', () => {
    expect(fuzzyScore('', 'anything')).toBe(0)
  })

  it('子序列命中', () => {
    expect(fuzzyScore('ts', 'two-sum')).not.toBeNull()
    expect(fuzzyScore('tm', 'two-sum')).not.toBeNull()
  })

  it('顺序不对就不匹配', () => {
    expect(fuzzyScore('st', 'two-sum')).toBeNull()
  })

  it('缺字符不匹配', () => {
    expect(fuzzyScore('two-sum-x', 'two-sum')).toBeNull()
  })

  it('连续命中排在散命中前面', () => {
    const consecutive = fuzzyScore('sum', 'two-sum') as number
    const scattered = fuzzyScore('sum', 's-u-m-x') as number
    expect(consecutive).toBeLessThan(scattered)
  })
})

describe('fuzzyFilter', () => {
  const files = ['main.cpp', 'answer.py', 'solution2.cpp', 'README.md']

  it('空查询原样返回', () => {
    expect(fuzzyFilter(files, '  ', (f) => f)).toEqual(files)
  })

  it('按文件名过滤且保持顺序稳定', () => {
    const result = fuzzyFilter(files, 'cpp', (f) => f)
    expect(result).toContain('main.cpp')
    expect(result).toContain('solution2.cpp')
    expect(result).not.toContain('answer.py')
  })

  it('无匹配返回空数组', () => {
    expect(fuzzyFilter(files, 'zzz', (f) => f)).toEqual([])
  })
})

describe('fuzzyPositions', () => {
  it('返回命中字符的下标', () => {
    expect(fuzzyPositions('ts', 'two-sum')).toEqual([0, 4])
  })

  it('不分大小写，支持中文', () => {
    expect(fuzzyPositions('RM', 'readme')).toEqual([0, 4])
    expect(fuzzyPositions('设置', '打开设置')).toEqual([2, 3])
  })

  it('空查询与不匹配都不高亮', () => {
    expect(fuzzyPositions('  ', 'main.cpp')).toEqual([])
    expect(fuzzyPositions('zz', 'main.cpp')).toEqual([])
  })

  it('与 fuzzyScore 的匹配判断一致', () => {
    for (const [q, t] of [['sum', 'two-sum'], ['st', 'two-sum'], ['cpp', 'main.cpp']]) {
      expect(fuzzyPositions(q, t).length > 0).toBe(fuzzyScore(q, t) !== null)
    }
  })
})
