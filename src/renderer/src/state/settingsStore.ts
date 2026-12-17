import { create } from 'zustand'

export interface EditorSettings {
  /** 编辑器正文字号（11–24） */
  fontSize: number
  /** 制表符宽度（2 / 4 / 8） */
  tabSize: number
  /** 自动换行 */
  wordWrap: boolean
  /** 显示小地图（40 行以上的文件才实际渲染） */
  minimap: boolean
  /** 连字（JetBrains Mono / Cascadia Code 的箭头、=> 之类的合字） */
  ligatures: boolean
}

export const EDITOR_DEFAULTS: EditorSettings = {
  fontSize: 14,
  tabSize: 4,
  wordWrap: false,
  minimap: true,
  ligatures: true
}

export const FONT_MIN = 11
export const FONT_MAX = 24
export const EDITOR_TAB_SIZES = [2, 4, 8]

const STORAGE_KEY = 'algo.editor.v1'

function clampFontSize(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return EDITOR_DEFAULTS.fontSize
  return Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(value)))
}

function sanitize(raw: unknown): EditorSettings {
  const next = { ...EDITOR_DEFAULTS }
  if (!raw || typeof raw !== 'object') return next
  const input = raw as Record<string, unknown>
  if ('fontSize' in input) next.fontSize = clampFontSize(input.fontSize)
  if (
    'tabSize' in input &&
    EDITOR_TAB_SIZES.includes(input.tabSize as number)
  ) {
    next.tabSize = input.tabSize as number
  }
  if ('wordWrap' in input) next.wordWrap = input.wordWrap === true
  if ('minimap' in input) next.minimap = input.minimap === true
  if ('ligatures' in input) next.ligatures = input.ligatures === true
  return next
}

function load(): EditorSettings {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) return { ...EDITOR_DEFAULTS }
    return sanitize(JSON.parse(raw) as unknown)
  } catch {
    return { ...EDITOR_DEFAULTS }
  }
}

function persist(editor: EditorSettings): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(editor))
  } catch {
    // localStorage 不可用（隐私模式等）只影响下次启动
  }
}

/** 重新从 localStorage 读取（测试与诊断用） */
export function loadEditorSettings(): EditorSettings {
  return load()
}

interface SettingsState {
  editor: EditorSettings
  setEditor: (patch: Partial<EditorSettings>) => void
  resetEditor: () => void
}

/** 应用设置：编辑器相关项持久化到 localStorage，改动即时生效 */
export const useSettings = create<SettingsState>((set, get) => ({
  editor: load(),
  setEditor: (patch) => {
    const editor = sanitize({ ...get().editor, ...patch })
    set({ editor })
    persist(editor)
  },
  resetEditor: () => {
    const editor = { ...EDITOR_DEFAULTS }
    set({ editor })
    persist(editor)
  }
}))
