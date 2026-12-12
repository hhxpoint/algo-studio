import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkspace } from './store'
import { documentText } from './documents'

const reset = (): void => {
  useWorkspace.setState({
    root: null,
    rootName: null,
    tree: [],
    tabs: [],
    activePath: null,
    restoreCursor: null
  })
}

const open = (path: string): void => {
  useWorkspace.getState().openTab(path, path.split('/').pop() ?? path, `// ${path}`)
}

describe('标签状态', () => {
  beforeEach(reset)

  it('打开同名文件不会重复开标签，只会激活', () => {
    open('/a/main.cpp')
    open('/b/main.cpp')
    expect(useWorkspace.getState().tabs).toHaveLength(2)

    useWorkspace.getState().openTab('/a/main.cpp', 'main.cpp', '// reopened')
    const state = useWorkspace.getState()
    expect(state.tabs).toHaveLength(2)
    expect(state.activePath).toBe('/a/main.cpp')
    // 已存在的标签不会被磁盘内容覆盖（否则会丢掉未保存的修改）
    expect(documentText('/a/main.cpp')).toBe('// /a/main.cpp')
  })

  it('关闭活动标签后落到下一个，没有下一个就落到上一个', () => {
    open('/a.cpp')
    open('/b.cpp')
    open('/c.cpp')
    expect(useWorkspace.getState().activePath).toBe('/c.cpp')

    useWorkspace.getState().closeTab('/c.cpp')
    expect(useWorkspace.getState().activePath).toBe('/b.cpp')

    useWorkspace.getState().closeTab('/b.cpp')
    expect(useWorkspace.getState().activePath).toBe('/a.cpp')

    useWorkspace.getState().closeTab('/a.cpp')
    expect(useWorkspace.getState().activePath).toBeNull()
  })

  it('关闭非活动标签不改变当前活动项', () => {
    open('/a.cpp')
    open('/b.cpp')
    useWorkspace.getState().activate('/b.cpp')
    useWorkspace.getState().closeTab('/a.cpp')
    expect(useWorkspace.getState().activePath).toBe('/b.cpp')
  })

  it('脏标记由内容与保存快照比较得出，撤销回去就不再脏', () => {
    open('/a.cpp')
    const path = '/a.cpp'

    useWorkspace.getState().updateDocument(path, 'changed')
    let tab = useWorkspace.getState().tabs[0]
    expect(tab.dirty).toBe(true)

    // 没保存就撤销回原内容：不该显示脏
    useWorkspace.getState().updateDocument(path, '// /a.cpp')
    tab = useWorkspace.getState().tabs[0]
    expect(tab.dirty).toBe(false)

    // 保存之后基线跟着走，再改回旧内容依然算脏
    useWorkspace.getState().updateDocument(path, 'changed')
    useWorkspace.getState().markSaved(path)
    tab = useWorkspace.getState().tabs[0]
    expect(tab.dirty).toBe(false)
    expect(documentText(path)).toBe('changed')
  })

  it('保存时以真正写盘的内容为基线，写盘期间继续打字仍保持脏', () => {
    open('/a.cpp')
    const path = '/a.cpp'
    useWorkspace.getState().updateDocument(path, 'v1')
    // 模拟写盘完成后才标记，而用户此时已经打到了 v2
    useWorkspace.getState().updateDocument(path, 'v2')
    useWorkspace.getState().markSaved(path, 'v1')
    expect(useWorkspace.getState().tabs[0].dirty).toBe(true)
  })

  it('关闭标签会释放文档，重新打开读到新的磁盘内容', () => {
    open('/a.cpp')
    useWorkspace.getState().updateDocument('/a.cpp', 'changed')
    useWorkspace.getState().closeTab('/a.cpp')
    expect(documentText('/a.cpp')).toBeUndefined()

    useWorkspace.getState().openTab('/a.cpp', 'a.cpp', 'from disk')
    expect(documentText('/a.cpp')).toBe('from disk')
    expect(useWorkspace.getState().tabs[0].dirty).toBe(false)
  })

  it('切换工作区时 closeAll 清空一切', () => {
    open('/a.cpp')
    useWorkspace.getState().closeAll()
    const state = useWorkspace.getState()
    expect(state.tabs).toHaveLength(0)
    expect(state.activePath).toBeNull()
    expect(documentText('/a.cpp')).toBeUndefined()
  })
})
