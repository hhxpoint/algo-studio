import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  createEntry,
  renameEntry,
  trashEntry,
  validateEntryName,
  type FileOpsDeps
} from './file-ops'
import { cleanupWorkspaces, workspace } from './testing'

afterAll(cleanupWorkspaces)

/**
 * 删除动作在这里换成直接删掉：真正的实现是移进回收站（要用到 electron）。
 * 被删掉的路径记下来，好确认删的是哪一个
 */
function setup(files: Record<string, string> = {}): {
  root: string
  deps: FileOpsDeps
  trashed: string[]
} {
  const root = workspace(files)
  const trashed: string[] = []
  const deps: FileOpsDeps = {
    root,
    trash: async (target) => {
      trashed.push(target)
      await fs.rm(target, { recursive: true, force: true })
    },
    assertAllowed: (target) => target
  }
  return { root, deps, trashed }
}

describe('文件和目录的名字', () => {
  it('正常的名字原样通过：中文、空格、多个句点、带扩展名都行', () => {
    for (const name of ['main.cpp', '题解 2.py', 'a.b.c', '第 3 章', '.gitignore', 'C++模板']) {
      expect(validateEntryName(name), name).toBe(name)
    }
  })

  it('不是文字、空的、首尾有空白、太长，都拒绝', () => {
    expect(() => validateEntryName(undefined)).toThrow('请输入名称')
    expect(() => validateEntryName(42)).toThrow('请输入名称')
    expect(() => validateEntryName('')).toThrow('请输入名称')
    expect(() => validateEntryName(' a.cpp')).toThrow('首尾不能是空白')
    expect(() => validateEntryName('a.cpp ')).toThrow('首尾不能是空白')
    expect(() => validateEntryName('a'.repeat(256))).toThrow('名称太长')
    expect(validateEntryName('a'.repeat(255))).toHaveLength(255)
  })

  it('Windows 不接受的：路径分隔符、保留字符、保留设备名、结尾的句点、. 和 ..', () => {
    expect(() => validateEntryName('a/b')).toThrow('不能用的字符')
    expect(() => validateEntryName('a\\b')).toThrow('不能用的字符')
    expect(() => validateEntryName('a:b')).toThrow('不能用的字符')
    expect(() => validateEntryName('a?b')).toThrow('不能用的字符')
    expect(() => validateEntryName('a*b')).toThrow('不能用的字符')
    expect(() => validateEntryName('a"b')).toThrow('不能用的字符')
    expect(() => validateEntryName('a<b>')).toThrow('不能用的字符')
    expect(() => validateEntryName('a|b')).toThrow('不能用的字符')
    expect(() => validateEntryName('a\u0000b')).toThrow('不能用的字符')
    expect(() => validateEntryName('.')).toThrow('这个名字不能用')
    expect(() => validateEntryName('..')).toThrow('这个名字不能用')
    for (const name of ['CON', 'nul', 'aux.txt', 'Com1', 'lpt9.log', 'PRN.cpp']) {
      expect(() => validateEntryName(name), name).toThrow('保留的名字')
    }
    expect(() => validateEntryName('a.cpp.')).toThrow('不能以句点结尾')
  })
})

describe('新建', () => {
  it('新建空文件和空目录', async () => {
    const { root, deps } = setup({ 'src/keep.txt': 'x\n' })

    const file = await createEntry(deps, join(root, 'src', 'new.cpp'), 'file')
    const dir = await createEntry(deps, join(root, 'src', 'tests'), 'dir')

    expect(await fs.readFile(file, 'utf8')).toBe('')
    expect((await fs.stat(dir)).isDirectory()).toBe(true)
    // 原有的文件不受影响
    expect(await fs.readFile(join(root, 'src', 'keep.txt'), 'utf8')).toBe('x\n')
  })

  it('已经有同名的文件或目录时不覆盖，并明确报错', async () => {
    const { root, deps } = setup({ 'a.txt': '我的题解\n', 'dir/': '' })

    await expect(createEntry(deps, join(root, 'a.txt'), 'file')).rejects.toThrow('已经有同名')
    await expect(createEntry(deps, join(root, 'dir'), 'dir')).rejects.toThrow('已经有同名')
    // 文件的内容一个字都没变
    expect(await fs.readFile(join(root, 'a.txt'), 'utf8')).toBe('我的题解\n')
  })

  it('名字不合法直接拒绝，不会在磁盘上建出奇怪的东西', async () => {
    const { root, deps } = setup()

    await expect(createEntry(deps, join(root, 'CON'), 'file')).rejects.toThrow('保留的名字')
    await expect(createEntry(deps, join(root, 'a.'), 'file')).rejects.toThrow('句点结尾')
    expect(await fs.readdir(root)).toEqual([])
  })

  it('要在它里面新建的目录已经不在了：明确提示刷新', async () => {
    const { root, deps } = setup()
    await expect(createEntry(deps, join(root, 'gone', 'a.txt'), 'file')).rejects.toThrow(
      '刷新文件树'
    )
  })

  it('路径不是文字、类型不对，都拒绝', async () => {
    const { root, deps } = setup()
    await expect(createEntry(deps, join(root, 'x.txt'), 'link' as 'file')).rejects.toThrow()
    await expect(createEntry(deps, '', 'file')).rejects.toThrow('缺少路径')
  })
})

describe('改名', () => {
  it('只改最后一级的名字，内容原样保留', async () => {
    const { root, deps } = setup({ 'src/a.cpp': 'int main(){}\n' })

    const result = await renameEntry(deps, join(root, 'src', 'a.cpp'), 'solution.cpp')

    expect(result).toEqual({
      from: join(root, 'src', 'a.cpp'),
      to: join(root, 'src', 'solution.cpp')
    })
    expect(await fs.readFile(join(root, 'src', 'solution.cpp'), 'utf8')).toBe('int main(){}\n')
    expect(await fs.readdir(join(root, 'src'))).toEqual(['solution.cpp'])
  })

  it('目录也能改名，里面的东西跟着走', async () => {
    const { root, deps } = setup({ 'old/inner/x.txt': 'x\n' })

    await renameEntry(deps, join(root, 'old'), 'new')

    expect(await fs.readFile(join(root, 'new', 'inner', 'x.txt'), 'utf8')).toBe('x\n')
  })

  it('改成同一个名字：什么都不做，也不报错', async () => {
    const { root, deps } = setup({ 'a.txt': 'x\n' })
    const result = await renameEntry(deps, join(root, 'a.txt'), 'a.txt')
    expect(result.from).toBe(result.to)
    expect(await fs.readFile(join(root, 'a.txt'), 'utf8')).toBe('x\n')
  })

  it('目标名字已被占用时不顶掉它', async () => {
    const { root, deps } = setup({ 'a.txt': 'A\n', 'b.txt': 'B\n' })

    await expect(renameEntry(deps, join(root, 'a.txt'), 'b.txt')).rejects.toThrow('已经有同名')

    expect(await fs.readFile(join(root, 'a.txt'), 'utf8')).toBe('A\n')
    expect(await fs.readFile(join(root, 'b.txt'), 'utf8')).toBe('B\n')
  })

  it('借着改名把文件挪走、或者给出非法名字，都不行', async () => {
    const { root, deps } = setup({ 'src/a.txt': 'x\n' })

    await expect(renameEntry(deps, join(root, 'src', 'a.txt'), '../a.txt')).rejects.toThrow(
      '不能用的字符'
    )
    await expect(renameEntry(deps, join(root, 'src', 'a.txt'), 'NUL')).rejects.toThrow('保留的名字')
    expect(await fs.readFile(join(root, 'src', 'a.txt'), 'utf8')).toBe('x\n')
  })

  it('要改名的文件已经不在了：明确报错', async () => {
    const { root, deps } = setup()
    await expect(renameEntry(deps, join(root, 'gone.txt'), 'a.txt')).rejects.toThrow('目标不存在')
  })

  it('工作区根目录自己不能改名', async () => {
    const { root, deps } = setup()
    await expect(renameEntry(deps, root, 'elsewhere')).rejects.toThrow('根目录本身不能')
  })
})

describe('删除', () => {
  it('删除走的是「移进回收站」这个动作，而不是直接删', async () => {
    const { root, deps, trashed } = setup({ 'a.txt': 'x\n', 'dir/b.txt': 'y\n' })

    const gone = await trashEntry(deps, join(root, 'a.txt'))
    await trashEntry(deps, join(root, 'dir'))

    expect(trashed).toEqual([join(root, 'a.txt'), join(root, 'dir')])
    expect(gone).toBe(join(root, 'a.txt'))
    expect(await fs.readdir(root)).toEqual([])
  })

  it('回收站也放不进去时，如实报告失败', async () => {
    const { root, deps } = setup({ 'a.txt': 'x\n' })
    const failing: FileOpsDeps = {
      ...deps,
      trash: async () => {
        throw Object.assign(new Error('nope'), { code: 'EPERM' })
      }
    }

    await expect(trashEntry(failing, join(root, 'a.txt'))).rejects.toThrow('没有权限')
    expect(await fs.readFile(join(root, 'a.txt'), 'utf8')).toBe('x\n')
  })

  it('工作区根目录自己不能删', async () => {
    const { root, deps, trashed } = setup({ 'a.txt': 'x\n' })
    await expect(trashEntry(deps, root)).rejects.toThrow('根目录本身不能')
    expect(trashed).toEqual([])
  })
})
