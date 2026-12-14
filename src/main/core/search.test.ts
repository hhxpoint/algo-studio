import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { parseSearchRequest, searchWorkspace } from './search'
import { cleanupWorkspaces, workspace } from './testing'

afterAll(cleanupWorkspaces)

/** [相对路径, 匹配数]，按返回的顺序 */
const summary = (files: { relative: string; hits: unknown[] }[]): (string | number)[][] =>
  files.map((file) => [file.relative, file.hits.length])

describe('全工作区搜索', () => {
  it('在多个文件、多层目录里找到全部匹配，带行号、列号和预览', async () => {
    const root = workspace({
      'a.cpp': 'int main() {\n    int count = 0;\n    count++;\n}\n',
      'src/b.py': 'count = 0\nprint(count)\n',
      'src/deep/c.txt': 'nothing here\n',
      'README.md': '# count\n'
    })

    const outcome = await searchWorkspace(root, { text: 'count' })

    expect(summary(outcome.files)).toEqual([
      ['a.cpp', 2],
      ['README.md', 1],
      ['src/b.py', 2]
    ])
    const [first, second] = outcome.files[0].hits
    // 预览去掉了缩进，offset 指向匹配在预览里的位置
    expect(first).toEqual({ line: 2, column: 9, length: 5, preview: 'int count = 0;', offset: 4 })
    expect(second).toMatchObject({ line: 3, column: 5, preview: 'count++;', offset: 0 })
    expect(outcome.matchCount).toBe(5)
    expect(outcome.searched).toBe(4)
    expect(outcome.truncated).toBe(false)
    expect(outcome.skipped).toEqual({ notText: 0, tooLarge: 0, unreadable: 0 })
    expect(outcome.files[0].path).toBe(join(root, 'a.cpp'))
  })

  it('默认是智能大小写：查找词里有大写字母才区分', async () => {
    const root = workspace({ 'a.txt': 'Foo foo FOO\n' })

    expect((await searchWorkspace(root, { text: 'foo' })).matchCount).toBe(3)
    expect((await searchWorkspace(root, { text: 'Foo' })).matchCount).toBe(1)
    expect((await searchWorkspace(root, { text: 'Foo', caseSensitive: false })).matchCount).toBe(3)
    expect((await searchWorkspace(root, { text: 'foo', caseSensitive: true })).matchCount).toBe(1)
  })

  it('全词匹配：前后紧挨着字母、数字、下划线或汉字的不算', async () => {
    const root = workspace({
      'a.txt': 'int count = 0;\ncounts += COUNT;\n// recount\ncount数\n_xcount\nmy_count\n'
    })

    const any = await searchWorkspace(root, { text: 'count' })
    expect(any.files[0].hits.map((hit) => [hit.line, hit.column])).toEqual([
      [1, 5],
      [2, 1],
      [2, 11],
      [3, 6],
      [4, 1],
      [5, 3],
      [6, 4]
    ])

    const whole = await searchWorkspace(root, { text: 'count', wholeWord: true })
    expect(whole.files[0].hits.map((hit) => [hit.line, hit.column])).toEqual([
      [1, 5],
      [2, 11]
    ])
  })

  it('同一处不重复计数：aaaa 里找 aa 是 2 处', async () => {
    const root = workspace({ 'a.txt': 'aaaa' })
    expect((await searchWorkspace(root, { text: 'aa' })).files[0].hits.map((hit) => hit.column)).toEqual([
      1, 3
    ])
    expect((await searchWorkspace(root, { text: 'aaa' })).matchCount).toBe(1)
  })

  it('不进的目录和隐藏文件不搜，.gitignore 例外——和文件树的规则一致', async () => {
    const root = workspace({
      'keep.txt': 'needle',
      '.gitignore': 'needle',
      '.hidden.txt': 'needle',
      '.env': 'needle',
      'node_modules/x.js': 'needle',
      'out/a.txt': 'needle',
      '.git/config': 'needle'
    })

    const outcome = await searchWorkspace(root, { text: 'needle' })

    expect(summary(outcome.files)).toEqual([
      ['.gitignore', 1],
      ['keep.txt', 1]
    ])
    expect(outcome.searched).toBe(2)
  })

  it('二进制和非 UTF-8 的文件不搜，并且如实计数', async () => {
    const root = workspace({ 'ok.txt': 'needle here\n' })
    await fs.writeFile(join(root, 'bin.dat'), Buffer.from([0x00, 0x01, 0x02, 0x65]))
    // 「中文」的 GBK 编码：不是合法的 UTF-8
    await fs.writeFile(join(root, 'gbk.txt'), Buffer.from([0xd6, 0xd0, 0xce, 0xc4]))

    const outcome = await searchWorkspace(root, { text: 'needle' })

    expect(outcome.matchCount).toBe(1)
    expect(outcome.searched).toBe(1)
    expect(outcome.skipped.notText).toBe(2)
  })

  it('超过大小上限的文件跳过并计数', async () => {
    const root = workspace({ 'small.txt': 'needle\n', 'big.txt': `${'x'.repeat(2000)}\nneedle\n` })

    const outcome = await searchWorkspace(root, { text: 'needle' }, { maxFileBytes: 1000 })

    expect(summary(outcome.files)).toEqual([['small.txt', 1]])
    expect(outcome.skipped.tooLarge).toBe(1)
  })

  it('单项上限到了就停下，并标记结果不全', async () => {
    const root = workspace({
      'many.txt': `${'hit\n'.repeat(50)}`,
      'other.txt': 'hit\n'
    })

    const perFile = await searchWorkspace(root, { text: 'hit' }, { maxHitsPerFile: 10 })
    expect(perFile.files[0].hits).toHaveLength(10)
    expect(perFile.files[0].truncated).toBe(true)
    expect(perFile.truncated).toBe(true)

    const total = await searchWorkspace(root, { text: 'hit' }, { maxMatches: 25 })
    expect(total.matchCount).toBe(25)
    expect(total.truncated).toBe(true)

    const files = await searchWorkspace(root, { text: 'hit' }, { maxFiles: 1 })
    expect(files.files).toHaveLength(1)
    expect(files.truncated).toBe(true)

    // 不设上限时一个不漏
    const all = await searchWorkspace(root, { text: 'hit' })
    expect(all.matchCount).toBe(51)
    expect(all.truncated).toBe(false)
  })

  it('时间预算用完就停下：宁可结果不全，也不能卡住', async () => {
    const root = workspace({ 'a.txt': 'needle\n' })
    const outcome = await searchWorkspace(root, { text: 'needle' }, { timeBudgetMs: -1 })
    expect(outcome.files).toEqual([])
    expect(outcome.truncated).toBe(true)
  })

  it('CRLF 换行：行尾的 \\r 不进预览，列号照常', async () => {
    const root = workspace({ 'a.cpp': 'int a;\r\nint needle;\r\n' })
    const hit = (await searchWorkspace(root, { text: 'needle' })).files[0].hits[0]
    expect(hit).toEqual({ line: 2, column: 5, length: 6, preview: 'int needle;', offset: 4 })
  })

  it('长行只截取匹配附近的一段，offset 仍然指向匹配', async () => {
    const root = workspace({ 'a.txt': `${'x'.repeat(500)}NEEDLE${'y'.repeat(500)}\n` })
    const hit = (await searchWorkspace(root, { text: 'NEEDLE' })).files[0].hits[0]

    expect(hit.preview).toHaveLength(240)
    expect(hit.preview.slice(hit.offset, hit.offset + hit.length)).toBe('NEEDLE')
    expect(hit.column).toBe(501)
  })

  it('长行里的匹配靠近行尾时，截取窗口不越界', async () => {
    const root = workspace({ 'a.txt': `${'x'.repeat(500)}NEEDLE end\n` })
    const hit = (await searchWorkspace(root, { text: 'NEEDLE' })).files[0].hits[0]

    expect(hit.preview.endsWith('NEEDLE end')).toBe(true)
    expect(hit.preview.slice(hit.offset, hit.offset + hit.length)).toBe('NEEDLE')
  })

  it('列号按 UTF-16 计，和编辑器一致：一个 emoji 占两列', async () => {
    const root = workspace({ 'a.txt': 'ab😀cd needle\n' })
    const hit = (await searchWorkspace(root, { text: 'needle' })).files[0].hits[0]
    expect(hit.column).toBe(8)
  })

  it('开头的 BOM 不占列：编辑器不把它显示成一个字符', async () => {
    const root = workspace({ 'a.txt': '\uFEFFneedle here\n' })
    const hit = (await searchWorkspace(root, { text: 'needle' })).files[0].hits[0]
    expect(hit.column).toBe(1)
  })

  it('中文照常搜索', async () => {
    const root = workspace({ 'a.txt': '今天天气很好\n明天呢\n' })
    const hits = (await searchWorkspace(root, { text: '天气' })).files[0].hits
    expect(hits).toEqual([{ line: 1, column: 3, length: 2, preview: '今天天气很好', offset: 2 }])
    expect((await searchWorkspace(root, { text: '天天' })).matchCount).toBe(1)
  })

  it('一个匹配都没有、或者工作区是空的，都正常返回', async () => {
    const root = workspace({ 'a.txt': 'nothing\n' })
    const empty = workspace({})

    const outcome = await searchWorkspace(root, { text: 'zzz' })
    expect(outcome.files).toEqual([])
    expect(outcome.matchCount).toBe(0)
    expect(outcome.searched).toBe(1)
    expect(outcome.truncated).toBe(false)

    expect((await searchWorkspace(empty, { text: 'zzz' })).searched).toBe(0)
  })

  it('文件很多时不看第 maxScannedFiles 个之后的文件', async () => {
    const files: Record<string, string> = {}
    for (let i = 0; i < 12; i++) files[`f${String(i).padStart(2, '0')}.txt`] = 'needle\n'
    const root = workspace(files)

    const outcome = await searchWorkspace(root, { text: 'needle' }, { maxScannedFiles: 5 })

    expect(outcome.searched).toBe(5)
    expect(outcome.truncated).toBe(true)
  })

  it('空搜索词报错', async () => {
    const root = workspace({ 'a.txt': 'x\n' })
    await expect(searchWorkspace(root, { text: '' })).rejects.toThrow('搜索词不能为空')
  })
})

describe('搜索请求的入参校验', () => {
  it('合法的请求原样通过，没给的选项取默认值', () => {
    expect(parseSearchRequest({ text: 'foo' })).toEqual({
      text: 'foo',
      caseSensitive: 'smart',
      wholeWord: false
    })
    expect(parseSearchRequest({ text: 'foo', caseSensitive: true, wholeWord: true })).toEqual({
      text: 'foo',
      caseSensitive: true,
      wholeWord: true
    })
  })

  it('不是对象、没有文字、文字太长，都明确拒绝', () => {
    expect(() => parseSearchRequest(null)).toThrow('搜索请求格式不对')
    expect(() => parseSearchRequest('foo')).toThrow('搜索请求格式不对')
    expect(() => parseSearchRequest({})).toThrow('请输入要搜索的文字')
    expect(() => parseSearchRequest({ text: 42 })).toThrow('请输入要搜索的文字')
    expect(() => parseSearchRequest({ text: 'x'.repeat(201) })).toThrow('搜索词太长')
  })

  it('选项的类型不对也拒绝，不做静默转换', () => {
    expect(() => parseSearchRequest({ text: 'foo', caseSensitive: 'yes' })).toThrow(
      '「区分大小写」的格式不对'
    )
    expect(() => parseSearchRequest({ text: 'foo', wholeWord: 1 })).toThrow('「全词匹配」的格式不对')
  })
})
