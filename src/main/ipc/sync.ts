import { getSettings, getStatus, saveSettings, syncNow, testConnection } from '../core/sync/service'
import { handle } from './guard'

export function registerSyncIpc(): void {
  handle('sync:settings', () => getSettings())
  handle('sync:status', () => getStatus())
  handle('sync:save', async (_event, patch: Record<string, unknown>) => saveSettings(patch as never))
  handle('sync:now', async () => syncNow())
  handle('sync:test', async (_event, patch: Record<string, unknown>) => testConnection(patch as never))
}
