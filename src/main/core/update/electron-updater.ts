import { autoUpdater } from 'electron-updater'
import type { UpdaterAdapter } from './service'

/**
 * electron-updater 的薄适配层。autoDownload 关掉：先让用户看到版本和说明，
 * 再决定要不要下载，避免在用户不知情时占带宽。
 */
export function createElectronUpdater(options: { dev: boolean }): UpdaterAdapter {
  autoUpdater.autoDownload = false
  autoUpdater.autoInstallOnAppQuit = false
  autoUpdater.allowPrerelease = false
  autoUpdater.allowDowngrade = false
  autoUpdater.forceDevUpdateConfig = options.dev
  autoUpdater.logger = console
  autoUpdater.setFeedURL({
    provider: 'github',
    owner: 'hhxpoint',
    repo: 'algo-studio'
  } as never)

  return {
    on: (event, handler) => {
      autoUpdater.on(event, handler as never)
    },
    check: async () => {
      await autoUpdater.checkForUpdates()
    },
    download: async () => {
      await autoUpdater.downloadUpdate()
    },
    quitAndInstall: () => {
      autoUpdater.quitAndInstall(true, true)
    }
  }
}
