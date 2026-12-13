import { promises as fs, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, it } from 'vitest'
import { createProblemFiles, fetchProblem } from './index'
import {
  extractSamplesFromHtml,
  parseQuestionResponse,
  parseSearchResponse
} from './leetcode'
import { parseLuoguHtml } from './luogu'
import type { ProblemDetail } from './types'
import { cleanupWorkspaces, workspace } from '../testing'

afterAll(cleanupWorkspaces)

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

describe('创建题解文件：不覆盖已有的题解', () => {
  const detail: ProblemDetail = {
    id: '1',
    title: '两数之和',
    slug: 'two-sum',
    difficulty: '简单',
    content: '给定一个整数数组 nums',
    samples: [{ input: '[2,7,11,15], 9', output: '[0,1]' }],
    codeTemplates: { cpp: 'class Solution {};', python3: 'class Solution:' },
    url: 'https://leetcode.cn/problems/two-sum/'
  }

  it('第一次创建：四个文件都写下去', async () => {
    const root = workspace({})
    const result = await createProblemFiles(root, 'leetcode', detail)
    expect(result.files.map((file) => basename(file)).sort()).toEqual([
      'README.md',
      'meta.json',
      'solution.cpp',
      'solution.py'
    ])
    expect(result.skipped).toEqual([])
    expect(await fs.readFile(join(result.dir, 'solution.cpp'), 'utf8')).toContain('class Solution')
  })

  it('目录已经存在时一个字节都不动，并报告跳过了哪些文件', async () => {
    const root = workspace({})
    const first = await createProblemFiles(root, 'leetcode', detail)
    const solution = join(first.dir, 'solution.cpp')
    await fs.writeFile(solution, '// 我调试了半天才过的题解\nint main() {}\n', 'utf8')

    // 题面也变了（标题、骨架都和上次不一样），仍然不能动已有文件
    const second = await createProblemFiles(root, 'leetcode', {
      ...detail,
      title: '改过名的题面',
      codeTemplates: { cpp: 'int main() { return 1; }' }
    })

    expect(second.dir).toBe(first.dir)
    expect(second.files).toEqual([])
    expect([...second.skipped].sort()).toEqual([...first.files].sort())
    expect(await fs.readFile(solution, 'utf8')).toBe('// 我调试了半天才过的题解\nint main() {}\n')
  })

  it('只补上缺的文件', async () => {
    const root = workspace({})
    const first = await createProblemFiles(root, 'leetcode', detail)
    await fs.writeFile(join(first.dir, 'solution.cpp'), '// 我的题解\n', 'utf8')
    await fs.rm(join(first.dir, 'solution.py'))

    const second = await createProblemFiles(root, 'leetcode', detail)

    expect(second.files.map((file) => basename(file))).toEqual(['solution.py'])
    expect(second.skipped.map((file) => basename(file)).sort()).toEqual([
      'README.md',
      'meta.json',
      'solution.cpp'
    ])
    expect(await fs.readFile(join(first.dir, 'solution.cpp'), 'utf8')).toBe('// 我的题解\n')
  })

  it('题目目录名里的非法字符被替换掉，不会逃出工作区', async () => {
    const root = workspace({})
    const result = await createProblemFiles(root, 'luogu', { ...detail, id: 'P1001', slug: 'a/b\\c' })
    expect(dirname(result.dir)).toBe(join(root, 'luogu'))
  })
})

describe('离线题库模式按真实接口的契约校验标识', () => {
  // 冒烟走的是离线题库（ALGO_OJ_FIXTURE）。它此前不管传什么标识都返回同一道题，
  // 于是「界面传题号、接口要 slug」这个问题一直没被发现：真实力扣接口对题号返回 null。
  const previous = process.env['ALGO_OJ_FIXTURE']
  afterAll(() => {
    if (previous === undefined) delete process.env['ALGO_OJ_FIXTURE']
    else process.env['ALGO_OJ_FIXTURE'] = previous
  })

  it('力扣用 slug 取题面；传题号会明确报错，而不是悄悄给出一道别的题', async () => {
    process.env['ALGO_OJ_FIXTURE'] = fixtures
    const detail = await fetchProblem('leetcode', 'two-sum')
    expect(detail.slug).toBe('two-sum')
    await expect(fetchProblem('leetcode', '1')).rejects.toThrow('离线题库里没有「1」这道题')
  })

  it('洛谷用题号，大小写不敏感', async () => {
    process.env['ALGO_OJ_FIXTURE'] = fixtures
    expect((await fetchProblem('luogu', 'p1001')).id).toBe('P1001')
    await expect(fetchProblem('luogu', 'P1002')).rejects.toThrow('离线题库里没有「P1002」这道题')
  })
})
