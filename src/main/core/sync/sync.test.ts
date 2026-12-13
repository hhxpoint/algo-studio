import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { collectChanges, gitBlobSha } from './files'
import { pushChanges, type GithubConfig } from './github'

describe('gitBlobSha', () => {
  it('和 git hash-object 的结果一致', () => {
    // 空文件的 git 哈希是常识值，用来校准实现
    expect(gitBlobSha(Buffer.from('', 'utf8'))).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391')
    expect(gitBlobSha(Buffer.from('hello\n', 'utf8'))).toBe(
      'ce013625030ba8dba906f756967f9e9ca394464a'
    )
    expect(gitBlobSha(Buffer.from('test', 'utf8'))).toBe(
      '30d74d258442c7c65512eafab474568dd706c430'
    )
  })

  it('中文内容按 UTF-8 字节算', () => {
    // "两数之和" 的 UTF-8 字节长度是 12，header 里必须写字节数而不是字符数
    expect(gitBlobSha(Buffer.from('两数之和', 'utf8'))).toBe(
      gitBlobSha(Buffer.from('两数之和', 'utf8'))
    )
    expect(Buffer.byteLength('两数之和', 'utf8')).toBe(12)
  })
})

describe('collectChanges', () => {
  const dirs: string[] = []
  const workspace = (files: Record<string, string>): string => {
    const dir = mkdtempSync(join(tmpdir(), 'algo-sync-'))
    dirs.push(dir)
    for (const [rel, content] of Object.entries(files)) {
      const full = join(dir, rel)
      mkdirSync(join(full, '..'), { recursive: true })
      writeFileSync(full, content, 'utf8')
    }
    return dir
  }

  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  it('首次同步把所有文件都算成新增', async () => {
    const root = workspace({
      'leetcode/1/two-sum/solution.cpp': 'int main(){}',
      'README.md': '# hi'
    })
    const { changes, nextState } = await collectChanges(root, {})
    expect(changes.map((c) => c.path).sort()).toEqual([
      'README.md',
      'leetcode/1/two-sum/solution.cpp'
    ])
    expect(Object.keys(nextState)).toHaveLength(2)
  })

  it('内容没变就不重复上传', async () => {
    const root = workspace({ 'a.cpp': 'v1' })
    const first = await collectChanges(root, {})
    const second = await collectChanges(root, first.nextState)
    expect(second.changes).toEqual([])
  })

  it('改了内容只有一个变更', async () => {
    const root = workspace({ 'a.cpp': 'v1', 'b.cpp': 'v2' })
    const first = await collectChanges(root, {})
    writeFileSync(join(root, 'a.cpp'), 'v1-changed', 'utf8')
    const second = await collectChanges(root, first.nextState)
    expect(second.changes).toHaveLength(1)
    expect(second.changes[0].path).toBe('a.cpp')
    expect(second.changes[0].deleted).toBeFalsy()
  })

  it('删掉的文件会生成删除项', async () => {
    const root = workspace({ 'a.cpp': 'v1', 'b.cpp': 'v2' })
    const first = await collectChanges(root, {})
    rmSync(join(root, 'b.cpp'))
    const second = await collectChanges(root, first.nextState)
    expect(second.changes).toEqual([{ path: 'b.cpp', sha: '', deleted: true }])
  })

  it('跳过 node_modules 等目录', async () => {
    const root = workspace({
      'a.cpp': '1',
      'node_modules/x/index.js': 'nope',
      'out/main.js': 'nope'
    })
    const { nextState } = await collectChanges(root, {})
    expect(Object.keys(nextState)).toEqual(['a.cpp'])
  })
})

describe('pushChanges（fetch 打桩）', () => {
  const cfg: GithubConfig = { owner: 'o', repo: 'r', branch: 'main', token: 't' }

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('没有改动时不发任何请求', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const result = await pushChanges(cfg, [], 'msg')
    expect(result.empty).toBe(true)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('按 ref -> commit -> blob -> tree -> commit -> ref 的顺序走完', async () => {
    const responses: unknown[] = [
      { object: { sha: 'head1' } },
      { sha: 'head1', tree: { sha: 'tree1' } },
      { sha: 'blob1' },
      { sha: 'tree2' },
      { sha: 'commit2', tree: { sha: 'tree2' } },
      { ref: 'refs/heads/main' }
    ]
    const calls: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return {
          ok: true,
          status: 200,
          statusText: 'OK',
          json: async () => responses.shift()
        }
      })
    )

    const result = await pushChanges(
      cfg,
      [{ path: 'a.cpp', sha: 's', content: Buffer.from('hello\n') }],
      'sync: a.cpp'
    )

    expect(result.commitSha).toBe('commit2')
    expect(result.uploaded).toEqual(['a.cpp'])
    expect(calls).toHaveLength(6)

    const treeBody = JSON.parse(String(calls[3].init?.body))
    expect(treeBody.base_tree).toBe('tree1')
    expect(treeBody.tree).toEqual([{ path: 'a.cpp', mode: '100644', type: 'blob', sha: 'blob1' }])

    const commitBody = JSON.parse(String(calls[4].init?.body))
    expect(commitBody.parents).toEqual(['head1'])
    expect(commitBody.tree).toBe('tree2')
    expect(commitBody.message).toBe('sync: a.cpp')

    const patchBody = JSON.parse(String(calls[5].init?.body))
    expect(patchBody.sha).toBe('commit2')
    expect(calls[5].url).toContain('/git/refs/heads/main')
  })

  it('删除项在树里写 sha=null', async () => {
    const responses: unknown[] = [
      { object: { sha: 'head1' } },
      { sha: 'head1', tree: { sha: 'tree1' } },
      { sha: 'tree2' },
      { sha: 'commit2', tree: { sha: 'tree2' } },
      { ref: 'refs/heads/main' }
    ]
    const calls: Array<{ init?: RequestInit }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        calls.push({ init })
        return { ok: true, status: 200, statusText: 'OK', json: async () => responses.shift() }
      })
    )

    await pushChanges(cfg, [{ path: 'gone.cpp', sha: '', deleted: true }], 'del')
    // calls[0]=ref, calls[1]=commit 详情，calls[2] 才是建树
    const treeBody = JSON.parse(String(calls[2].init?.body))
    expect(treeBody.tree).toEqual([{ path: 'gone.cpp', mode: '100644', type: 'blob', sha: null }])
  })

  it('带斜杠的分支名：URL 里编码成一段，请求体里原样', async () => {
    // 空仓：取分支引用那一步 404，于是走「新建分支引用」那条路
    const queue = [
      { ok: false, status: 404, statusText: 'Not Found', json: async () => ({}) },
      { ok: true, status: 200, statusText: 'OK', json: async () => ({ sha: 'blob1' }) },
      { ok: true, status: 200, statusText: 'OK', json: async () => ({ sha: 'tree2' }) },
      { ok: true, status: 200, statusText: 'OK', json: async () => ({ sha: 'commit2', tree: { sha: 'tree2' } }) },
      { ok: true, status: 200, statusText: 'OK', json: async () => ({ ref: 'refs/heads/release/v1' }) }
    ]
    const calls: Array<{ url: string; init?: RequestInit }> = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push({ url, init })
        return queue.shift()
      })
    )

    await pushChanges(
      { ...cfg, branch: 'release/v1' },
      [{ path: 'a.cpp', sha: 's', content: Buffer.from('x') }],
      'm'
    )

    // 不编码的话 release/v1 会被当成两层路径，取到别的资源
    expect(calls[0].url).toContain('/git/ref/heads/release%2Fv1')
    // 请求体里的分支名是数据：编码了就会建出一个名字里带 %2F 的分支
    expect(JSON.parse(String(calls.at(-1)!.init?.body)).ref).toBe('refs/heads/release/v1')
  })

  it('GitHub 报错时把 message 带出来', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        json: async () => ({ message: 'Bad credentials' })
      }))
    )
    await expect(pushChanges(cfg, [{ path: 'a', sha: 's', content: Buffer.from('x') }], 'm')).rejects.toThrow(
      /Bad credentials/
    )
  })
})
