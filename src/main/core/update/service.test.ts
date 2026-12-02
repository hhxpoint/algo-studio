import { describe, expect, it, vi } from 'vitest'
import type { UpdaterAdapter, UpdaterEvents } from './service'
import type { UpdateStatus } from '../../../shared/update'
import { UpdateService } from './service'

class FakeUpdater implements UpdaterAdapter {
  handlers = new Map<keyof UpdaterEvents, Array<(...args: never[]) => void>>()
  check = vi.fn(async () => ({}))
  download = vi.fn(async () => ({}))
  quitAndInstall = vi.fn()

  on<K extends keyof UpdaterEvents>(event: K, handler: UpdaterEvents[K]): void {
    const list = this.handlers.get(event) ?? []
    list.push(handler as (...args: never[]) => void)
    this.handlers.set(event, list)
  }

  emit<K extends keyof UpdaterEvents>(event: K, ...args: Parameters<UpdaterEvents[K]>): void {
    for (const handler of this.handlers.get(event) ?? []) {
      ;(handler as (...values: unknown[]) => void)(...args)
    }
  }
}

function service(adapter: FakeUpdater, onStatus: (status: UpdateStatus) => void = vi.fn()): UpdateService {
  return new UpdateService({
    currentVersion: '0.1.0',
    adapter,
    onStatus
  })
}

describe('UpdateService 状态机', () => {
  it('check -> available -> download -> downloaded -> install', () => {
    const adapter = new FakeUpdater()
    const statuses: string[] = []
    const svc = service(adapter, (status) => statuses.push(status.state))

    expect(svc.getStatus().state).toBe('idle')
    svc.check()
    expect(adapter.check).toHaveBeenCalledOnce()
    expect(svc.getStatus().state).toBe('checking')

    adapter.emit('update-available', { version: '0.2.0', releaseNotes: '# 新版本\n修复若干问题' })
    expect(svc.getStatus()).toMatchObject({
      state: 'available',
      version: '0.2.0',
      message: '发现新版本 v0.2.0'
    })
    expect(svc.getStatus().notes).toContain('新版本')

    svc.download()
    expect(adapter.download).toHaveBeenCalledOnce()
    adapter.emit('download-progress', { percent: 42.4 })
    expect(svc.getStatus()).toMatchObject({ state: 'downloading', percent: 42 })

    adapter.emit('update-downloaded', { version: '0.2.0' })
    expect(svc.getStatus().state).toBe('downloaded')
    svc.install()
    expect(adapter.quitAndInstall).toHaveBeenCalledOnce()
    expect(statuses).toEqual([
      'checking',
      'available',
      'downloading',
      'downloading',
      'downloaded',
      'downloaded'
    ])
  })

  it('下载完成后再次检查不会覆盖已下载状态', () => {
    const adapter = new FakeUpdater()
    const svc = service(adapter)
    svc.check()
    adapter.emit('update-available', { version: '0.2.0' })
    svc.download()
    adapter.emit('update-downloaded', { version: '0.2.0' })
    expect(svc.getStatus().state).toBe('downloaded')

    svc.check()
    expect(adapter.check).toHaveBeenCalledOnce()
    expect(svc.getStatus().state).toBe('downloaded')
  })

  it('没有新版本时回到 idle 并记录时间', () => {
    const adapter = new FakeUpdater()
    const svc = service(adapter)
    svc.check()
    adapter.emit('update-not-available', { version: '0.1.0' })
    expect(svc.getStatus().state).toBe('idle')
    expect(svc.getStatus().message).toBe('已是最新版本')
    expect(svc.getStatus().lastCheckedAt).toBeTruthy()
  })

  it('错误变成 error 状态，不把异常抛出去', async () => {
    const adapter = new FakeUpdater()
    adapter.check.mockRejectedValueOnce(new Error('HTTP 403'))
    const svc = service(adapter)
    svc.check()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(svc.getStatus().state).toBe('error')
    expect(svc.getStatus().message).toContain('HTTP 403')
  })

  it('多行 HTTP 错误只留第一行，headers/stack 不进界面', async () => {
    const adapter = new FakeUpdater()
    adapter.check.mockRejectedValueOnce(
      new Error('HttpError: 404\nHeaders: {"x": 1}\n    at doCheck (file.js:1:1)')
    )
    const svc = service(adapter)
    svc.check()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(svc.getStatus().state).toBe('error')
    expect(svc.getStatus().message).toContain('HttpError: 404')
    expect(svc.getStatus().message).not.toContain('Headers')
    expect(svc.getStatus().message).not.toContain('doCheck')
  })

  it('disabled 时任何操作都不碰 adapter', () => {
    const adapter = new FakeUpdater()
    const svc = new UpdateService({
      currentVersion: '0.1.0',
      adapter,
      disabled: true,
      disabledReason: '测试环境'
    })
    svc.check()
    svc.download()
    svc.install()
    expect(adapter.check).not.toHaveBeenCalled()
    expect(svc.getStatus().state).toBe('disabled')
    expect(svc.getStatus().message).toBe('测试环境')
  })
})
