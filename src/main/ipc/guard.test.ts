import type { IpcMainInvokeEvent } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 用假的 ipcMain 截下 guard 注册进去的包装函数，直接调用它们。
 * 冒烟测试里所有调用都来自我们自己的页面，走不到「拒绝」那条路；这条路只能在这里验证。
 */
const registered = new Map<string, (...args: unknown[]) => unknown>()

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, listener: (...args: unknown[]) => unknown) => {
      registered.set(`handle:${channel}`, listener)
    },
    on: (channel: string, listener: (...args: unknown[]) => void) => {
      registered.set(`on:${channel}`, listener)
    }
  }
}))

const APP = 'file:///C:/Apps/Algo Studio/resources/app.asar/out/renderer/index.html'

/** 伪造一个 IPC 事件：page 是来源页面的地址，frameId 与 mainFrameId 不相等时代表子框架 */
function fakeEvent(page: string | null, frameId = 1, mainFrameId = 1): IpcMainInvokeEvent {
  return {
    senderFrame: page === null ? null : { url: page, frameTreeNodeId: frameId },
    sender: { isDestroyed: () => false, mainFrame: { frameTreeNodeId: mainFrameId } }
  } as unknown as IpcMainInvokeEvent
}

beforeEach(() => {
  registered.clear()
  registerAppPage(APP)
})

// 「还没登记入口页面时谁都不信」由 app-page.test.ts 里的 isTrustedSender 覆盖，
// 这里不再重复：入口页面一旦登记没有办法撤销，模拟不出来。
import { registerAppPage } from '../core/app-page'
import { handle, on } from './guard'

describe('IPC 守卫', () => {
  it('handle 注册的是包装函数，不是直接把监听器交给 ipcMain', () => {
    const listener = vi.fn(() => 'ok')
    handle('test:channel', listener)
    const wrapped = registered.get('handle:test:channel')
    expect(wrapped).toBeDefined()
    expect(wrapped).not.toBe(listener)
  })

  it('来自我们自己页面的主框架：放行，参数原样转交，返回值原样带回', async () => {
    const listener = vi.fn((_event: IpcMainInvokeEvent, a: string, b: number) => `${a}${b}`)
    handle<[string, number], string>('test:channel', listener)
    const wrapped = registered.get('handle:test:channel')!
    await expect(wrapped(fakeEvent(APP), 'x', 1)).resolves.toBe('x1')
    await expect(wrapped(fakeEvent(`${APP}#/hash`), 'y', 2)).resolves.toBe('y2')
  })

  it('外站页面发来的请求被拒绝，监听器根本不会被调用', async () => {
    const listener = vi.fn(() => 'should not run')
    handle('workspace:write', listener)
    const wrapped = registered.get('handle:workspace:write')!
    await expect(wrapped(fakeEvent('https://evil.example/'), 'C:/x.cpp', 'rm -rf')).rejects.toThrow(
      '不允许的调用来源'
    )
    expect(listener).not.toHaveBeenCalled()
  })

  it('长得像我们页面的地址不算数：必须协议、主机、路径都对上', async () => {
    const listener = vi.fn(() => 'nope')
    handle('runner:run', listener)
    const wrapped = registered.get('handle:runner:run')!
    for (const page of [
      'file:///C:/work/solutions/index.html',
      'https://evil.example/?u=' + encodeURIComponent(APP)
    ]) {
      await expect(wrapped(fakeEvent(page))).rejects.toThrow('不允许的调用来源')
    }
    expect(listener).not.toHaveBeenCalled()
  })

  it('我们自己页面里的子框架不被信任', async () => {
    handle('workspace:read', vi.fn())
    const wrapped = registered.get('handle:workspace:read')!
    await expect(wrapped(fakeEvent(APP, 7, 1))).rejects.toThrow('不允许的调用来源')
  })

  it('来源框架已经销毁时不被信任', async () => {
    handle('workspace:read', vi.fn())
    const wrapped = registered.get('handle:workspace:read')!
    await expect(wrapped(fakeEvent(null))).rejects.toThrow('不允许的调用来源')
  })

  it('on 注册的消息监听：来路不明的消息直接丢弃', () => {
    const listener = vi.fn()
    on('ui:close-reply', listener)
    const wrapped = registered.get('on:ui:close-reply')!
    wrapped(fakeEvent('https://evil.example/'), 1, true)
    expect(listener).not.toHaveBeenCalled()
    wrapped(fakeEvent(APP), 1, true)
    expect(listener).toHaveBeenCalledTimes(1)
  })
})
