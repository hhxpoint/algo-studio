import type { UpdaterAdapter, UpdaterEvents } from './service'

type Handler = (...args: never[]) => void

/**
 * 测试与冒烟共用的假更新器：不联网、不装任何东西，也不会结束进程。
 * 由用例决定什么时候「发现新版本」「下载完成」；到底调用过什么，从 calls 里按顺序读。
 *
 * ipc/update.test.ts 用它验证「先保存检查、后启动安装器」的顺序；
 * 冒烟的关闭守卫探针用它把真实的 update:install 通道走一遍。
 */
export class FakeUpdater implements UpdaterAdapter {
  private readonly handlers = new Map<keyof UpdaterEvents, Handler[]>()
  /** 被调用过的方法名，按先后顺序 */
  readonly calls: string[] = []

  on<K extends keyof UpdaterEvents>(event: K, handler: UpdaterEvents[K]): void {
    const list = this.handlers.get(event) ?? []
    list.push(handler as Handler)
    this.handlers.set(event, list)
  }

  /** 替 electron-updater 发一个事件 */
  emit<K extends keyof UpdaterEvents>(event: K, ...args: Parameters<UpdaterEvents[K]>): void {
    for (const handler of this.handlers.get(event) ?? []) {
      ;(handler as (...values: unknown[]) => void)(...args)
    }
  }

  async check(): Promise<unknown> {
    this.calls.push('check')
    return {}
  }

  async download(): Promise<unknown> {
    this.calls.push('download')
    return {}
  }

  quitAndInstall(): void {
    this.calls.push('quitAndInstall')
  }
}
