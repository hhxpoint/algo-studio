import type { IpcMainEvent, IpcMainInvokeEvent } from 'electron'
import { ipcMain } from 'electron'
import { isTrustedSender, type SenderView } from '../core/app-page'

/**
 * 渲染进程不可信：题面来自外站，经 Markdown 渲染进 DOM。
 * 主进程的每一道 IPC 都只应该响应「我们自己那一页、主框架」发来的请求；
 * 否则只要渲染进程被带偏一次，读写文件、运行程序这些能力就全给了别人。
 *
 * 各 IPC 模块一律用这里的 handle / on 注册，不要直接碰 ipcMain。
 */

function viewOf(event: IpcMainEvent | IpcMainInvokeEvent): SenderView {
  const frame = event.senderFrame
  try {
    // 按帧树节点 id 比较，不依赖两个属性返回的是不是同一个对象
    const isMainFrame =
      frame !== null &&
      !event.sender.isDestroyed() &&
      frame.frameTreeNodeId === event.sender.mainFrame.frameTreeNodeId
    return {
      url: frame?.url ?? '',
      isMainFrame,
      alive: frame !== null && !event.sender.isDestroyed()
    }
  } catch {
    // 页面正在销毁时访问这些属性会抛错；拿不准就当作不可信
    return { url: '', isMainFrame: false, alive: false }
  }
}

export function isTrustedCaller(event: IpcMainEvent | IpcMainInvokeEvent): boolean {
  return isTrustedSender(viewOf(event))
}

function describeCaller(event: IpcMainEvent | IpcMainInvokeEvent): string {
  const view = viewOf(event)
  return `来源=${view.url || '(未知)'} 主框架=${view.isMainFrame} 存活=${view.alive}`
}

/**
 * ipcMain.handle 的受控版本：来路不明的请求直接拒绝，并留下日志。
 * 包装函数恒为 async：被拒绝时渲染进程拿到的是「invoke 的 Promise 被 reject」，与正常路径一致。
 */
export function handle<Args extends unknown[], Result>(
  channel: string,
  listener: (event: IpcMainInvokeEvent, ...args: Args) => Result
): void {
  ipcMain.handle(channel, async (event, ...args: unknown[]) => {
    if (!isTrustedCaller(event)) {
      console.error(`[ipc] 拒绝了来路不明的请求: ${channel}（${describeCaller(event)}）`)
      throw new Error('不允许的调用来源')
    }
    return listener(event, ...(args as Args))
  })
}

/** ipcMain.on 的受控版本：来路不明的消息直接丢弃 */
export function on<Args extends unknown[]>(
  channel: string,
  listener: (event: IpcMainEvent, ...args: Args) => void
): void {
  ipcMain.on(channel, (event, ...args: unknown[]) => {
    if (!isTrustedCaller(event)) {
      console.error(`[ipc] 丢弃了来路不明的消息: ${channel}（${describeCaller(event)}）`)
      return
    }
    listener(event, ...(args as Args))
  })
}
