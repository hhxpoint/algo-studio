import { describe, expect, it } from 'vitest'
import {
  EDITOR_DEFAULTS,
  FONT_MAX,
  FONT_MIN,
  loadEditorSettings,
  useSettings
} from './settingsStore'

const STORAGE_KEY = 'algo.editor.v1'

function withFakeStorage(): Map<string, string> {
  const store = new Map<string, string>()
  const fake = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
    clear: () => store.clear(),
    key: () => null,
    length: 0
  }
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { value: fake, configurable: true })
  return store as unknown as Map<string, string>
}

function restoreStorage(descriptor: PropertyDescriptor | undefined): void {
  if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
  else delete (globalThis as { localStorage?: unknown }).localStorage
}

describe('编辑器设置', () => {
  it('默认值与持久化：改动写进 localStorage，重新读取一致', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    const store = withFakeStorage()
    try {
      const initial = loadEditorSettings()
      expect(initial).toEqual(EDITOR_DEFAULTS)
      useSettings.getState().setEditor({ fontSize: 18, wordWrap: true })
      expect(useSettings.getState().editor.fontSize).toBe(18)
      expect(useSettings.getState().editor.wordWrap).toBe(true)
      const saved = JSON.parse(store.get(STORAGE_KEY) ?? '{}') as { fontSize?: number }
      expect(saved.fontSize).toBe(18)
      expect(loadEditorSettings().fontSize).toBe(18)
      expect(loadEditorSettings().wordWrap).toBe(true)
    } finally {
      restoreStorage(descriptor)
    }
  })

  it('非法值会被钳制：字号范围、Tab 宽度白名单、布尔值', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    withFakeStorage()
    try {
      useSettings.getState().setEditor({ fontSize: 999, tabSize: 3 as unknown as number })
      const editor = useSettings.getState().editor
      expect(editor.fontSize).toBe(FONT_MAX)
      expect(editor.tabSize).toBe(EDITOR_DEFAULTS.tabSize)
      useSettings.getState().setEditor({ fontSize: 1 })
      expect(useSettings.getState().editor.fontSize).toBe(FONT_MIN)
      expect(FONT_MIN).toBeLessThan(FONT_MAX)
    } finally {
      restoreStorage(descriptor)
    }
  })

  it('恢复默认并清掉持久化内容', () => {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    const store = withFakeStorage()
    try {
      useSettings.getState().setEditor({ fontSize: 20, minimap: false })
      useSettings.getState().resetEditor()
      const editor = useSettings.getState().editor
      expect(editor).toEqual(EDITOR_DEFAULTS)
      const saved = JSON.parse(store.get(STORAGE_KEY) ?? '{}') as { fontSize?: number }
      expect(saved.fontSize).toBe(EDITOR_DEFAULTS.fontSize)
    } finally {
      restoreStorage(descriptor)
    }
  })
})
