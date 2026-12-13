import { readBodyCapped } from '../net'
import type { ProblemDetail, ProblemBrief, Sample } from './types'

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36'

/** 洛谷的题目页面有几 MB，再大就不正常了 */
const MAX_PAGE_BYTES = 16 * 1024 * 1024

const DIFFICULTY_CN = ['', '入门', '普及-', '普及/提高-', '普及+/提高', '提高+/省选-', '省选/NOI-', 'NOI/NOI+']

interface LuoguContent {
  name?: string
  background?: string
  description?: string
  formatI?: string
  formatO?: string
  hint?: string
}

/** 从扇贝一样大的 SSR 页面里把 problem 结构捞出来（洛谷用 <script id="lentille-context">） */
export function parseLuoguHtml(html: string): ProblemDetail {
  const match = html.match(
    /<script id="lentille-context" type="application\/json">([\s\S]*?)<\/script>/
  )
  if (!match) throw new Error('洛谷页面结构变了：找不到 lentille-context')

  let payload: { data?: { problem?: Record<string, unknown> } }
  try {
    payload = JSON.parse(match[1])
  } catch {
    throw new Error('洛谷页面结构变了：lentille-context 不是合法 JSON')
  }

  const problem = payload.data?.problem
  if (!problem) throw new Error('洛谷没有返回这道题（题号可能不存在）')

  const contenu = (problem.contenu ?? {}) as LuoguContent
  const sections: string[] = []
  const push = (title: string, body?: string): void => {
    if (body && body.trim()) sections.push(`## ${title}\n\n${body.trim()}`)
  }
  push('题目描述', [contenu.background, contenu.description].filter(Boolean).join('\n\n'))
  push('输入格式', contenu.formatI)
  push('输出格式', contenu.formatO)
  push('说明/提示', contenu.hint)

  const rawSamples = Array.isArray(problem.samples) ? (problem.samples as unknown[]) : []
  const samples: Sample[] = rawSamples
    .map((row) => (Array.isArray(row) ? row : []))
    .filter((row) => row.length >= 2)
    .map((row) => ({ input: String(row[0] ?? ''), output: String(row[1] ?? '') }))

  const pid = String(problem.pid ?? '')
  const difficultyRaw = Number(problem.difficulty ?? 0)
  const tags = Array.isArray(problem.tags) ? problem.tags.map((t) => String(t)) : []

  return {
    id: pid,
    title: String(problem.name ?? contenu.name ?? pid),
    slug: pid,
    difficulty: DIFFICULTY_CN[difficultyRaw] ?? '',
    tags,
    content: sections.join('\n\n'),
    samples,
    codeTemplates: {},
    url: `https://www.luogu.com.cn/problem/${pid}`
  }
}

/**
 * 洛谷要先拿一次 cookie 才会给真页面，否则 302 回到自己。
 * Node 的 fetch 没有 cookie jar，这里手写一个够用的：手动跟 3xx，把 Set-Cookie 累积起来。
 */
async function fetchWithCookies(url: string): Promise<string> {
  const jar = new Map<string, string>()
  let current = url

  for (let hop = 0; hop < 6; hop++) {
    // 每一跳都看一眼地址：重定向是对方给的，不能它说去哪就去哪
    const target = new URL(current)
    if (!isLuoguUrl(target)) throw new Error(`洛谷把请求跳到了别处（${target.host}），已停止`)
    const cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ')
    const res = await fetch(current, {
      redirect: 'manual',
      headers: {
        'User-Agent': UA,
        Referer: 'https://www.luogu.com.cn/',
        ...(cookie ? { cookie } : {})
      },
      signal: AbortSignal.timeout(15000)
    })

    for (const raw of res.headers.getSetCookie?.() ?? []) {
      const pair = raw.split(';')[0]
      const eq = pair.indexOf('=')
      if (eq > 0) jar.set(pair.slice(0, eq), pair.slice(eq + 1))
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      if (!location) throw new Error('洛谷重定向缺少 Location')
      current = new URL(location, current).href
      continue
    }
    if (!res.ok) throw new Error(`洛谷返回 ${res.status}`)
    return readBodyCapped(res, MAX_PAGE_BYTES)
  }

  throw new Error('洛谷重定向太多次，可能是反爬策略变了')
}

/** 只在洛谷自己的站点里跟着跳转：跳到别处（尤其是内网地址）就停 */
export function isLuoguUrl(url: URL): boolean {
  return (
    url.protocol === 'https:' &&
    (url.hostname === 'luogu.com.cn' || url.hostname.endsWith('.luogu.com.cn'))
  )
}

export async function fetchProblem(pid: string): Promise<ProblemDetail> {
  const clean = pid.trim().toUpperCase()
  if (!/^[A-Z]\d+[A-Z0-9]*$/.test(clean)) throw new Error(`题号看起来不对：${pid}`)
  const html = await fetchWithCookies(`https://www.luogu.com.cn/problem/${clean}`)
  return parseLuoguHtml(html)
}

/** 洛谷没有公开的搜索接口，这里只做「按题号直接打开」 */
export async function searchProblems(keyword: string): Promise<ProblemBrief[]> {
  const clean = keyword.trim().toUpperCase()
  if (!/^[A-Z]\d+[A-Z0-9]*$/.test(clean)) return []
  const detail = await fetchProblem(clean)
  return [
    {
      id: detail.id,
      title: detail.title,
      slug: detail.slug,
      difficulty: detail.difficulty
    }
  ]
}
