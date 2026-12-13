import type { FileChange } from './files'

const API = 'https://api.github.com'

/** 路径段一律做 URL 编码。分支名可以带斜杠（release/v1），不编码就成了两层路径 */
const seg = (value: string): string => encodeURIComponent(value)

export interface GithubConfig {
  owner: string
  repo: string
  branch: string
  token: string
}

export interface PushResult {
  commitSha: string
  uploaded: string[]
  deleted: string[]
  /** 没有任何改动时不会建新 commit */
  empty: boolean
}

export class GithubError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message)
    this.name = 'GithubError'
  }
}

async function call<T>(cfg: GithubConfig, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'algo-studio',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers as Record<string, string> | undefined)
    },
    signal: AbortSignal.timeout(30000)
  })

  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`
    try {
      const body = (await res.json()) as { message?: string }
      if (body.message) detail = `${res.status} ${body.message}`
    } catch {
      // 响应不是 JSON，就用状态码
    }
    throw new GithubError(detail, res.status)
  }
  return (await res.json()) as T
}

interface RefResponse {
  object: { sha: string }
}
interface CommitResponse {
  sha: string
  tree: { sha: string }
}

export async function getHead(cfg: GithubConfig): Promise<{ commitSha: string; treeSha: string } | null> {
  try {
    const ref = await call<RefResponse>(cfg, `/repos/${seg(cfg.owner)}/${seg(cfg.repo)}/git/ref/heads/${seg(cfg.branch)}`)
    const commit = await call<CommitResponse>(
      cfg,
      `/repos/${seg(cfg.owner)}/${seg(cfg.repo)}/git/commits/${ref.object.sha}`
    )
    return { commitSha: commit.sha, treeSha: commit.tree.sha }
  } catch (err) {
    // 空仓（还没有任何 commit）会 409/404，这不是错误，是"要从头建"
    if (err instanceof GithubError && (err.status === 404 || err.status === 409)) return null
    throw err
  }
}

/**
 * 用 GitHub 的 Git Data API 造一条 commit：
 * 上传变动的 blob -> 以远端树为 base 建新树（未变的文件自动继承）-> 建 commit -> 移动分支引用。
 * 好处是不需要本地 .git、不需要 HTTP git 协议（这条在本机网络下是被重置的）。
 */
export async function pushChanges(
  cfg: GithubConfig,
  changes: FileChange[],
  message: string
): Promise<PushResult> {
  if (changes.length === 0) {
    return { commitSha: '', uploaded: [], deleted: [], empty: true }
  }

  const head = await getHead(cfg)

  const uploaded: string[] = []
  const tree: Array<{ path: string; mode: string; type: string; sha: string | null }> = []

  for (const change of changes) {
    if (change.deleted) {
      tree.push({ path: change.path, mode: '100644', type: 'blob', sha: null })
      continue
    }
    if (!change.content) continue
    const blob = await call<{ sha: string }>(cfg, `/repos/${seg(cfg.owner)}/${seg(cfg.repo)}/git/blobs`, {
      method: 'POST',
      body: JSON.stringify({ content: change.content.toString('base64'), encoding: 'base64' })
    })
    uploaded.push(change.path)
    tree.push({ path: change.path, mode: '100644', type: 'blob', sha: blob.sha })
  }

  const newTree = await call<{ sha: string }>(cfg, `/repos/${seg(cfg.owner)}/${seg(cfg.repo)}/git/trees`, {
    method: 'POST',
    body: JSON.stringify(head ? { base_tree: head.treeSha, tree } : { tree })
  })

  const commit = await call<CommitResponse>(cfg, `/repos/${seg(cfg.owner)}/${seg(cfg.repo)}/git/commits`, {
    method: 'POST',
    body: JSON.stringify({
      message,
      tree: newTree.sha,
      parents: head ? [head.commitSha] : []
    })
  })

  if (head) {
    await call(cfg, `/repos/${seg(cfg.owner)}/${seg(cfg.repo)}/git/refs/heads/${seg(cfg.branch)}`, {
      method: 'PATCH',
      body: JSON.stringify({ sha: commit.sha, force: false })
    })
  } else {
    await call(cfg, `/repos/${seg(cfg.owner)}/${seg(cfg.repo)}/git/refs`, {
      method: 'POST',
      // 请求体里的分支名是数据，不是 URL：这里不能编码
      body: JSON.stringify({ ref: `refs/heads/${cfg.branch}`, sha: commit.sha })
    })
  }

  return {
    commitSha: commit.sha,
    uploaded,
    deleted: changes.filter((c) => c.deleted).map((c) => c.path),
    empty: false
  }
}

/** 校验 token 与仓库是否可用，设置面板点「测试连接」时用 */
export async function checkAccess(cfg: GithubConfig): Promise<{ login: string; private: boolean }> {
  const repo = await call<{ full_name: string; private: boolean }>(cfg, `/repos/${seg(cfg.owner)}/${seg(cfg.repo)}`)
  const user = await call<{ login: string }>(cfg, '/user')
  return { login: `${user.login} · ${repo.full_name}`, private: repo.private }
}
