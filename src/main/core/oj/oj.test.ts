import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  extractSamplesFromHtml,
  parseQuestionResponse,
  parseSearchResponse
} from './leetcode'
import { parseLuoguHtml } from './luogu'

const fixtures = join(dirname(fileURLToPath(import.meta.url)), '__fixtures__')

describe('力扣列表解析', () => {
  it('把字段改名兜住：frontendQuestionId / titleCn 都可能缺席', () => {
    const json = {
      data: {
        problemsetQuestionList: {
          questions: [
            {
              frontendQuestionId: '1',
              title: 'Two Sum',
              titleCn: '两数之和',
              titleSlug: 'two-sum',
              difficulty: 'Easy',
              paidOnly: false,
              topicTags: [{ name: 'Array', nameTranslated: '数组' }]
            }
          ]
        }
      }
    }
    const list = parseSearchResponse(json)
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({
      id: '1',
      title: '两数之和',
      slug: 'two-sum',
      difficulty: '简单',
      tags: ['数组']
    })
  })

  it('结构不对时返回空数组而不是抛错', () => {
    expect(parseSearchResponse({})).toEqual([])
    expect(parseSearchResponse(null)).toEqual([])
  })
})

describe('力扣题面解析（真实 fixture）', () => {
  const json = JSON.parse(readFileSync(join(fixtures, 'leetcode-two-sum.json'), 'utf8'))
  const detail = parseQuestionResponse(json)

  it('拿到中文标题与难度', () => {
    expect(detail.id).toBe('1')
    expect(detail.title).toBe('两数之和')
    expect(detail.difficulty).toBe('简单')
    expect(detail.url).toContain('two-sum')
  })

  it('题面从 HTML 转成 Markdown，且不残留标签', () => {
    expect(detail.content).not.toContain('<p>')
    expect(detail.content).not.toContain('</code>')
    expect(detail.content).toContain('nums')
    expect(detail.content).toContain('```')
  })

  it('样例从题面里抠出输入与输出', () => {
    expect(detail.samples.length).toBeGreaterThan(0)
    expect(detail.samples[0].input).toContain('nums')
    expect(detail.samples[0].output).toContain('[0,1]')
  })

  it('代码骨架至少包含 cpp 与 python3', () => {
    expect(Object.keys(detail.codeTemplates)).toEqual(
      expect.arrayContaining(['cpp', 'python3'])
    )
  })
})

describe('extractSamplesFromHtml', () => {
  it('没有 <pre> 时返回空', () => {
    expect(extractSamplesFromHtml('<p>hi</p>')).toEqual([])
  })

  it('能处理英文 Input/Output 写法', () => {
    const html = '<pre><strong>Input:</strong> nums = [1]\n<strong>Output:</strong> [0]</pre>'
    expect(extractSamplesFromHtml(html)).toEqual([{ input: 'nums = [1]', output: '[0]' }])
  })
})

describe('洛谷题面解析（真实 fixture）', () => {
  const html = readFileSync(join(fixtures, 'luogu-p1001.html'), 'utf8')
  const detail = parseLuoguHtml(html)

  it('解析出题号、标题、难度', () => {
    expect(detail.id).toBe('P1001')
    expect(detail.title).toBe('A+B Problem')
    expect(detail.difficulty).toBe('入门')
  })

  it('样例是 stdin/stdout 对，可以直接喂给运行器', () => {
    expect(detail.samples).toHaveLength(1)
    expect(detail.samples[0].input.trim()).toBe('20 30')
    expect(detail.samples[0].output.trim()).toBe('50')
  })

  it('题面按小节拼成 Markdown', () => {
    expect(detail.content).toContain('## 输入格式')
    expect(detail.content).toContain('## 输出格式')
  })

  it('页面结构变了要报明确的错，而不是静默返回空', () => {
    expect(() => parseLuoguHtml('<html></html>')).toThrow(/lentille-context/)
  })
})
