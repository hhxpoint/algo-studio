import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { LspManager } from './manager'

/**
 * 真实 clangd 联调。默认跳过：CI 机器不一定装了 clangd，而且它会真的建索引。
 * 本机跑法：
 *   ALGO_LIVE_LSP=1 ALGO_CLANGD_PATH="...\\clangd.exe" npx vitest run src/main/core/lsp/live.test.ts
 */
const enabled = process.env['ALGO_LIVE_LSP'] === '1'
const tmpBase = join(process.cwd(), '.tmp')
if (enabled) mkdirSync(tmpBase, { recursive: true })
const root = enabled ? mkdtempSync(join(tmpBase, 'algo-lsp-live-')) : ''
const file = enabled ? join(root, 'main.cpp') : ''
const content = `#include <bits/stdc++.h>
using namespace std;
int main() {
    vector<int> v;
    v.pu
}
`

afterAll(async () => {
  if (!enabled) return
  // taskkill 是异步的，clangd 的 cwd 句柄释放前 Windows 不允许删目录
  await new Promise((resolve) => setTimeout(resolve, 1500))
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

describe.skipIf(!enabled)('clangd 真实联调', () => {
  it('补全拿到 vector::push_back', async () => {
    writeFileSync(file, content, 'utf8')
    const manager = new LspManager({
      root: () => root,
      userDataDir: join(root, '.userdata'),
      log: (message) => console.log(message)
    })

    await manager.syncDocument({ file, content })
    const items = await manager.completion({ file, content, line: 5, column: 9 })
    const labels = items.map((item) => item.label)
    console.log('[live] completion labels:', labels.slice(0, 20).join(', '))
    expect(labels.some((label) => label.includes('push_back'))).toBe(true)

    const status = manager.getStatus().find((s) => s.language === 'cpp')
    expect(status?.state).toBe('ready')
    expect(status?.command).toBeTruthy()
    manager.disposeAll()
  }, 40000)
})
