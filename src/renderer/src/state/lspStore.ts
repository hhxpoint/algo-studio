import { create } from 'zustand'
import type { LspLanguage, LspSettings, LspStatus } from '../../../shared/lsp'

interface LspStore {
  statuses: LspStatus[]
  settings: LspSettings | null
  open: boolean
  busy: boolean
  error: string | null

  init: () => Promise<void>
  refresh: (force?: boolean) => Promise<void>
  loadSettings: () => Promise<void>
  save: (patch: Partial<LspSettings>) => Promise<void>
  restart: (language?: LspLanguage) => Promise<void>
  setOpen: (open: boolean) => void
}

let listening = false

export const useLsp = create<LspStore>((set, get) => ({
  statuses: [],
  settings: null,
  open: false,
  busy: false,
  error: null,

  init: async () => {
    if (!listening) {
      listening = true
      window.api.onLspStatus((statuses) => set({ statuses }))
    }
    await Promise.all([get().refresh(), get().loadSettings()])
  },

  refresh: async (force) => {
    try {
      const statuses = await window.api.lspStatus(force)
      set({ statuses, error: null })
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) })
    }
  },

  loadSettings: async () => {
    try {
      const settings = await window.api.lspSettings()
      set({ settings, error: null })
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) })
    }
  },

  save: async (patch) => {
    set({ busy: true })
    try {
      const settings = await window.api.lspSave(patch)
      const statuses = await window.api.lspStatus()
      set({ settings, statuses, error: null })
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) })
    } finally {
      set({ busy: false })
    }
  },

  restart: async (language) => {
    set({ busy: true })
    try {
      const statuses = await window.api.lspRestart(language)
      set({ statuses, error: null })
    } catch (err) {
      set({ error: err instanceof Error ? err.message : String(err) })
    } finally {
      set({ busy: false })
    }
  },

  setOpen: (open) => set({ open })
}))
