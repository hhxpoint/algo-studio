import { create } from 'zustand'
import type { UpdateStatus } from '../../../shared/update'

interface UpdateStore {
  status: UpdateStatus | null
  open: boolean
  busy: boolean
  error: string | null

  init: () => Promise<void>
  refresh: () => Promise<void>
  check: () => Promise<void>
  download: () => Promise<void>
  install: () => Promise<void>
  setOpen: (open: boolean) => void
}

let listening = false

export const useUpdate = create<UpdateStore>((set) => ({
  status: null,
  open: false,
  busy: false,
  error: null,

  init: async () => {
    if (!listening) {
      listening = true
      window.api.onUpdateStatus((status) => set({ status }))
    }
    try {
      const status = await window.api.updateStatus()
      set({ status, error: null })
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) })
    }
  },

  refresh: async () => {
    try {
      const status = await window.api.updateStatus()
      set({ status, error: null })
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) })
    }
  },

  check: async () => {
    set({ busy: true })
    try {
      const status = await window.api.updateCheck()
      if (status) set({ status, error: null })
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) })
    } finally {
      set({ busy: false })
    }
  },

  download: async () => {
    set({ busy: true })
    try {
      const status = await window.api.updateDownload()
      if (status) set({ status, error: null })
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) })
    } finally {
      set({ busy: false })
    }
  },

  install: async () => {
    set({ busy: true })
    try {
      const status = await window.api.updateInstall()
      if (status) set({ status, error: null })
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) })
    } finally {
      set({ busy: false })
    }
  },

  setOpen: (open) => set({ open })
}))
