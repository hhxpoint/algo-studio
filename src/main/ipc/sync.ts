import { ipcMain } from 'electron'
import { getSettings, getStatus, saveSettings, syncNow, testConnection } from '../core/sync/service'

export function registerSyncIpc(): void {
  ipcMain.handle('sync:settings', () => getSettings())
  ipcMain.handle('sync:status', () => getStatus())
  ipcMain.handle('sync:save', async (_event, patch: Record<string, unknown>) =>
    saveSettings(patch as never)
  )
  ipcMain.handle('sync:now', async () => syncNow())
  ipcMain.handle('sync:test', async (_event, patch: Record<string, unknown>) =>
    testConnection(patch as never)
  )
}
