import { describe, expect, it } from 'vitest'
import {
  buildMonacoTheme,
  contrastText,
  effectiveAccent,
  loadUiPrefs,
  monacoThemeId,
  RUN_MIN,
  saveUiPrefs,
  SIDEBAR_MAX,
  THEMES,
  THEME_MAP
} from './themes'

describe('主题调色板', () => {
  it('主题 id 唯一，必需颜色齐全', () => {
    expect(new Set(THEMES.map((theme) => theme.id)).size).toBe(THEMES.length)
    for (const theme of THEMES) {
      const p = theme.palette
      for (const key of ['bg', 'bgElevated', 'border', 'text', 'accent', 'green', 'red'] as const) {
        expect(p[key], `${theme.id}.${key}`).toMatch(/^#[0-9a-f]{6}$/i)
      }
      expect(p.syntax.keyword).toMatch(/^#[0-9a-f]{6}$/i)
      expect(theme.dark).toBeTypeOf('boolean')
    }
  })

  it('强调色覆盖只影响强调色，不改变主题 id', () => {
    expect(effectiveAccent('midnight', null)).toBe(THEME_MAP.midnight.palette.accent)
    expect(effectiveAccent('dawn', '#2ac3de')).toBe('#2ac3de')
    expect(effectiveAccent('dawn', '不是颜色')).toBe(THEME_MAP.dawn.palette.accent)
  })

  it('自定义强调色有可读的前景色', () => {
    expect(contrastText('#f6c177')).toBe('#101318')
    expect(contrastText('#3b6fd4')).toBe('#ffffff')
  })

  it('Monaco 主题与界面底色一致', () => {
    for (const theme of THEMES) {
      const monaco = buildMonacoTheme(theme.id, null)
      expect(monaco.colors['editor.background']).toBe(theme.palette.bg)
      expect(monaco.colors['editor.foreground']).toBe(theme.palette.text)
      expect(monaco.rules.some((rule) => rule.token === 'keyword')).toBe(true)
      expect(monaco.rules.some((rule) => rule.token === 'string')).toBe(true)
      expect(monaco.base).toBe(theme.dark ? 'vs-dark' : 'vs')
    }
  })

  it('主题名带强调色，换色时 Monaco 能重绘', () => {
    expect(monacoThemeId('midnight', null)).toBe('algo-midnight-auto')
    expect(monacoThemeId('midnight', '#7AA2F7')).toBe('algo-midnight-7aa2f7')
  })

  it('持久化后读取会校验主题并钳制尺寸', () => {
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
    Object.defineProperty(globalThis, 'localStorage', {
      value: fake,
      configurable: true
    })
    try {
      saveUiPrefs({
        themeId: 'dawn',
        accent: '#2AC3DE',
        sidebarWidth: 9999,
        runHeight: 10
      })
      const loaded = loadUiPrefs()
      expect(loaded.themeId).toBe('dawn')
      expect(loaded.accent).toBe('#2ac3de')
      expect(loaded.sidebarWidth).toBe(SIDEBAR_MAX)
      expect(loaded.runHeight).toBe(RUN_MIN)
    } finally {
      if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor)
      else delete (globalThis as { localStorage?: unknown }).localStorage
    }
  })
})
