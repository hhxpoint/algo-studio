import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { runOnce } from './runner'
import { NO_TLE, cleanupWorkspaces, cppAvailable, pythonAvailable, workspace } from './testing'

// 没有对应工具链的机器（比如干净的 CI）整组跳过，而不是红一片；
// 判断顺序与运行器一致：先看内置工具链，再看 PATH。
const enabled = pythonAvailable
const cppEnabled = cppAvailable

afterAll(cleanupWorkspaces)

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

  it('同一份源码同时运行多次：只编译一次，其余几次等它编完直接复用', async () => {
    const dir = workspace({
      'race.cpp': '#include <bits/stdc++.h>\nusing namespace std;\nint main(){int a;cin>>a;cout<<a*2<<"\\n";}\n'
    })
    const params = {
      file: join(dir, 'race.cpp'),
      lang: 'cpp' as const,
      stdin: '21\n',
      expected: '42',
      buildDir: join(dir, 'build'),
      timeLimitMs: NO_TLE
    }

    // 四个请求在同一刻发起：都还没来得及看到编译产物，都要走编译这一步
    const results = await Promise.all([runOnce(params), runOnce(params), runOnce(params), runOnce(params)])

    expect(results.map((result) => result.status)).toEqual(['AC', 'AC', 'AC', 'AC'])
    expect(results.map((result) => result.stdout.trim())).toEqual(['42', '42', '42', '42'])
    // 只有一次是真的编译了；其余几次既不报错，也不该再花编译时间
    expect(results.filter((result) => !result.cached)).toHaveLength(1)
    expect(results.filter((result) => result.cached).every((result) => result.compileMs === 0)).toBe(true)
  }, 60000)

  it('同一份有语法错误的源码同时运行多次：每一次都照实报告编译失败', async () => {
    const dir = workspace({ 'broken.cpp': 'int main( {\n' })
    const params = {
      file: join(dir, 'broken.cpp'),
      lang: 'cpp' as const,
      stdin: '',
      buildDir: join(dir, 'build'),
      timeLimitMs: NO_TLE
    }

    const results = await Promise.all([runOnce(params), runOnce(params), runOnce(params)])

    expect(results.map((result) => result.status)).toEqual(['CE', 'CE', 'CE'])
    for (const result of results) expect(result.compileOutput, '编译器的话要带给用户').not.toBe('')
    // 失败的编译同样只做一次
    expect(results.filter((result) => result.compileMs > 0)).toHaveLength(1)
    expect(results.every((result) => !result.cached)).toBe(true)
  }, 60000)

  it('并发的那一次结束后，登记随之清除：之后改了源码会正常重新编译', async () => {
    const dir = workspace({
      'after.cpp': '#include <bits/stdc++.h>\nusing namespace std;\nint main(){puts("1");}\n'
    })
    const file = join(dir, 'after.cpp')
    const params = {
      file,
      lang: 'cpp' as const,
      stdin: '',
      expected: '1',
      buildDir: join(dir, 'build'),
      timeLimitMs: NO_TLE
    }

    await Promise.all([runOnce(params), runOnce(params)])

    writeFileSync(file, '#include <bits/stdc++.h>\nusing namespace std;\nint main(){puts("2");}\n', 'utf8')
    const changed = await runOnce({ ...params, expected: '2' })
    expect(changed.status).toBe('AC')
    expect(changed.cached).toBe(false)
  }, 60000)
})
