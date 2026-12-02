import { app, BrowserWindow, ipcMain } from 'electron'
import type { UpdateStatus } from '../../shared/update'
import { createElectronUpdater } from '../core/update/electron-updater'
import { UpdateService } from '../core/update/service'

let service: UpdateService | null = null

function broadcast(status: UpdateStatus): void {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('update:status', status)
  }
}

export function registerUpdateIpc(): void {
  // 免安装版没有安装目录可更新，提示用户下载新版本覆盖即可
  const portable = Boolean(process.env['PORTABLE_EXECUTABLE_DIR'])
  const disabledByEnv = process.env['ALGO_DISABLE_UPDATE'] === '1'
  const disabled = disabledByEnv || portable
  const allowDev = !app.isPackaged
  service = new UpdateService({
    currentVersion: app.getVersion(),
    adapter: disabled ? null : createElectronUpdater({ dev: allowDev }),
    disabled,
    disabledReason: portable
      ? '免安装版不启用自动更新，请下载新版本覆盖'
      : disabledByEnv
        ? '当前运行环境未启用自动更新'
        : undefined,
    onStatus: broadcast
  })

  ipcMain.handle('update:status', () => service?.getStatus() ?? null)
  ipcMain.handle('update:check', () => service?.check() ?? null)
  ipcMain.handle('update:download', () => service?.download() ?? null)
  ipcMain.handle('update:install', () => service?.install() ?? null)

  // 只在正式安装包里自动检查；开发/冒烟环境不主动打 GitHub
  if (app.isPackaged && !disabled) {
    const timer = setTimeout(() => {
      service?.check()
    }, 8000)
    timer.unref?.()
  }
}
