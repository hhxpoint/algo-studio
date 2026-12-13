import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { PathOutsideWorkspaceError, createWorkspaceBoundary, realPathOf } from './workspace-path'
import { cleanupWorkspaces, workspace } from './testing'

afterAll(cleanupWorkspaces)

// Windows 上用 junction：不需要管理员权限，行为与符号链接一致，也是工作区里最常见的那种链接
const LINK_TYPE = process.platform === 'win32' ? 'junction' : 'dir'

/** 建一个指向 target 的链接，并保证用例结束时一定删掉（清理工作区时不能顺着链接删到外面） */
async function withLink(link: string, target: string, run: () => Promise<void>): Promise<void> {
  await fs.symlink(target, link, LINK_TYPE)
  try {
    await run()
  } finally {
    await fs.rm(link, { force: true })
  }
}

describe('工作区边界', () => {
  it('还没打开工作区时，任何路径都不通过', async () => {
    const boundary = createWorkspaceBoundary()
    await expect(boundary.assertAllowed('C:/whatever/a.cpp')).rejects.toThrow(/尚未打开工作区/)
  })

  it('工作区内的文件通过，返回绝对路径', async () => {
    const root = workspace({ 'a.cpp': 'int main(){}' })
    const boundary = createWorkspaceBoundary()
    boundary.authorize(root)
    expect(await boundary.assertAllowed(join(root, 'a.cpp'))).toBe(join(root, 'a.cpp'))
    // .. 折叠后仍在工作区内
    expect(await boundary.assertAllowed(join(root, 'sub', '..', 'a.cpp'))).toBe(join(root, 'a.cpp'))
  })

  it('还没创建的文件也通过——保存之前它并不存在', async () => {
    const root = workspace({ 'a.cpp': '' })
    const boundary = createWorkspaceBoundary()
    boundary.authorize(root)
    const target = join(root, 'new', 'deep', 'b.cpp')
    expect(await boundary.assertAllowed(target)).toBe(target)
  })

  it('工作区之外的路径被拒绝，包括用 .. 折叠出去的', async () => {
    const root = workspace({ 'a.cpp': '' })
    const boundary = createWorkspaceBoundary()
    boundary.authorize(root)
    await expect(boundary.assertAllowed(join(root, '..', 'other.cpp'))).rejects.toBeInstanceOf(
      PathOutsideWorkspaceError
    )
    await expect(boundary.assertAllowed('C:/Windows/win.ini')).rejects.toBeInstanceOf(
      PathOutsideWorkspaceError
    )
  })

  it('指向工作区外的链接被拒绝：词法上在工作区内，实际读写的是外面', async () => {
    const root = workspace({ 'in.cpp': '' })
    const outside = workspace({ 'secret.txt': 'top secret' })
    const boundary = createWorkspaceBoundary()
    boundary.authorize(root)
    await withLink(join(root, 'escape'), outside, async () => {
      const target = join(root, 'escape', 'secret.txt')
      // 只看字符串是看不出来的，这正是以前漏掉的情况
      expect(boundary.isAllowedLexical(target)).toBe(true)
      await expect(boundary.assertAllowed(target)).rejects.toThrow(/符号链接/)
    })
  })

  it('指向工作区内部的链接照常可用', async () => {
    const root = workspace({})
    await fs.mkdir(join(root, 'real'))
    await fs.writeFile(join(root, 'real', 'a.cpp'), 'int main(){}')
    const boundary = createWorkspaceBoundary()
    boundary.authorize(root)
    await withLink(join(root, 'alias'), join(root, 'real'), async () => {
      expect(await boundary.assertAllowed(join(root, 'alias', 'a.cpp'))).toBe(
        join(root, 'alias', 'a.cpp')
      )
    })
  })

  it('工作区根本身经由链接进入时不受影响（例如 Documents 被 junction 到别处）', async () => {
    const real = workspace({ 'a.cpp': 'int main(){}' })
    const holder = workspace({})
    const boundary = createWorkspaceBoundary()
    await withLink(join(holder, 'workspace-link'), real, async () => {
      const link = join(holder, 'workspace-link')
      boundary.authorize(link)
      expect(await boundary.assertAllowed(join(link, 'a.cpp'))).toBe(join(link, 'a.cpp'))
      // 根在别处，并不代表别的目录也跟着被授权
      await expect(boundary.assertAllowed(join(real, '..', 'x.cpp'))).rejects.toBeInstanceOf(
        PathOutsideWorkspaceError
      )
    })
  })
})

describe('realPathOf', () => {
  it('已存在的部分穿透链接，不存在的部分原样保留', async () => {
    const root = workspace({})
    await withLink(join(root, 'link'), root, async () => {
      expect(await realPathOf(join(root, 'link', 'not-yet', 'file.cpp'))).toBe(
        join(root, 'not-yet', 'file.cpp')
      )
    })
  })

  it('整条路径都不存在时原样返回，不会死循环', async () => {
    const missing = process.platform === 'win32' ? 'Z:\\no\\such\\dir' : '/no/such/dir'
    expect(await realPathOf(missing)).toBe(missing)
  })
})
