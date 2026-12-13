import { app, BrowserWindow } from 'electron'
import type { IpcMainInvokeEvent } from 'electron'
import type { UpdateStatus } from '../../shared/update'
import { createElectronUpdater } from '../core/update/electron-updater'
import { UpdateService, type UpdaterAdapter } from '../core/update/service'
import { handle } from './guard'

let service: UpdateService | null = null

export interface UpdateIpcOptions {
  /**
   * 「重启并安装」之前的保存检查（ipc/lifecycle.ts 的 approveQuit）。
   * 返回 false 表示用户取消了安装：没保存的修改留在编辑器里，什么都不发生。
   */
  beforeInstall?: (event: IpcMainInvokeEvent) => Promise<boolean>
  /** 替换真实的 electron-updater。只有测试会传 */
  adapter?: UpdaterAdapter | null
}

function broadcast(status: UpdateStatus): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('update:status', status)
  }
}

export function registerUpdateIpc(options: UpdateIpcOptions = {}): void {
  // 免安装版没有安装目录可更新，提示用户下载新版本覆盖即可
  const portable = Boolean(process.env['PORTABLE_EXECUTABLE_DIR'])
  const disabledByEnv = process.env['ALGO_DISABLE_UPDATE'] === '1'
  const disabled = disabledByEnv || portable
  const allowDev = !app.isPackaged
  service = new UpdateService({
    currentVersion: app.getVersion(),
    adapter: disabled ? null : (options.adapter ?? createElectronUpdater({ dev: allowDev })),
    disabled,
    disabledReason: portable
      ? '免安装版不启用自动更新，请下载新版本覆盖'
      : disabledByEnv
        ? '当前运行环境未启用自动更新'
        : undefined,
    onStatus: broadcast
  })

  handle('update:status', () => service?.getStatus() ?? null)
  handle('update:check', () => service?.check() ?? null)
  handle('update:download', () => service?.download() ?? null)
  handle('update:install', async (event) => {
    if (!service) return null
    // 没有已下载的更新：不问也不装——没东西要装，就不该为它弹「要不要保存」
    if (service.getStatus().state !== 'downloaded') return service.getStatus()
    // 安装器一旦启动，几秒内就会自行结束本程序：没保存的修改必须在启动它之前问清楚。
    // 这件事不能留给关窗守卫——它面对的是 taskkill，不是 close 事件。
    const approved = (await options.beforeInstall?.(event)) ?? true
    return approved ? service.install() : service.getStatus()
  })

  // 只在正式安装包里自动检查；开发/冒烟环境不主动打 GitHub
  if (app.isPackaged && !disabled) {
    const timer = setTimeout(() => {
      service?.check()
    }, 8000)
    timer.unref?.()
  }
}
