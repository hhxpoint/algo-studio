import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { runOnce } from './runner'

/** 没装 python 的机器（比如干净的 CI Windows）跳过，而不是红一片 */
function hasPython(): boolean {
  try {
    execFileSync('python', ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function hasGpp(): boolean {
  try {
    execFileSync('g++', ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

const enabled = hasPython()
const cppEnabled = hasGpp()
const dirs: string[] = []

/** CI 冷启动与 Defender 扫描会让解释器启动明显变慢；判题用例只验证结果，不测性能 */
const NO_TLE = 10_000

function workspace(files: Record<string, string>): string {
  const base = join(process.cwd(), '.tmp')
  mkdirSync(base, { recursive: true })
  const dir = mkdtempSync(join(base, 'algo-studio-test-'))
  dirs.push(dir)
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content, 'utf8')
  }
  return dir
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

describe.skipIf(!enabled)('runOnce（真实子进程）', () => {
  it('喂 stdin、收 stdout、判 AC', async () => {
    const dir = workspace({ 'a.py': 'a, b = map(int, input().split())\nprint(a + b)\n' })
    const result = await runOnce({
      file: join(dir, 'a.py'),
      lang: 'python',
      stdin: '3 4\n',
      expected: '7',
      buildDir: join(dir, 'build'),
      timeLimitMs: NO_TLE
    })
    expect(result.status).toBe('AC')
    expect(result.stdout.trim()).toBe('7')
  }, 20000)

  it('答案不对判 WA', async () => {
    const dir = workspace({ 'b.py': 'print(1)\n' })
    const result = await runOnce({
      file: join(dir, 'b.py'),
      lang: 'python',
      stdin: '',
      expected: '2',
      buildDir: join(dir, 'build'),
      timeLimitMs: NO_TLE
    })
    expect(result.status).toBe('WA')
  }, 20000)

  it('死循环会被超时杀掉并判 TLE', async () => {
    const dir = workspace({ 'loop.py': 'while True:\n    pass\n' })
    const started = Date.now()
    const result = await runOnce({
      file: join(dir, 'loop.py'),
      lang: 'python',
      stdin: '',
      expected: null,
      buildDir: join(dir, 'build'),
      timeLimitMs: 800
    })
    const elapsed = Date.now() - started
    expect(result.status).toBe('TLE')
    // 真的把它杀了，而不是一直等到自己退出
    expect(elapsed).toBeLessThan(15000)
  }, 30000)

  it('非零退出判 RE 并带回 stderr', async () => {
    const dir = workspace({ 'boom.py': 'raise SystemExit("炸了")\n' })
    const result = await runOnce({
      file: join(dir, 'boom.py'),
      lang: 'python',
      stdin: '',
      expected: '1',
      buildDir: join(dir, 'build'),
      timeLimitMs: NO_TLE
    })
    expect(result.status).toBe('RE')
    expect(result.stderr).toContain('炸了')
  }, 20000)
})

describe.skipIf(!cppEnabled)('runOnce（真实 g++）', () => {
  it('C++ 静态链接后能编译、运行并判 AC', async () => {
    const dir = workspace({
      'a.cpp': '#include <bits/stdc++.h>\nusing namespace std;\nint main(){long long a,b;cin>>a>>b;cout<<a+b<<"\\n";}\n'
    })
    const result = await runOnce({
      file: join(dir, 'a.cpp'),
      lang: 'cpp',
      stdin: '3 4\n',
      expected: '7',
      buildDir: join(dir, 'build'),
      timeLimitMs: NO_TLE
    })
    expect(result.status).toBe('AC')
    expect(result.compileOutput).toBe('')
    expect(result.stdout.trim()).toBe('7')
  }, 40000)

  it('源码没变时第二次复用编译产物，改一个字就重新编译', async () => {
    const dir = workspace({
      'cache.cpp': '#include <bits/stdc++.h>\nusing namespace std;\nint main(){int a,b;cin>>a>>b;cout<<a-b<<"\\n";}\n'
    })
    const file = join(dir, 'cache.cpp')
    const params = {
      file,
      lang: 'cpp' as const,
      stdin: '9 4\n',
      expected: '5',
      buildDir: join(dir, 'build'),
      timeLimitMs: NO_TLE
    }

    const first = await runOnce(params)
    expect(first.status).toBe('AC')
    expect(first.cached).toBe(false)
    expect(first.compileMs).toBeGreaterThanOrEqual(0)

    const second = await runOnce(params)
    expect(second.status).toBe('AC')
    expect(second.cached).toBe(true)
    expect(second.compileMs).toBe(0)
    expect(second.stdout.trim()).toBe('5')

    writeFileSync(file, '#include <bits/stdc++.h>\nusing namespace std;\nint main(){puts("5");}\n', 'utf8')
    const third = await runOnce(params)
    expect(third.status).toBe('AC')
    expect(third.cached).toBe(false)
  }, 60000)
})
