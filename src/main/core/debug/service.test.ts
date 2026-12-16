import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import type { DebugSnapshot } from '../../../shared/debug'
import { DebugService } from './service'
import { bundledGpp, bundledPython, findGdb } from '../toolchains'

const pythonExe = bundledPython() ?? 'python'
const gppExe = bundledGpp() ?? 'g++'
const gdbExe = findGdb()

function hasPython(): boolean {
  try {
    execFileSync(pythonExe, ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function hasGpp(): boolean {
  try {
    execFileSync(gppExe, ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

const dirs: string[] = []

function workspace(files: Record<string, string>): string {
  const base = join(process.cwd(), '.tmp')
  mkdirSync(base, { recursive: true })
  const dir = mkdtempSync(join(base, 'algo-debug-test-'))
  dirs.push(dir)
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content, 'utf8')
  }
  return dir
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

interface Harness {
  service: DebugService
  latest: () => DebugSnapshot
  waitFor: (predicate: (s: DebugSnapshot) => boolean, label: string, ms?: number) => Promise<DebugSnapshot>
  dispose: () => Promise<void>
}

function createHarness(dir: string): Harness {
  let latest: DebugSnapshot | null = null
  let waiters: Array<{ predicate: (s: DebugSnapshot) => boolean; resolve: (s: DebugSnapshot) => void }> = []
  const service = new DebugService({
    buildDirFor: () => join(dir, 'build'),
    emit: (snapshot) => {
      latest = snapshot
      const ready = waiters.filter((waiter) => waiter.predicate(snapshot))
      waiters = waiters.filter((waiter) => !waiter.predicate(snapshot))
      for (const waiter of ready) waiter.resolve(snapshot)
    },
    pythonPath: () => pythonExe,
    gdbPath: () => gdbExe,
    gppPath: () => gppExe
  })
  return {
    service,
    latest: () => latest ?? service.getSnapshot(),
    waitFor: (predicate, label, ms = 30000) => {
      const current = latest
      if (current && predicate(current)) return Promise.resolve(current)
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          waiters = waiters.filter((waiter) => waiter.resolve !== onReady)
          reject(new Error(`等待「${label}」超时，当前快照：${JSON.stringify(latest)}`))
        }, ms)
        const onReady = (snapshot: DebugSnapshot): void => {
          clearTimeout(timer)
          resolve(snapshot)
        }
        waiters.push({ predicate, resolve: onReady })
      })
    },
    dispose: () => service.dispose()
  }
}

function variable(snapshot: DebugSnapshot, name: string): string | undefined {
  return snapshot.stop?.variables.find((item) => item.name === name)?.value
}

describe.skipIf(!hasPython())('调试服务 · Python', () => {
  const SOURCE = [
    'def add(a, b):',
    '    s = a + b',
    '    return s',
    '',
    'x, y = map(int, input().split())',
    'ans = add(x, y)',
    'print(ans)',
    ''
  ].join('\n')

  it('断点命中 → 查看变量 → 单步 → 继续到程序结束', async () => {
    const dir = workspace({ 'calc.py': SOURCE })
    const h = createHarness(dir)
    try {
      await h.service.start({
        file: join(dir, 'calc.py'),
        lang: 'python',
        stdin: '3 4\n',
        breakpoints: [2]
      })
      const paused = await h.waitFor((s) => s.status === 'paused', '断点暂停')
      expect(paused.stop?.reason).toBe('breakpoint')
      expect(paused.stop?.line).toBe(2)
      expect(paused.stop?.function).toBe('add')
      expect(variable(paused, 'a')).toBe('3')
      expect(variable(paused, 'b')).toBe('4')

      await h.service.command('next')
      const stepped = await h.waitFor((s) => s.status === 'paused' && s.stop?.line === 3, '单步到第 3 行')
      expect(stepped.stop?.reason).toBe('step')
      expect(variable(stepped, 's')).toBe('7')

      await h.service.command('continue')
      const exited = await h.waitFor((s) => s.status === 'exited', '程序结束')
      expect(exited.exitCode).toBe(0)
      expect(exited.output.trim()).toBe('7')
      expect(exited.stderr).toBe('')
    } finally {
      await h.dispose()
    }
  }, 40000)

  it('没有断点时停在第 1 行（entry），可以停止会话', async () => {
    const dir = workspace({ 'entry.py': 'a = 1\nb = 2\nprint(a + b)\n' })
    const h = createHarness(dir)
    try {
      await h.service.start({
        file: join(dir, 'entry.py'),
        lang: 'python',
        stdin: '',
        breakpoints: []
      })
      const paused = await h.waitFor((s) => s.status === 'paused', '入口暂停')
      expect(paused.stop?.reason).toBe('entry')
      expect(paused.stop?.line).toBe(1)
      await h.service.stop()
      expect(h.service.getSnapshot().status).toBe('idle')
      expect(h.service.getSnapshot().active).toBe(false)
    } finally {
      await h.dispose()
    }
  }, 40000)

  it('语法错误会带着 traceback 结束', async () => {
    const dir = workspace({ 'bad.py': 'def broken(:\n    pass\n' })
    const h = createHarness(dir)
    try {
      await h.service.start({
        file: join(dir, 'bad.py'),
        lang: 'python',
        stdin: '',
        breakpoints: []
      })
      const exited = await h.waitFor((s) => s.status === 'exited', '语法错误退出')
      expect(exited.exitCode).toBe(1)
      expect(exited.stderr).toMatch(/SyntaxError|invalid syntax/i)
    } finally {
      await h.dispose()
    }
  }, 40000)
})

const cppReady = Boolean(gdbExe) && hasGpp()

describe.skipIf(!cppReady)('调试服务 · C++（gdb）', () => {
  const SOURCE = [
    '#include <bits/stdc++.h>',
    'using namespace std;',
    '',
    'int add(int a, int b) {',
    '    int s = a + b;',
    '    return s;',
    '}',
    '',
    'int main() {',
    '    int x, y;',
    '    cin >> x >> y;',
    '    int ans = add(x, y);',
    '    cout << "ans=" << ans << endl;',
    '    return 0;',
    '}',
    ''
  ].join('\n')

  it('断点命中 → 查看变量 → 单步 → 继续到程序结束', async () => {
    const dir = workspace({ 'demo.cpp': SOURCE })
    const h = createHarness(dir)
    try {
      await h.service.start({
        file: join(dir, 'demo.cpp'),
        lang: 'cpp',
        stdin: '3 4\n',
        breakpoints: [5]
      })
      const paused = await h.waitFor((s) => s.status === 'paused', 'C++ 断点暂停', 40000)
      expect(paused.stop?.reason).toBe('breakpoint')
      expect(paused.stop?.line).toBe(5)
      expect(paused.stop?.function).toBe('add')
      expect(variable(paused, 'a')).toBe('3')
      expect(variable(paused, 'b')).toBe('4')

      await h.service.command('next')
      const stepped = await h.waitFor(
        (s) => s.status === 'paused' && s.stop?.line === 6,
        'C++ 单步到第 6 行'
      )
      expect(variable(stepped, 's')).toBe('7')

      await h.service.command('continue')
      const exited = await h.waitFor((s) => s.status === 'exited', 'C++ 程序结束', 40000)
      expect(exited.exitCode).toBe(0)
      expect(exited.output).toContain('ans=7')
    } finally {
      await h.dispose()
    }
  }, 60000)

  it('没有断点时停在 main 入口', async () => {
    const dir = workspace({ 'entry.cpp': SOURCE })
    const h = createHarness(dir)
    try {
      await h.service.start({
        file: join(dir, 'entry.cpp'),
        lang: 'cpp',
        stdin: '1 2\n',
        breakpoints: []
      })
      const paused = await h.waitFor((s) => s.status === 'paused', 'C++ 入口暂停', 40000)
      expect(['entry', 'breakpoint']).toContain(paused.stop?.reason)
      expect(paused.stop?.function).toBe('main')
      await h.service.stop()
      expect(h.service.getSnapshot().status).toBe('idle')
    } finally {
      await h.dispose()
    }
  }, 60000)
})
