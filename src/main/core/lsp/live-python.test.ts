import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { LspManager } from './manager'
import { bundledPyrightServer } from '../toolchains'

const enabled =
  process.env['ALGO_LIVE_LSP'] === '1' &&
  (Boolean(process.env['ALGO_PYRIGHT_PATH']) || Boolean(bundledPyrightServer()))
const tmpBase = join(process.cwd(), '.tmp')
if (enabled) mkdirSync(tmpBase, { recursive: true })
const root = enabled ? mkdtempSync(join(tmpBase, 'algo-lsp-py-')) : ''
const file = enabled ? join(root, 'main.py') : ''
const content = `data = [1, 2, 3]
data.ap
`

afterAll(async () => {
  if (!enabled) return
  await new Promise((resolve) => setTimeout(resolve, 1500))
  rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
})

describe.skipIf(!enabled)('pyright 真实联调', () => {
  it('补全拿到 list.append', async () => {
    writeFileSync(file, content, 'utf8')
    const manager = new LspManager({
      root: () => root,
      userDataDir: join(root, '.userdata'),
      log: (message) => console.log(message)
    })

    await manager.syncDocument({ file, content })
    const items = await manager.completion({ file, content, line: 2, column: 8 })
    const labels = items.map((item) => item.label)
    console.log('[live:python] completion labels:', labels.slice(0, 20).join(', '))
    expect(labels.some((label) => label.includes('append'))).toBe(true)

    const status = manager.getStatus().find((s) => s.language === 'python')
    expect(status?.state).toBe('ready')
    expect(`${status?.command} ${status?.version}`).toMatch(/pyright|bundled/i)
    manager.disposeAll()
  }, 40000)
})
