import { describe, expect, it } from 'vitest'
import { assertSessionSave, parseSession } from './session-data'

const good = {
  version: 1,
  root: 'C:/work/algo',
  tabs: ['C:/work/algo/a.cpp', 'C:/work/algo/b.py'],
  active: 'C:/work/algo/b.py',
  cursor: { path: 'C:/work/algo/b.py', line: 3, column: 7 }
}

describe('读回会话数据', () => {
  it('合法的数据原样读回', () => {
    expect(parseSession(good)).toEqual(good)
  })

  it('没有目录、没有标签、没有光标也是合法的（第一次启动之后的空会话）', () => {
    expect(parseSession({ version: 1, root: null, tabs: [], active: null, cursor: null })).toEqual({
      version: 1,
      root: null,
      tabs: [],
      active: null,
      cursor: null
    })
  })

  it('不是对象、或者版本对不上：当作没有会话', () => {
    for (const raw of [null, undefined, 'x', 42, [], { ...good, version: 2 }, { ...good, version: '1' }]) {
      expect(parseSession(raw), JSON.stringify(raw)).toBeNull()
    }
  })

  it('单个字段坏了只丢那个字段，其余照常恢复', () => {
    expect(
      parseSession({
        ...good,
        root: { nested: true },
        tabs: ['C:/work/algo/a.cpp', 42, null, '', 'C:/work/algo/b.py'],
        active: 'C:/work/algo/not-open.cpp',
        cursor: { path: 'C:/work/algo/b.py', line: 'three', column: 7 }
      })
    ).toEqual({
      version: 1,
      root: null,
      tabs: ['C:/work/algo/a.cpp', 'C:/work/algo/b.py'],
      active: null,
      cursor: null
    })
  })

  it('活动标签还在标签列表里时保留；列表被截断后不在了就丢掉', () => {
    expect(parseSession(good)?.active).toBe('C:/work/algo/b.py')
    expect(parseSession({ ...good, tabs: [] })?.active).toBeNull()
  })

  it('光标的行列必须是正整数；标签数量有上限', () => {
    expect(parseSession({ ...good, cursor: { path: 'a.cpp', line: 0, column: 1 } })?.cursor).toBeNull()
    expect(parseSession({ ...good, cursor: { path: 'a.cpp', line: 1.5, column: 1 } })?.cursor).toBeNull()
    expect(parseSession({ ...good, cursor: { path: 'a.cpp', line: 1, column: 1 } })?.cursor).toEqual({
      path: 'a.cpp',
      line: 1,
      column: 1
    })
    const many = Array.from({ length: 2000 }, (_, i) => `C:/work/${i}.cpp`)
    expect(parseSession({ ...good, tabs: many })?.tabs).toHaveLength(500)
  })
})

describe('保存会话数据', () => {
  it('合法的数据通过，并且返回归一化后的结果', () => {
    expect(assertSessionSave(good)).toEqual(good)
  })

  it('形状不对的一律拒绝，不会写进文件', () => {
    const bad: unknown[] = [
      null,
      'x',
      [],
      { ...good, version: 2 },
      { ...good, root: 42 },
      { ...good, root: '' },
      { ...good, tabs: 'a.cpp' },
      { ...good, tabs: [42] },
      { ...good, tabs: [''] },
      { ...good, cursor: { path: 'a.cpp', line: -1, column: 1 } },
      { ...good, cursor: '3:7' }
    ]
    for (const data of bad) {
      expect(() => assertSessionSave(data), JSON.stringify(data)).toThrow()
    }
  })
})
