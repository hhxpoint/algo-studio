import { create } from 'zustand'
import {
  applyThemeToDocument,
  DEFAULT_LAYOUT,
  loadUiPrefs,
  normalizeAccent,
  saveUiPrefs,
  type ThemeId,
  type UiPrefs
} from '../theme/themes'

interface UiState extends UiPrefs {
  setTheme: (themeId: ThemeId) => void
  setAccent: (accent: string | null) => void
  setSidebarWidth: (width: number) => void
  setRunHeight: (height: number) => void
  resetLayout: () => void
}

const initial = loadUiPrefs()
applyThemeToDocument(initial.themeId, initial.accent)

let persistTimer: ReturnType<typeof setTimeout> | null = null

function snapshot(state: UiState): UiPrefs {
  return {
    themeId: state.themeId,
    accent: state.accent,
    sidebarWidth: state.sidebarWidth,
    runHeight: state.runHeight
  }
}

/** 拖拽时每帧都写 localStorage 没必要，停手后再落盘 */
function schedulePersist(state: UiState): void {
  if (persistTimer) clearTimeout(persistTimer)
  persistTimer = setTimeout(() => {
    persistTimer = null
    saveUiPrefs(snapshot(state))
  }, 180)
}

export const useUi = create<UiState>((set, get) => ({
  ...initial,

  setTheme: (themeId) => {
    set({ themeId })
    applyThemeToDocument(themeId, get().accent)
    saveUiPrefs(snapshot(get()))
  },

  setAccent: (accent) => {
    const normalized = normalizeAccent(accent)
    set({ accent: normalized })
    applyThemeToDocument(get().themeId, normalized)
    saveUiPrefs(snapshot(get()))
  },

  setSidebarWidth: (sidebarWidth) => {
    set({ sidebarWidth })
    schedulePersist(get())
  },

  setRunHeight: (runHeight) => {
    set({ runHeight })
    schedulePersist(get())
  },

  resetLayout: () => {
    set(DEFAULT_LAYOUT)
    saveUiPrefs(snapshot(get()))
  }
}))
