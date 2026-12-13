import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { compileCacheKey, resolveLimits, runOnce } from './runner'
import { NO_TLE, cleanupWorkspaces, pythonAvailable, workspace } from './testing'

/**
 * 运行器的边界用例。
 * 子进程那组是真实复现过线上问题后才收进来的；与 runner.test.ts 的区别：
 * 那边验证「正常程序判得对」，这里验证「异常输入不会把主进程带崩、不会给出错误的结果」。
 */

describe('时限与输出上限的钳制', () => {
  it('没传就用默认值', () => {
    expect(resolveLimits()).toEqual({ timeLimitMs: 2000, outputLimitBytes: 512 * 1024 })
  })

  it('合法的正数原样使用', () => {
    expect(resolveLimits(800, 4096)).toEqual({ timeLimitMs: 800, outputLimitBytes: 4096 })
    expect(resolveLimits(800.6).timeLimitMs).toBe(801)
  })

  it('负数、0、NaN、非数字都当作「没给」，不会变成「还没起跑就 TLE」', () => {
    // 这些值以前会原样传给 setTimeout，等于 0ms 立即超时
    for (const bad of [-5, 0, Number.NaN, Infinity, '500']) {
      expect(resolveLimits(bad).timeLimitMs, `timeLimitMs=${String(bad)}`).toBe(2000)
      expect(resolveLimits(undefined, bad).outputLimitBytes, `outputLimitBytes=${String(bad)}`).toBe(
        512 * 1024
      )
    }
  })

  it('特别大的值等于不设限，所以要有上限', () => {
    expect(resolveLimits(1e12).timeLimitMs).toBe(60_000)
    expect(resolveLimits(undefined, 1e12).outputLimitBytes).toBe(8 * 1024 * 1024)
  })
})

describe('编译缓存的键', () => {
  const flags = ['-O2', '-std=c++17']
  const source = Buffer.from('int main(){}')
  const compiler = { size: 1_000_000, mtimeMs: 1_700_000_000_000 }
  const key = (
    content = source,
    gpp = 'C:/toolchains/mingw64/bin/g++.exe',
    args: readonly string[] = flags,
    tool: { size: number; mtimeMs: number } | null = compiler
  ): string => compileCacheKey(content, gpp, args, tool)

  it('源码、编译器、参数都没变，键不变', () => {
    expect(key()).toBe(key())
  })

  it('源码变一个字节，键就变', () => {
    expect(key(Buffer.from('int main(){ }'))).not.toBe(key())
  })

  it('路径和源码都没变，但编译器本体被替换过（升级安装包），键必须变', () => {
    expect(key(source, 'C:/toolchains/mingw64/bin/g++.exe', flags, { ...compiler, mtimeMs: compiler.mtimeMs + 1 })).not.toBe(key())
    expect(key(source, 'C:/toolchains/mingw64/bin/g++.exe', flags, { ...compiler, size: compiler.size + 1 })).not.toBe(key())
  })

  it('换编译器路径或改编译参数，键就变', () => {
    expect(key(source, 'D:/other/g++.exe')).not.toBe(key())
    expect(key(source, 'C:/toolchains/mingw64/bin/g++.exe', [...flags, '-Wall'])).not.toBe(key())
  })

  it('编译器不存在时仍能算出一个确定的键', () => {
    expect(key(source, 'g++', flags, null)).toBe(key(source, 'g++', flags, null))
  })
})

afterAll(cleanupWorkspaces)

describe.skipIf(!pythonAvailable)('运行器的输入输出边界（真实子进程）', () => {
  it('程序不读 stdin 就退出时，很大的输入不会让主进程抛未捕获异常', async () => {
    // 约 1.2MB：远超管道缓冲区，写不完的那部分会在子进程退出后撞上 EPIPE
    const dir = workspace({ 'noread.py': 'print("bye")\n' })
    const result = await runOnce({
      file: join(dir, 'noread.py'),
      lang: 'python',
      stdin: '1 2\n'.repeat(200_000),
      expected: 'bye',
      buildDir: join(dir, 'build'),
      timeLimitMs: NO_TLE
    })
    expect(result.status).toBe('AC')
    expect(result.stdout.trim()).toBe('bye')
  }, 20000)

  it('大量多字节输出原样返回', async () => {
    // 30 万字节的中文，必然被管道切成多段。输出现在按字节攒齐后再整体解码，
    // 所以结果不依赖 chunk 在哪里断开。
    // 说明：逐 chunk 解码的隐患在这里复现不出来（本机上 chunk 边界恰好与写入边界对齐），
    // 这条是守住「大段多字节输出不出错、不丢字」的回归用例，不是那条隐患的复现用例。
    const text = '中'.repeat(100_000)
    const dir = workspace({ 'cjk.py': `print("${text}")\n` })
    const result = await runOnce({
      file: join(dir, 'cjk.py'),
      lang: 'python',
      stdin: '',
      expected: text,
      buildDir: join(dir, 'build'),
      timeLimitMs: NO_TLE
    })
    expect(result.status).toBe('AC')
    // Windows 上 Python 的文本模式 stdout 行尾是 \r\n，与解码无关，比较前先统一
    expect(result.stdout.replace(/\r\n/g, '\n')).toBe(`${text}\n`)
    expect(result.stdout).not.toContain('\ufffd')
  }, 20000)

  it('输出超过上限时会被迅速杀掉并标记截断，而不是无限吃内存', async () => {
    // 回归用例：v0.3.0 在越限后每收到一个 chunk 就再拉一个 taskkill，
    // 这个程序能把运行面板卡住十几秒甚至更久（12 秒内拉起了 582 个 taskkill）
    const dir = workspace({ 'flood.py': 'while True: print("x" * 4096)\n' })
    const started = Date.now()
    const result = await runOnce({
      file: join(dir, 'flood.py'),
      lang: 'python',
      stdin: '',
      expected: null,
      buildDir: join(dir, 'build'),
      timeLimitMs: NO_TLE
    })
    expect(result.truncated).toBe(true)
    expect(Date.now() - started).toBeLessThan(10_000)
    // 上限按字节算，越过上限的那个 chunk 直接丢弃，所以留下的内容不会超过上限
    expect(Buffer.byteLength(result.stdout, 'utf8')).toBeGreaterThan(0)
    expect(Buffer.byteLength(result.stdout, 'utf8')).toBeLessThanOrEqual(512 * 1024)
  }, 20000)
})
