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

export async function fetchProblem(oj: OjId, id: string): Promise<ProblemDetail> {
  const dir = fixtureDir()
  if (dir) {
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

export async function createProblemFiles(
  root: string,
  oj: OjId,
  detail: ProblemDetail
): Promise<CreateProblemResult> {
  const folder = `${detail.id}-${detail.slug}`.replace(/[<>:"/\\|?*]/g, '-')
  const dir = join(root, oj, folder)
  await fs.mkdir(dir, { recursive: true })

  const files: string[] = []
  const readme = join(dir, 'README.md')
  await fs.writeFile(readme, renderReadme(detail, oj), 'utf8')
  files.push(readme)

  const cpp = withCppPrelude(detail.codeTemplates['cpp'] ?? defaultTemplate(oj, 'cpp'))
  const cppPath = join(dir, 'solution.cpp')
  await fs.writeFile(cppPath, cpp, 'utf8')
  files.push(cppPath)

  const pyPath = join(dir, 'solution.py')
  await fs.writeFile(pyPath, detail.codeTemplates['python3'] ?? defaultTemplate(oj, 'python'), 'utf8')
  files.push(pyPath)

  const metaPath = join(dir, 'meta.json')
  await fs.writeFile(
    metaPath,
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
    ),
    'utf8'
  )
  files.push(metaPath)

  return { dir, files }
}
