import type { IpcMainInvokeEvent } from 'electron'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { UpdateStatus } from '../../shared/update'
import { registerAppPage } from '../core/app-page'
import { FakeUpdater } from '../core/update/fake-updater'
import { registerUpdateIpc, type UpdateIpcOptions } from './update'

/**
 * 「重启并安装」的 IPC 接线：安装器必须在保存检查通过之后才启动。
 * 这个顺序一旦接反，没保存的修改会在用户毫无察觉时被安装器的 taskkill 带走。
 */

const { registered } = vi.hoisted(() => ({
  registered: new Map<string, (...args: unknown[]) => unknown>()
}))

vi.mock('electron', () => ({
  app: { isPackaged: false, getVersion: () => '0.3.0' },
  BrowserWindow: { getAllWindows: () => [] },
  ipcMain: {
    handle: (channel: string, listener: (...args: unknown[]) => unknown) => {
      registered.set(channel, listener)
    },
    on: vi.fn()
  }
}))

// 真实的 electron-updater 在 import 时就会去碰 electron.app：整个模块换掉，适配器由用例传入
vi.mock('../core/update/electron-updater', () => ({ createElectronUpdater: vi.fn() }))

const APP = 'file:///C:/Apps/Algo Studio/resources/app.asar/out/renderer/index.html'

type InstallHandler = (event: IpcMainInvokeEvent) => Promise<UpdateStatus | null>

function fakeEvent(): IpcMainInvokeEvent {
  return {
    senderFrame: { url: APP, frameTreeNodeId: 1 },
    sender: { isDestroyed: () => false, mainFrame: { frameTreeNodeId: 1 } }
  } as unknown as IpcMainInvokeEvent
}

/** 注册 IPC，并让假更新器报「有一个版本已经下载好了」 */
function downloaded(options: UpdateIpcOptions = {}): { updater: FakeUpdater; install: InstallHandler } {
  const updater = new FakeUpdater()
  registerUpdateIpc({ adapter: updater, ...options })
  updater.emit('update-downloaded', { version: '9.9.9' })
  return { updater, install: registered.get('update:install') as InstallHandler }
}

beforeEach(() => {
  registered.clear()
  registerAppPage(APP)
})

describe('安装更新之前先过保存检查', () => {
  it('用户在保存检查里点了「取消」：不启动安装器，状态停在「已下载」', async () => {
    const beforeInstall = vi.fn(async () => false)
    const { updater, install } = downloaded({ beforeInstall })
    const status = await install(fakeEvent())
    expect(updater.calls).toEqual([])
    expect(status?.state).toBe('downloaded')
  })

  it('检查通过才启动安装器，而且顺序不能反', async () => {
    const order: string[] = []
    const { updater, install } = downloaded({
      beforeInstall: async () => {
        order.push('保存检查')
        return true
      }
    })
    await install(fakeEvent())
    expect(order).toEqual(['保存检查'])
    expect(updater.calls).toEqual(['quitAndInstall'])
  })

  it('没有接保存检查（比如别的调用方）：照常安装', async () => {
    const { updater, install } = downloaded()
    const status = await install(fakeEvent())
    expect(updater.calls).toEqual(['quitAndInstall'])
    expect(status?.message).toContain('正在重启并安装更新')
  })

  it('还没有下载好的更新：不问、不装——没东西要装，就不该为它弹「要不要保存」', async () => {
    const beforeInstall = vi.fn(async () => true)
    const updater = new FakeUpdater()
    registerUpdateIpc({ adapter: updater, beforeInstall })
    const install = registered.get('update:install') as InstallHandler
    const status = await install(fakeEvent())
    expect(beforeInstall).not.toHaveBeenCalled()
    expect(updater.calls).toEqual([])
    expect(status?.state).toBe('idle')
  })

  it('保存检查自己抛了错：当作没通过，不启动安装器', async () => {
    const { updater, install } = downloaded({
      beforeInstall: async () => {
        throw new Error('对话框打不开')
      }
    })
    await expect(install(fakeEvent())).rejects.toThrow('对话框打不开')
    expect(updater.calls).toEqual([])
  })
})
