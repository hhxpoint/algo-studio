import { create } from 'zustand'
import type { SyncSettings, SyncStatus } from '../../../shared/api'

interface SyncState {
  status: SyncStatus | null
  settings: SyncSettings | null
  open: boolean
  busy: boolean
  error: string | null

  init: () => Promise<void>
  setStatus: (status: SyncStatus) => void
  setOpen: (open: boolean) => void
  save: (patch: Partial<SyncSettings> & { token?: string }) => Promise<void>
  syncNow: () => Promise<void>
  test: (patch: Partial<SyncSettings> & { token?: string }) => Promise<string>
}

export const useSync = create<SyncState>((set) => ({
  status: null,
  settings: null,
  open: false,
  busy: false,
  error: null,

  init: async () => {
    try {
      const [status, settings] = await Promise.all([
        window.api.syncStatus(),
        window.api.syncSettings()
      ])
      set({ status, settings })
    } catch (e) {
      set({ error: e instanceof Error ? e.message : String(e) })
    }
    window.api.onSyncStatus((next) => set({ status: next }))
  },

  setStatus: (status) => set({ status }),
  setOpen: (open) => set({ open, error: null }),

  save: async (patch) => {
    set({ busy: true, error: null })
    try {
      const settings = await window.api.syncSave(patch)
      const status = await window.api.syncStatus()
      set({ settings, status, busy: false, open: false })
    } catch (e) {
      set({ busy: false, error: e instanceof Error ? e.message : String(e) })
    }
  },

  syncNow: async () => {
    set({ busy: true, error: null })
    try {
      const status = await window.api.syncNow()
      set({ status, busy: false })
    } catch (e) {
      set({ busy: false, error: e instanceof Error ? e.message : String(e) })
    }
  },

  test: async (patch) => {
    set({ busy: true, error: null })
    try {
      const result = await window.api.syncTest(patch)
      set({ busy: false })
      return `${result.login}${result.private ? '（私有）' : '（公开）'}`
    } catch (e) {
      set({ busy: false, error: e instanceof Error ? e.message : String(e) })
      throw e
    }
  }
}))
