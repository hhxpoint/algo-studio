import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  entryFor,
  entriesFor,
  readCompileDb,
  scanCppFiles,
  writeCompileDb
} from './compile-db'

const dirs: string[] = []

function tempDir(): string {
  const base = join(process.cwd(), '.tmp')
  mkdirSync(base, { recursive: true })
  const dir = mkdtempSync(join(base, 'algo-db-test-'))
  dirs.push(dir)
  return dir
}

afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true })
})

describe('编译数据库', () => {
  it('扫描收集 C/C++ 文件，跳过依赖目录和隐藏目录', async () => {
    const root = tempDir()
    mkdirSync(join(root, 'src'), { recursive: true })
    mkdirSync(join(root, 'node_modules', 'pkg'), { recursive: true })
    mkdirSync(join(root, '.git'), { recursive: true })
    writeFileSync(join(root, 'src', 'a.cpp'), 'int main(){}', 'utf8')
    writeFileSync(join(root, 'src', 'b.hpp'), '#pragma once', 'utf8')
    writeFileSync(join(root, 'src', 'notes.txt'), 'x', 'utf8')
    writeFileSync(join(root, 'node_modules', 'pkg', 'c.cpp'), 'x', 'utf8')
    writeFileSync(join(root, '.git', 'd.cpp'), 'x', 'utf8')

    const files = await scanCppFiles(root)
    const names = files.map((f) => f.slice(root.length + 1).split('\\').join('/')).sort()
    expect(names).toEqual(['src/a.cpp', 'src/b.hpp'])
  })

  it('遵守上限，不会在超大仓库里无限扫下去', async () => {
    const root = tempDir()
    for (let i = 0; i < 5; i += 1) writeFileSync(join(root, `f${i}.cpp`), 'x', 'utf8')
    const files = await scanCppFiles(root, 3)
    expect(files).toHaveLength(3)
  })

  it('生成 clangd 能识别的 -fsyntax-only 命令，路径带引号', () => {
    const root = 'C:\\work space'
    const [entry] = entriesFor(root, ['C:\\work space\\a.cpp'], 'g++.exe')
    expect(entry.directory).toBe(root)
    expect(entry.file).toBe('C:\\work space\\a.cpp')
    expect(entry.command).toContain('-std=c++17')
    expect(entry.command).toContain('-fsyntax-only')
    expect(entry.command).toContain('"C:\\work space\\a.cpp"')

    expect(entryFor(root, 'C:\\work space\\b.cpp', 'g++').file).toBe('C:\\work space\\b.cpp')
  })

  it('落盘后可原样读回；缺失或损坏时返回 null 交给调用方兜底', async () => {
    const root = tempDir()
    expect(await readCompileDb(root)).toBeNull()

    const entries = entriesFor(root, [join(root, 'a.cpp')], 'g++')
    await writeCompileDb(root, entries)
    expect(await readCompileDb(root)).toEqual(entries)

    writeFileSync(join(root, 'compile_commands.json'), '{not json', 'utf8')
    expect(await readCompileDb(root)).toBeNull()

    writeFileSync(join(root, 'compile_commands.json'), '[]', 'utf8')
    expect(await readCompileDb(root)).toBeNull()
  })
})
