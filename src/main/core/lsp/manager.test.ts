import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import type { LspDiagnosticsPayload, LspStatus } from '../../../shared/lsp'
import { LspManager } from './manager'

const fakeServer = fileURLToPath(new URL('./__fixtures__/fake-server.mjs', import.meta.url))
const dirs: string[] = []

function workspace(): string {
  const root = mkdtempSync(join(tmpdir(), 'algo-lsp-test-'))
  dirs.push(root)
  mkdirSync(join(root, 'sub'), { recursive: true })
  writeFileSync(
    join(root, 'main.cpp'),
    '#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n    vector<int> v;\n    v.pu\n}\n',
    'utf8'
  )
  writeFileSync(join(root, 'other.cpp'), 'int helper() { return 1; }\n', 'utf8')
  return root
}

function createManager(
  root: string,
  onStatus: (s: LspStatus[]) => void,
  onDiagnostics: (p: LspDiagnosticsPayload) => void
): LspManager {
  return new LspManager({
    root: () => root,
    userDataDir: join(root, '.userdata'),
    detect: async (language) => ({
      server: {
        language,
        command: process.execPath,
        args: [fakeServer],
        source: 'env',
        version: 'fake'
      },
      hint: null
    }),
    onStatus,
    onDiagnostics,
    log: () => {}
  })
}

afterEach(async () => {
  // taskkill 是异步的，Windows 上进程句柄可能还没释放；给它一点时间，rm 本身也带重试
  await new Promise((resolve) => setTimeout(resolve, 150))
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
})

describe('LspManager（假服务器，走真实子进程）', () => {
  it('同步文档 -> 诊断 -> 补全/悬停/跳转', async () => {
    const root = workspace()
    const file = join(root, 'main.cpp')
    const content = '#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n    vector<int> v;\n    v.pu\n}\n'
    const diagnostics: LspDiagnosticsPayload[] = []
    const statuses: LspStatus[] = []
    const manager = createManager(root, (s) => statuses.push(...s), (p) => diagnostics.push(p))

    await manager.syncDocument({ file, content })
    const items = await manager.completion({ file, content, line: 5, column: 9 })
    expect(items.map((i) => i.label)).toContain('push_back')
    expect(items[0].insertTextFormat).toBe(2)
    expect(items[0].range).toEqual({ startLine: 5, startColumn: 7, endLine: 5, endColumn: 9 })

    const hover = await manager.hover({ file, content, line: 4, column: 17 })
    expect(hover?.contents).toContain('fake hover')
    expect(hover?.range).toEqual({ startLine: 4, startColumn: 5, endLine: 4, endColumn: 16 })

    const locations = await manager.definition({ file, content, line: 5, column: 9 })
    expect(locations).toHaveLength(1)
    expect(locations[0].file.endsWith('other.cpp')).toBe(true)
    expect(locations[0].line).toBe(1)
    expect(locations[0].column).toBe(3)

    expect(diagnostics.some((d) => d.file.endsWith('main.cpp'))).toBe(true)
    expect(diagnostics[0].diagnostics[0].message).toContain('fake-lsp')
    expect(manager.getStatus().find((s) => s.language === 'cpp')?.state).toBe('ready')
    expect(statuses.some((s) => s.state === 'ready')).toBe(true)

    manager.disposeAll()
  }, 20000)

  it('找不到语言服务时返回空结果而不是抛错', async () => {
    const root = workspace()
    const file = join(root, 'main.cpp')
    const manager = new LspManager({
      root: () => root,
      userDataDir: join(root, '.userdata'),
      detect: async () => ({ server: null, hint: '没有装 clangd' }),
      log: () => {}
    })

    const items = await manager.completion({ file, content: 'int main(){}', line: 1, column: 1 })
    expect(items).toEqual([])
    const status = manager.getStatus().find((s) => s.language === 'cpp')
    expect(status?.state).toBe('unavailable')
    expect(status?.message).toContain('没有装 clangd')
    manager.disposeAll()
  })

  it('重启后可以重新启动会话', async () => {
    const root = workspace()
    const file = join(root, 'main.cpp')
    const content = 'int main(){}\n'
    const manager = createManager(root, () => {}, () => {})

    await manager.syncDocument({ file, content })
    await manager.completion({ file, content, line: 1, column: 1 })
    expect(manager.getStatus().find((s) => s.language === 'cpp')?.state).toBe('ready')
    await manager.restart('cpp')
    expect(manager.getStatus().find((s) => s.language === 'cpp')?.state).toBe('stopped')
    await manager.syncDocument({ file, content })
    await manager.completion({ file, content, line: 1, column: 1 })
    expect(manager.getStatus().find((s) => s.language === 'cpp')?.state).toBe('ready')
    manager.disposeAll()
  }, 20000)
})
