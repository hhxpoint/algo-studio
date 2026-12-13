import { describe, expect, it } from 'vitest'
import { problemId, searchKeyword } from './input'
import { isLuoguUrl } from './luogu'

describe('题库请求的入参', () => {
  it('搜索词裁掉首尾空白，过长的截断；不是文字就当作空', () => {
    expect(searchKeyword('  两数  ')).toBe('两数')
    expect(searchKeyword('x'.repeat(500))).toHaveLength(100)
    expect(searchKeyword(42)).toBe('')
    expect(searchKeyword(null)).toBe('')
  })

  it('题目标识只放行 slug 和题号会用到的字符', () => {
    expect(problemId('  two-sum  ')).toBe('two-sum')
    expect(problemId('P1001')).toBe('P1001')
    for (const bad of ['../x', 'a/b', 'a?b=1', 'a b', '', 'x'.repeat(101), 42, null, '题号\n']) {
      expect(() => problemId(bad), JSON.stringify(bad)).toThrow()
    }
  })
})

describe('洛谷跳转的范围', () => {
  const allowed = [
    'https://www.luogu.com.cn/problem/P1001',
    'https://luogu.com.cn/',
    'https://cdn.luogu.com.cn/upload/image.png'
  ]
  const blocked = [
    'http://www.luogu.com.cn/problem/P1001',
    'https://127.0.0.1/problem/P1001',
    'https://www.luogu.com.cn.evil.example/',
    'https://notluogu.com.cn/',
    'file:///C:/Windows/win.ini'
  ]
  it('只跟洛谷自己的站点走，而且是 https', () => {
    for (const url of allowed) expect(isLuoguUrl(new URL(url)), url).toBe(true)
  })
  it('内网地址、仿冒域名、降级到 http 的一律不跟', () => {
    for (const url of blocked) expect(isLuoguUrl(new URL(url)), url).toBe(false)
  })
})
