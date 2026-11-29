/**
 * 真联网的集成测试。CI 上不跑（平台接口随时会变、也会限流），
 * 手动验一次：
 *   PowerShell:  $env:ALGO_LIVE_OJ='1'; npm test -- live
 *   bash:        ALGO_LIVE_OJ=1 npm test -- live
 */
import { describe, expect, it } from 'vitest'
import { fetchProblem as fetchLeetcode, searchProblems as searchLeetcode } from './leetcode'
import { fetchProblem as fetchLuogu } from './luogu'

const LIVE = process.env['ALGO_LIVE_OJ'] === '1'

describe.skipIf(!LIVE)('力扣真接口', () => {
  it('能搜到题', async () => {
    const list = await searchLeetcode('两数之和', 5)
    expect(list.length).toBeGreaterThan(0)
    expect(list[0].slug).toBeTruthy()
    expect(list[0].title).toBeTruthy()
  }, 30000)

  it('能拉到题面与样例', async () => {
    const detail = await fetchLeetcode('two-sum')
    expect(detail.id).toBe('1')
    expect(detail.title).toContain('两数')
    expect(detail.content.length).toBeGreaterThan(100)
    expect(detail.samples.length).toBeGreaterThan(0)
    expect(detail.codeTemplates['cpp']).toContain('class Solution')
  }, 30000)

  it('题号不存在时给出人话', async () => {
    await expect(fetchLeetcode('this-problem-does-not-exist')).rejects.toThrow()
  }, 30000)
})

describe.skipIf(!LIVE)('洛谷真接口', () => {
  it('能拉到 P1001 与样例', async () => {
    const detail = await fetchLuogu('P1001')
    expect(detail.id).toBe('P1001')
    expect(detail.title.length).toBeGreaterThan(0)
    expect(detail.samples.length).toBeGreaterThan(0)
    expect(detail.content).toContain('输入格式')
  }, 30000)
})
