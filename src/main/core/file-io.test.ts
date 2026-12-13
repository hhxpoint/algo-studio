import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { UnsupportedTextFileError, decodeText, readTextFile } from './file-io'
import { cleanupWorkspaces, workspace } from './testing'

afterAll(cleanupWorkspaces)

describe('decodeText', () => {
  it('UTF-8 文本原样解出，中文与 emoji 都不在话下', () => {
    const text = '#include <bits/stdc++.h>\n// 两数之和 😀\nint main(){}\n'
    expect(decodeText(Buffer.from(text, 'utf8'))).toBe(text)
  })

  it('带 BOM 的 UTF-8 保留 BOM，保存时不会把它弄丢', () => {
    const data = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('int main(){}', 'utf8')])
    expect(decodeText(data)).toBe('\ufeffint main(){}')
  })

  it('空文件解出空字符串', () => {
    expect(decodeText(Buffer.alloc(0))).toBe('')
  })

  it('二进制文件被拒绝，而不是解成一屏乱码', () => {
    for (const data of [
      Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]), // PE:MZ
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]), // PNG
      Buffer.from('ok\u0000ok', 'latin1')
    ]) {
      expect(() => decodeText(data)).toThrow(UnsupportedTextFileError)
      expect(() => decodeText(data)).toThrow(/二进制/)
    }
  })

  it('UTF-16 文本被拒绝并说明原因，带不带 BOM 都一样', () => {
    const le = Buffer.from('int main(){}\n', 'utf16le')
    const be = Buffer.concat([
      Buffer.from([0xfe, 0xff]),
      Buffer.from('int main(){}\n', 'utf16le').swap16()
    ])
    for (const data of [le, be]) {
      expect(() => decodeText(data)).toThrow(/UTF-16/)
    }
  })

  it('GBK 文本被拒绝并提示编码，而不是解成乱码', () => {
    // 「两数之和」的 GBK 编码
    const gbk = Buffer.from([0xc1, 0xbd, 0xca, 0xfd, 0xd6, 0xae, 0xba, 0xcd])
    expect(() => decodeText(gbk)).toThrow(/UTF-8/)
    expect(() => decodeText(gbk)).toThrow(UnsupportedTextFileError)
  })

  it('开头有文本、后面才出现 NUL 的文件同样被拒绝', () => {
    const data = Buffer.concat([Buffer.alloc(4096, 0x61), Buffer.from([0x00, 0x00, 0x00])])
    expect(() => decodeText(data)).toThrow(/二进制/)
  })
})

describe('readTextFile', () => {
  it('正常读出 UTF-8 文件', async () => {
    const dir = workspace({ 'a.cpp': 'int main(){}\n' })
    expect(await readTextFile(join(dir, 'a.cpp'), 1024)).toBe('int main(){}\n')
  })

  it('超过上限的文件被拒绝', async () => {
    const dir = workspace({ 'big.cpp': 'x'.repeat(2048) })
    await expect(readTextFile(join(dir, 'big.cpp'), 1024)).rejects.toThrow(/超过/)
  })

  it('目录不能当文件打开', async () => {
    const dir = workspace({})
    await fs.mkdir(join(dir, 'sub'))
    await expect(readTextFile(join(dir, 'sub'), 1024)).rejects.toThrow(UnsupportedTextFileError)
  })
})
