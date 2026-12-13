import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import * as leetcode from './leetcode'
import * as luogu from './luogu'
import type { CreateProblemResult, OjId, ProblemBrief, ProblemDetail } from './types'
import { testEnv } from '../test-hooks'

export type { ProblemBrief, ProblemDetail, Sample, OjId, CreateProblemResult } from './types'

/** 冒烟/离线演示用：把 fixture 目录顶上去，不发任何网络请求。正式安装包里读不到这个开关 */
function fixtureDir(): string | null {
  return testEnv('ALGO_OJ_FIXTURE') ?? null
}

const FIXTURE_LIST: ProblemBrief[] = [
  { id: '1', title: '两数之和', slug: 'two-sum', difficulty: '简单', tags: ['数组', '哈希表'] },
  { id: '2', title: '两数相加', slug: 'add-two-numbers', difficulty: '中等', tags: ['链表'] }
]

export async function search(oj: OjId, keyword: string): Promise<ProblemBrief[]> {
  if (oj === 'luogu') return luogu.searchProblems(keyword)

  const dir = fixtureDir()
  if (dir) {
    const q = keyword.trim()
    return FIXTURE_LIST.filter((p) => !q || p.title.includes(q) || p.slug.includes(q.toLowerCase()))
  }
  return leetcode.searchProblems(keyword)
}

/**
 * 取题面。id 是题目的 slug（力扣如 two-sum，洛谷如 P1001）——真实接口只认它。
 * 力扣列表里的 id 是题号（"1"），不能拿来取题面。
 */
export async function fetchProblem(oj: OjId, id: string): Promise<ProblemDetail> {
  const dir = fixtureDir()
  if (dir) {
    // 离线题库里只有这两道题。标识对不上就报错，而不是不管传什么都返回同一道：
    // 否则冒烟发现不了「界面传的标识和真实接口要的对不上」（力扣就出过这个问题）
    const known = oj === 'luogu' ? 'P1001' : 'two-sum'
    const wanted = oj === 'luogu' ? id.trim().toUpperCase() : id.trim()
    if (wanted !== known) throw new Error(`离线题库里没有「${id}」这道题（只有 ${known}）`)
    if (oj === 'luogu') {
      const html = await fs.readFile(join(dir, 'luogu-p1001.html'), 'utf8')
      return luogu.parseLuoguHtml(html)
    }
    const json = await fs.readFile(join(dir, 'leetcode-two-sum.json'), 'utf8')
    return leetcode.parseQuestionResponse(JSON.parse(json))
  }

  return oj === 'luogu' ? luogu.fetchProblem(id) : leetcode.fetchProblem(id)
}

function defaultTemplate(oj: OjId, lang: 'cpp' | 'python'): string {
  if (lang === 'python') {
    return `import sys\n\n\ndef main() -> None:\n    data = sys.stdin.read().split()\n    # TODO: ${oj} 题解\n    print(data)\n\n\nif __name__ == '__main__':\n    main()\n`
  }
  return `#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    ios::sync_with_stdio(false);\n    cin.tie(nullptr);\n\n    // TODO: ${oj} 题解\n\n    return 0;\n}\n`
}

function renderReadme(detail: ProblemDetail, oj: OjId): string {
  const lines: string[] = []
  lines.push(`# ${detail.id}. ${detail.title}`)
  lines.push('')
  const meta = [
    `平台：${oj === 'luogu' ? '洛谷' : '力扣'}`,
    detail.difficulty ? `难度：${detail.difficulty}` : '',
    detail.tags?.length ? `标签：${detail.tags.join('、')}` : '',
    `链接：${detail.url}`
  ].filter(Boolean)
  lines.push(meta.join('  \n'))
  lines.push('')
  if (detail.samples.length) {
    lines.push('## 样例')
    detail.samples.forEach((sample, i) => {
      lines.push('', `### 样例 ${i + 1}`, '', '输入：', '```', sample.input, '```', '', '输出：', '```', sample.output, '```')
    })
    lines.push('')
  }
  lines.push('---', '', detail.content)
  return lines.join('\n')
}

/**
 * 平台给的 C++ 骨架只有函数体（LeetCode 是 class Solution），直接落盘根本编译不过。
 * 补上头文件与 using，让用户打开就能 Ctrl+Enter 编译，而不是先撞一屏红。
 */
function withCppPrelude(code: string): string {
  if (/^\s*#include/m.test(code)) return code
  return `#include <bits/stdc++.h>\nusing namespace std;\n\n${code.trim()}\n`
}

/**
 * 只在文件不存在时写入。用独占创建标志（wx），由文件系统保证不会盖掉已有内容；
 * 不用「先 existsSync 再 writeFile」，那两步之间文件是可能被别人创建出来的。
 */
async function writeIfAbsent(file: string, content: string): Promise<boolean> {
  try {
    await fs.writeFile(file, content, { encoding: 'utf8', flag: 'wx' })
    return true
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw err
  }
}

export async function createProblemFiles(
  root: string,
  oj: OjId,
  detail: ProblemDetail
): Promise<CreateProblemResult> {
  const folder = `${detail.id}-${detail.slug}`.replace(/[<>:"/\\|?*]/g, '-')
  const dir = join(root, oj, folder)
  await fs.mkdir(dir, { recursive: true })

  // 用户数据只增不毁：这道题的目录已经存在时，里面每一个文件都保持原样，只补上缺的
  const files: string[] = []
  const skipped: string[] = []
  const write = async (file: string, content: string): Promise<void> => {
    if (await writeIfAbsent(file, content)) files.push(file)
    else skipped.push(file)
  }

  await write(join(dir, 'README.md'), renderReadme(detail, oj))

  const cpp = withCppPrelude(detail.codeTemplates['cpp'] ?? defaultTemplate(oj, 'cpp'))
  await write(join(dir, 'solution.cpp'), cpp)

  await write(join(dir, 'solution.py'), detail.codeTemplates['python3'] ?? defaultTemplate(oj, 'python'))

  await write(
    join(dir, 'meta.json'),
    JSON.stringify(
      {
        oj,
        id: detail.id,
        title: detail.title,
        slug: detail.slug,
        difficulty: detail.difficulty,
        url: detail.url,
        samples: detail.samples,
        createdAt: new Date().toISOString()
      },
      null,
      2
    )
  )

  return { dir, files, skipped }
}
