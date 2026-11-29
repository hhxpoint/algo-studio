import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkspace } from './store'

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
    expect(state.tabs[0].content).toBe('// /a/main.cpp')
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

    useWorkspace.getState().updateContent(path, 'changed')
    let tab = useWorkspace.getState().tabs[0]
    expect(tab.content).not.toBe(tab.saved)

    // 没保存就撤销回原内容：不该显示脏
    useWorkspace.getState().updateContent(path, '// /a.cpp')
    tab = useWorkspace.getState().tabs[0]
    expect(tab.content).toBe(tab.saved)

    // 保存之后基线跟着走，再改回旧内容依然算脏
    useWorkspace.getState().updateContent(path, 'changed')
    useWorkspace.getState().markSaved(path)
    tab = useWorkspace.getState().tabs[0]
    expect(tab.saved).toBe('changed')
  })

  it('切换工作区时 closeAll 清空一切', () => {
    open('/a.cpp')
    useWorkspace.getState().closeAll()
    const state = useWorkspace.getState()
    expect(state.tabs).toHaveLength(0)
    expect(state.activePath).toBeNull()
  })
})
