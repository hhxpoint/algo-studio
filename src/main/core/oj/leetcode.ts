import { readBodyCapped } from '../net'
import { htmlToMarkdown } from './html2md'
import type { ProblemBrief, ProblemDetail, Sample } from './types'

const ENDPOINT = 'https://leetcode.cn/graphql/'

const HEADERS: Record<string, string> = {
  'Content-Type': 'application/json',
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36',
  Origin: 'https://leetcode.cn',
  Referer: 'https://leetcode.cn/problemset/'
}

const LIST_QUERY = `query problemsetQuestionList($categorySlug: String, $limit: Int, $skip: Int, $filters: QuestionListFilterInput) {
  problemsetQuestionList(categorySlug: $categorySlug, limit: $limit, skip: $skip, filters: $filters) {
    total
    questions { frontendQuestionId title titleCn titleSlug difficulty paidOnly topicTags { name nameTranslated } }
  }
}`

const DETAIL_QUERY = `query questionData($titleSlug: String!) {
  question(titleSlug: $titleSlug) {
    questionFrontendId title translatedTitle titleSlug difficulty
    content translatedContent exampleTestcaseList sampleTestCase
    topicTags { name slug }
    codeSnippets { lang langSlug code }
  }
}`

const DIFFICULTY_CN: Record<string, string> = {
  Easy: '简单',
  Medium: '中等',
  Hard: '困难'
}

/** 去掉 LeetCode 返回里的 __typename 噪音，并兜住字段改名 */
export function parseSearchResponse(json: unknown): ProblemBrief[] {
  const list = (json as { data?: { problemsetQuestionList?: { questions?: unknown[] } } })?.data
    ?.problemsetQuestionList?.questions
  if (!Array.isArray(list)) return []
  return list.map((row) => {
    const q = row as Record<string, unknown>
    const tags = Array.isArray(q.topicTags)
      ? (q.topicTags as Record<string, unknown>[]).map((t) => String(t.nameTranslated ?? t.name ?? ''))
      : []
    return {
      id: String(q.frontendQuestionId ?? ''),
      title: String(q.titleCn ?? q.translatedTitle ?? q.title ?? ''),
      slug: String(q.titleSlug ?? ''),
      difficulty: DIFFICULTY_CN[String(q.difficulty)] ?? String(q.difficulty ?? ''),
      paidOnly: Boolean(q.paidOnly),
      tags: tags.filter(Boolean)
    }
  })
}

/** LeetCode 的样例只给输入、不给输出，输出要从题面 HTML 里抠 */
export function extractSamplesFromHtml(html: string): Sample[] {
  const samples: Sample[] = []
  const blocks = [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)]
  for (const block of blocks) {
    const text = block[1]
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
    const inputMatch = text.match(/(?:输入|Input)\s*[:：]\s*([\s\S]*?)(?=(?:输出|Output)\s*[:：])/i)
    const outputMatch = text.match(/(?:输出|Output)\s*[:：]\s*([\s\S]*?)(?=(?:解释|Explanation|提示|示例|$))/i)
    if (!inputMatch || !outputMatch) continue
    samples.push({
      input: inputMatch[1].trim(),
      output: outputMatch[1].trim()
    })
  }
  return samples
}

export function parseQuestionResponse(json: unknown): ProblemDetail {
  const q = (json as { data?: { question?: Record<string, unknown> } })?.data?.question
  if (!q) throw new Error('力扣没有返回这道题（可能题号不对，或需要登录）')

  const html = String(q.translatedContent ?? q.content ?? '')
  const snippets = Array.isArray(q.codeSnippets) ? (q.codeSnippets as Record<string, unknown>[]) : []
  const codeTemplates: Record<string, string> = {}
  for (const snippet of snippets) {
    const lang = String(snippet.langSlug ?? '')
    if (lang && snippet.code) codeTemplates[lang] = String(snippet.code)
  }

  const tags = Array.isArray(q.topicTags)
    ? (q.topicTags as Record<string, unknown>[]).map((t) => String(t.nameTranslated ?? t.name ?? ''))
    : []

  const slug = String(q.titleSlug ?? '')
  return {
    id: String(q.questionFrontendId ?? ''),
    title: String(q.translatedTitle ?? q.title ?? ''),
    slug,
    difficulty: DIFFICULTY_CN[String(q.difficulty)] ?? String(q.difficulty ?? ''),
    tags: tags.filter(Boolean),
    content: htmlToMarkdown(html),
    samples: extractSamplesFromHtml(html),
    codeTemplates,
    url: `https://leetcode.cn/problems/${slug}/`
  }
}

async function post(query: string, variables: Record<string, unknown>, op: string): Promise<unknown> {
  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: HEADERS,
    body: JSON.stringify({ query, variables, operationName: op }),
    signal: AbortSignal.timeout(15000)
  })
  if (!res.ok) throw new Error(`力扣接口返回 ${res.status}`)
  const json = JSON.parse(await readBodyCapped(res, 8 * 1024 * 1024)) as { errors?: { message: string }[] }
  if (json.errors?.length) throw new Error(`力扣接口报错：${json.errors[0].message}`)
  return json
}

export async function searchProblems(keyword: string, limit = 20): Promise<ProblemBrief[]> {
  const json = await post(
    LIST_QUERY,
    {
      categorySlug: '',
      limit,
      skip: 0,
      filters: keyword ? { searchKeywords: keyword } : {}
    },
    'problemsetQuestionList'
  )
  return parseSearchResponse(json)
}

export async function fetchProblem(slug: string): Promise<ProblemDetail> {
  const json = await post(DETAIL_QUERY, { titleSlug: slug }, 'questionData')
  return parseQuestionResponse(json)
}
