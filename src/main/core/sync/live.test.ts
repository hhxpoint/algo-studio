/**
 * 真的往 GitHub 推一次。默认跳过，手动验：
 *   $env:ALGO_LIVE_SYNC='1'
 *   $env:ALGO_SYNC_OWNER='hhxpoint'; $env:ALGO_SYNC_REPO='algo-solutions'
 *   $env:ALGO_SYNC_TOKEN = (gh auth token)
 *   npx vitest run src/main/core/sync/live.test.ts
 *
 * 会在仓库里留下三个 commit（新增 / 修改 / 删除探针文件），跑完不留垃圾。
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collectChanges } from './files'
import { getHead, pushChanges, type GithubConfig } from './github'

const LIVE = process.env['ALGO_LIVE_SYNC'] === '1'
const cfg: GithubConfig = {
  owner: process.env['ALGO_SYNC_OWNER'] ?? '',
  repo: process.env['ALGO_SYNC_REPO'] ?? '',
  branch: process.env['ALGO_SYNC_BRANCH'] ?? 'main',
  token: process.env['ALGO_SYNC_TOKEN'] ?? ''
}

describe.skipIf(!LIVE)('真仓库同步', () => {
  it('新增 -> 修改 -> 删除，三步都在仓库里落地', async () => {
    const root = mkdtempSync(join(tmpdir(), 'algo-live-sync-'))
    const probe = join(root, 'sync-probe.txt')

    try {
      writeFileSync(probe, 'v1\n', 'utf8')
      const first = await collectChanges(root, {})
      const r1 = await pushChanges(cfg, first.changes, 'test: sync probe v1')
      expect(r1.uploaded).toContain('sync-probe.txt')
      expect(r1.commitSha).toMatch(/^[0-9a-f]{40}$/)

      writeFileSync(probe, 'v2\n', 'utf8')
      const second = await collectChanges(root, first.nextState)
      expect(second.changes).toHaveLength(1)
      const r2 = await pushChanges(cfg, second.changes, 'test: sync probe v2')
      expect(r2.uploaded).toEqual(['sync-probe.txt'])
      expect(r2.commitSha).not.toBe(r1.commitSha)

      rmSync(probe)
      const third = await collectChanges(root, second.nextState)
      const r3 = await pushChanges(cfg, third.changes, 'test: remove sync probe')
      expect(r3.deleted).toEqual(['sync-probe.txt'])

      const head = await getHead(cfg)
      expect(head?.commitSha).toBe(r3.commitSha)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  }, 90000)
})
