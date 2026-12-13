import { describe, expect, it, vi } from 'vitest'
import type { CloseCheck, CloseChoice, CloseGuardDeps, ClosePrompt } from './close-guard'
import { resolveClose } from './close-guard'

/** 用脚本化的应答搭一套假依赖，并记下流程实际走了哪几步 */
function fakeDeps(options: {
  check?: CloseCheck | null
  save?: CloseCheck | null
  answers?: CloseChoice[]
} = {}) {
  const trace: string[] = []
  const deps: CloseGuardDeps = {
    ask: vi.fn(async (action: 'check' | 'save') => {
      trace.push(`ask:${action}`)
      // 注意不能用 ??：null 在这里表示「渲染进程没有响应」，是测试特意给的值
      return action in options ? (options[action] as CloseCheck | null) : { dirty: 0 }
    }),
    confirm: vi.fn(async (prompt: ClosePrompt) => {
      trace.push(`prompt:${prompt.kind}`)
      return options.answers?.shift() ?? 'cancel'
    })
  }
  return { deps, trace }
}

describe('关闭窗口前的保存检查', () => {
  it('没有未保存的文件：直接关，不弹任何对话框', async () => {
    const { deps, trace } = fakeDeps({ check: { dirty: 0 } })
    expect(await resolveClose(deps)).toEqual({ close: true, force: false })
    expect(trace).toEqual(['ask:check'])
  })

  it('有未保存的文件，用户点「取消」：留在原地，不去动任何文件', async () => {
    const { deps, trace } = fakeDeps({ check: { dirty: 3 }, answers: ['cancel'] })
    expect(await resolveClose(deps)).toEqual({ close: false })
    expect(trace).toEqual(['ask:check', 'prompt:unsaved'])
  })

  it('有未保存的文件，用户点「不保存」：直接关，不触发保存', async () => {
    const { deps, trace } = fakeDeps({ check: { dirty: 2 }, answers: ['secondary'] })
    expect(await resolveClose(deps)).toEqual({ close: true, force: false })
    expect(trace).toEqual(['ask:check', 'prompt:unsaved'])
  })

  it('用户点「保存并关闭」，全部保存成功：关', async () => {
    const { deps, trace } = fakeDeps({
      check: { dirty: 2 },
      answers: ['primary'],
      save: { dirty: 0 }
    })
    expect(await resolveClose(deps)).toEqual({ close: true, force: false })
    expect(trace).toEqual(['ask:check', 'prompt:unsaved', 'ask:save'])
  })

  it('保存出错：必须再问一次；用户不肯放弃就留在原地，一个字都不丢', async () => {
    const staying = fakeDeps({
      check: { dirty: 1 },
      answers: ['primary', 'cancel'],
      save: { dirty: 1, error: 'EACCES: permission denied' }
    })
    expect(await resolveClose(staying.deps)).toEqual({ close: false })
    expect(staying.trace).toEqual(['ask:check', 'prompt:unsaved', 'ask:save', 'prompt:save-failed'])
    expect(staying.deps.confirm).toHaveBeenLastCalledWith({
      kind: 'save-failed',
      error: 'EACCES: permission denied',
      remaining: 1
    })
  })

  it('保存出错，用户选择不保存：关', async () => {
    const { deps } = fakeDeps({
      check: { dirty: 1 },
      answers: ['primary', 'primary'],
      save: { dirty: 1, error: '磁盘已满' }
    })
    expect(await resolveClose(deps)).toEqual({ close: true, force: false })
  })

  it('保存没有报错、但仍有没保存的文件：同样按「没存全」处理', async () => {
    const { deps, trace } = fakeDeps({
      check: { dirty: 3 },
      answers: ['primary', 'cancel'],
      save: { dirty: 1 }
    })
    expect(await resolveClose(deps)).toEqual({ close: false })
    expect(trace).toContain('prompt:save-failed')
  })

  it('渲染进程没有响应：不能把关着的窗口变成关不掉的窗口，但要先问', async () => {
    const leaving = fakeDeps({ check: null, answers: ['primary'] })
    expect(await resolveClose(leaving.deps)).toEqual({ close: true, force: true })
    expect(leaving.trace).toEqual(['ask:check', 'prompt:unresponsive'])

    const staying = fakeDeps({ check: null, answers: ['cancel'] })
    expect(await resolveClose(staying.deps)).toEqual({ close: false })
  })

  it('保存过程中渲染进程没了响应：拿不准就不关', async () => {
    const { deps, trace } = fakeDeps({ check: { dirty: 1 }, answers: ['primary'], save: null })
    expect(await resolveClose(deps)).toEqual({ close: false })
    expect(trace).toEqual(['ask:check', 'prompt:unsaved', 'ask:save'])
  })

  it('检查时渲染进程报了错但没有未保存的文件：照常关闭', async () => {
    const { deps, trace } = fakeDeps({ check: { dirty: 0, error: '多余的错误' } })
    expect(await resolveClose(deps)).toEqual({ close: true, force: false })
    expect(trace).toEqual(['ask:check'])
  })
})
