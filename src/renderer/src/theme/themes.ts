/**
 * 主题与强调色。
 *
 * 一份调色板同时喂给 CSS 变量和 Monaco：切换主题时界面与代码高亮一起变，
 * 不要出现「外面换了、编辑器还是旧配色」的割裂感。
 *
 * 视觉基调：暖色、柔和、有纵深的「纸与灯」质感。
 * - canvas 是应用最底层的背景（窗格之间的留白），比编辑器底色更沉一点；
 * - bg 是编辑器正文区；bgElevated 是侧栏 / 运行面板 / 浮层的卡片面；
 * - 暖色强调色都偏蜂蜜 / 陶土 / 鼠尾草，避免高饱和冷蓝的机械感。
 */

export interface SyntaxPalette {
  keyword: string
  string: string
  number: string
  comment: string
  function: string
  type: string
  variable: string
  constant: string
  operator: string
  tag: string
  attribute: string
}

export interface ThemePalette {
  /** 窗格之间的应用底色（窗口标题栏、状态栏也用它） */
  canvas: string
  bg: string
  bgElevated: string
  bgHover: string
  bgActive: string
  border: string
  text: string
  textStrong: string
  textDim: string
  textFaint: string
  accent: string
  green: string
  red: string
  yellow: string
  treeDir: string
  emptyTitle: string
  overlay: string
  shadow: string
  scrollbar: string
  scrollbarHover: string
  toastBg: string
  toastBorder: string
  diffBg: string
  diffBorder: string
  diffText: string
  successBg: string
  successBorder: string
  syntax: SyntaxPalette
}

export type ThemeId = 'midnight' | 'graphite' | 'nord' | 'rose' | 'dawn'

export interface ThemePreset {
  id: ThemeId
  name: string
  description: string
  dark: boolean
  palette: ThemePalette
}

export const THEMES: ThemePreset[] = [
  {
    id: 'midnight',
    name: '暖夜',
    description: '深烘咖啡底色与蜂蜜琥珀，柔和默认',
    dark: true,
    palette: {
      canvas: '#171310',
      bg: '#1c1714',
      bgElevated: '#241e19',
      bgHover: '#2d251f',
      bgActive: '#3a2f27',
      border: '#3a2f25',
      text: '#e9dfd2',
      textStrong: '#fff8ef',
      textDim: '#b5a695',
      textFaint: '#85786b',
      accent: '#e7b27c',
      green: '#a5c78f',
      red: '#e58c78',
      yellow: '#e8c584',
      treeDir: '#d8c8b4',
      emptyTitle: '#3b3029',
      overlay: 'rgba(10, 7, 4, 0.55)',
      shadow: 'rgba(4, 2, 0, 0.55)',
      scrollbar: '#3a3028',
      scrollbarHover: '#4d3f33',
      toastBg: '#2a221c',
      toastBorder: '#44362b',
      diffBg: '#3a2420',
      diffBorder: '#5e3830',
      diffText: '#f2c0b2',
      successBg: '#23301f',
      successBorder: '#3b5234',
      syntax: {
        keyword: '#e0a3b5',
        string: '#b4cd98',
        number: '#eba174',
        comment: '#948476',
        function: '#ecc08a',
        type: '#cfb6d9',
        variable: '#e7dbcc',
        constant: '#eda57c',
        operator: '#d8b898',
        tag: '#e58c78',
        attribute: '#e8c584'
      }
    }
  },
  {
    id: 'graphite',
    name: '摩卡',
    description: '燕麦拿铁调，低饱和长时间专注',
    dark: true,
    palette: {
      canvas: '#1a1513',
      bg: '#211a17',
      bgElevated: '#2a221e',
      bgHover: '#352b25',
      bgActive: '#44372e',
      border: '#44362d',
      text: '#eadfd3',
      textStrong: '#fff6ec',
      textDim: '#b9a999',
      textFaint: '#8d7d6e',
      accent: '#d9a870',
      green: '#a9c78f',
      red: '#e28671',
      yellow: '#e6bd7d',
      treeDir: '#dccbb8',
      emptyTitle: '#44372e',
      overlay: 'rgba(12, 8, 5, 0.55)',
      shadow: 'rgba(6, 3, 1, 0.55)',
      scrollbar: '#44372e',
      scrollbarHover: '#5a4a3d',
      toastBg: '#30271f',
      toastBorder: '#4c3d31',
      diffBg: '#3d2622',
      diffBorder: '#653d34',
      diffText: '#f3c2b4',
      successBg: '#263222',
      successBorder: '#40573a',
      syntax: {
        keyword: '#d9a0b0',
        string: '#b9cf9f',
        number: '#e9a274',
        comment: '#9b8b7d',
        function: '#e6b983',
        type: '#cbb3d4',
        variable: '#e7dccf',
        constant: '#e9a274',
        operator: '#d9bb9c',
        tag: '#e28671',
        attribute: '#e6bd7d'
      }
    }
  },
  {
    id: 'nord',
    name: '雾松',
    description: '墨绿灰与鼠尾草，安静微暖',
    dark: true,
    palette: {
      canvas: '#151a16',
      bg: '#1a201b',
      bgElevated: '#222a23',
      bgHover: '#2a342b',
      bgActive: '#364237',
      border: '#3a463b',
      text: '#e6e3d3',
      textStrong: '#fbf9ee',
      textDim: '#b3b6a2',
      textFaint: '#81897a',
      accent: '#a8c39b',
      green: '#a8c98f',
      red: '#dd8a77',
      yellow: '#e4c07f',
      treeDir: '#d6d6c2',
      emptyTitle: '#364237',
      overlay: 'rgba(6, 10, 7, 0.55)',
      shadow: 'rgba(2, 5, 3, 0.55)',
      scrollbar: '#364237',
      scrollbarHover: '#4a594b',
      toastBg: '#283129',
      toastBorder: '#3f4c40',
      diffBg: '#382522',
      diffBorder: '#5b3a33',
      diffText: '#f2c2b4',
      successBg: '#243123',
      successBorder: '#3d543a',
      syntax: {
        keyword: '#d8a8b8',
        string: '#b5cc97',
        number: '#e4a876',
        comment: '#8b9484',
        function: '#d9c48b',
        type: '#b7c8cf',
        variable: '#e3e1d2',
        constant: '#e4a876',
        operator: '#c6c1a4',
        tag: '#dd8a77',
        attribute: '#e4c07f'
      }
    }
  },
  {
    id: 'rose',
    name: '玫瑰暮色',
    description: '深梅子与暖粉，夜里柔和浪漫',
    dark: true,
    palette: {
      canvas: '#1b1217',
      bg: '#22161c',
      bgElevated: '#2b1d25',
      bgHover: '#36252f',
      bgActive: '#46313e',
      border: '#4a3341',
      text: '#f0e0e4',
      textStrong: '#fff5f7',
      textDim: '#c7a9b4',
      textFaint: '#917884',
      accent: '#e3a1b1',
      green: '#a9c6a0',
      red: '#ea8b8b',
      yellow: '#ecc389',
      treeDir: '#e3c9d1',
      emptyTitle: '#46313e',
      overlay: 'rgba(14, 6, 10, 0.55)',
      shadow: 'rgba(8, 2, 5, 0.55)',
      scrollbar: '#46313e',
      scrollbarHover: '#5c4253',
      toastBg: '#33222c',
      toastBorder: '#513748',
      diffBg: '#42232d',
      diffBorder: '#6b3849',
      diffText: '#f6c6d2',
      successBg: '#263126',
      successBorder: '#40543f',
      syntax: {
        keyword: '#e3a1c0',
        string: '#c3cf9f',
        number: '#efa985',
        comment: '#9c8792',
        function: '#edbfa0',
        type: '#cbb6e0',
        variable: '#efdfe3',
        constant: '#efa985',
        operator: '#d9b3bf',
        tag: '#ea8b8b',
        attribute: '#ecc389'
      }
    }
  },
  {
    id: 'dawn',
    name: '晨光',
    description: '暖象牙纸与陶土，白天清透',
    dark: false,
    palette: {
      canvas: '#efe7da',
      bg: '#fbf7f0',
      bgElevated: '#fffaf3',
      bgHover: '#f3eadc',
      bgActive: '#eadbc6',
      border: '#e3d5c1',
      text: '#40332a',
      textStrong: '#261c14',
      textDim: '#6f5d4e',
      textFaint: '#9b8978',
      accent: '#bf7347',
      green: '#5d8550',
      red: '#c25b48',
      yellow: '#a6751f',
      treeDir: '#4f4034',
      emptyTitle: '#dccdb9',
      overlay: 'rgba(60, 40, 24, 0.22)',
      shadow: 'rgba(94, 62, 38, 0.22)',
      scrollbar: '#d8c9b5',
      scrollbarHover: '#c4b29a',
      toastBg: '#fffaf3',
      toastBorder: '#e3d5c1',
      diffBg: '#fbe9e2',
      diffBorder: '#f0c9bb',
      diffText: '#8c3927',
      successBg: '#eaf2e2',
      successBorder: '#c5dcb8',
      syntax: {
        keyword: '#9a5a86',
        string: '#567a43',
        number: '#b5652a',
        comment: '#a2917f',
        function: '#a85e2c',
        type: '#6e5a8e',
        variable: '#40332a',
        constant: '#b5652a',
        operator: '#8a5a3a',
        tag: '#b0483a',
        attribute: '#8a6a1f'
      }
    }
  }
]

export const THEME_MAP: Record<ThemeId, ThemePreset> = Object.fromEntries(
  THEMES.map((theme) => [theme.id, theme])
) as Record<ThemeId, ThemePreset>

export interface AccentOption {
  name: string
  value: string
}

export const ACCENTS: AccentOption[] = [
  { name: '琥珀', value: '#e7b27c' },
  { name: '蜂蜜', value: '#ebc98a' },
  { name: '焦糖', value: '#d08b5c' },
  { name: '陶土', value: '#c97b63' },
  { name: '珊瑚', value: '#e58a7a' },
  { name: '玫瑰', value: '#dc8fa4' },
  { name: '鼠尾草', value: '#9fc08f' },
  { name: '梅子', value: '#b98ab4' }
]

export const DEFAULT_LAYOUT = { sidebarWidth: 268, runHeight: 248 }
export const SIDEBAR_MIN = 190
export const SIDEBAR_MAX = 480
export const RUN_MIN = 150
export const RUN_MAX = 520

export interface UiPrefs {
  themeId: ThemeId
  accent: string | null
  sidebarWidth: number
  runHeight: number
}

const STORAGE_KEY = 'algo.ui.v1'

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && value in THEME_MAP
}

export function normalizeAccent(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const accent = value.trim()
  return /^#[0-9a-f]{6}$/i.test(accent) ? accent.toLowerCase() : null
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : fallback
}

export function loadUiPrefs(): UiPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY)
    if (!raw) throw new Error('empty')
    const parsed = JSON.parse(raw) as Partial<UiPrefs>
    return {
      themeId: isThemeId(parsed.themeId) ? parsed.themeId : 'midnight',
      accent: normalizeAccent(parsed.accent),
      sidebarWidth: clampNumber(
        parsed.sidebarWidth,
        SIDEBAR_MIN,
        SIDEBAR_MAX,
        DEFAULT_LAYOUT.sidebarWidth
      ),
      runHeight: clampNumber(parsed.runHeight, RUN_MIN, RUN_MAX, DEFAULT_LAYOUT.runHeight)
    }
  } catch {
    return { themeId: 'midnight', accent: null, ...DEFAULT_LAYOUT }
  }
}

export function saveUiPrefs(prefs: UiPrefs): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(prefs))
  } catch {
    // localStorage 不可用（隐私模式等）时只影响下次启动，不影响本次使用
  }
}

function kebab(name: string): string {
  return name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
}

/** 相对亮度，用来给自定义强调色挑黑/白前景 */
export function relativeLuminance(hex: string): number {
  const value = hex.replace('#', '')
  const channels = [0, 2, 4].map((start) => parseInt(value.slice(start, start + 2), 16) / 255)
  const linear = channels.map((channel) =>
    channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  )
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

export function contrastText(hex: string): string {
  return relativeLuminance(hex) > 0.32 ? '#101318' : '#ffffff'
}

export function effectiveAccent(themeId: ThemeId, accent: string | null): string {
  return normalizeAccent(accent) ?? THEME_MAP[themeId].palette.accent
}

export function applyThemeToDocument(themeId: ThemeId, accent: string | null): void {
  if (typeof document === 'undefined') return
  const preset = THEME_MAP[themeId] ?? THEME_MAP.midnight
  const root = document.documentElement
  const { syntax: _syntax, ...palette } = preset.palette
  const chosenAccent = effectiveAccent(preset.id, accent)
  const values: Record<string, string> = {
    ...palette,
    accent: chosenAccent,
    onAccent: contrastText(chosenAccent)
  }

  for (const [name, value] of Object.entries(values)) {
    root.style.setProperty(`--${kebab(name)}`, value)
  }
  root.dataset['theme'] = preset.id
  root.dataset['tone'] = preset.dark ? 'dark' : 'light'
  root.style.colorScheme = preset.dark ? 'dark' : 'light'

  // 原生窗口标题栏按钮也跟随主题；用 canvas 与标题栏底色一致
  if (typeof window !== 'undefined' && typeof window.api?.setWindowChrome === 'function') {
    void window.api
      .setWindowChrome({ background: preset.palette.canvas, symbol: preset.palette.textDim })
      .catch(() => {})
  }
}

function alpha(hex: string, opacity: number): string {
  const value = hex.replace('#', '')
  const part = Math.round(Math.min(1, Math.max(0, opacity)) * 255)
    .toString(16)
    .padStart(2, '0')
  return `#${value}${part}`
}

export interface MonacoRule {
  token: string
  foreground?: string
  background?: string
  fontStyle?: string
}

export interface MonacoTheme {
  base: 'vs' | 'vs-dark'
  inherit: true
  rules: MonacoRule[]
  colors: Record<string, string>
}

export function buildMonacoTheme(themeId: ThemeId, accent: string | null): MonacoTheme {
  const preset = THEME_MAP[themeId] ?? THEME_MAP.midnight
  const p = preset.palette
  const chosen = effectiveAccent(preset.id, accent)
  const syntax = p.syntax

  return {
    base: preset.dark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [
      { token: '', foreground: p.text },
      { token: 'comment', foreground: syntax.comment, fontStyle: 'italic' },
      { token: 'keyword', foreground: syntax.keyword },
      { token: 'keyword.control', foreground: syntax.keyword },
      { token: 'keyword.operator', foreground: syntax.operator },
      { token: 'storage', foreground: syntax.keyword },
      { token: 'storage.type', foreground: syntax.keyword },
      { token: 'string', foreground: syntax.string },
      { token: 'string.quoted', foreground: syntax.string },
      { token: 'string.template', foreground: syntax.string },
      { token: 'regexp', foreground: syntax.string },
      { token: 'number', foreground: syntax.number },
      { token: 'constant.numeric', foreground: syntax.number },
      { token: 'constant', foreground: syntax.constant },
      { token: 'constant.language', foreground: syntax.constant },
      { token: 'type', foreground: syntax.type },
      { token: 'type.identifier', foreground: syntax.type },
      { token: 'entity.name.type', foreground: syntax.type },
      { token: 'class', foreground: syntax.type },
      { token: 'function', foreground: syntax.function },
      { token: 'entity.name.function', foreground: syntax.function },
      { token: 'support.function', foreground: syntax.function },
      { token: 'variable', foreground: syntax.variable },
      { token: 'variable.name', foreground: syntax.variable },
      { token: 'variable.parameter', foreground: syntax.variable },
      { token: 'operator', foreground: syntax.operator },
      { token: 'delimiter', foreground: p.textDim },
      { token: 'tag', foreground: syntax.tag },
      { token: 'attribute.name', foreground: syntax.attribute },
      { token: 'attribute.value', foreground: syntax.string },
      { token: 'invalid', foreground: p.red, fontStyle: 'underline' }
    ],
    colors: {
      'editor.background': p.bg,
      'editor.foreground': p.text,
      'editor.lineHighlightBackground': p.bgElevated,
      'editor.lineHighlightBorder': '#00000000',
      'editorLineNumber.foreground': p.textFaint,
      'editorLineNumber.activeForeground': p.textDim,
      'editorCursor.foreground': chosen,
      'editor.selectionBackground': alpha(chosen, 0.28),
      'editor.inactiveSelectionBackground': alpha(chosen, 0.14),
      'editor.selectionHighlightBackground': alpha(chosen, 0.18),
      'editor.wordHighlightBackground': alpha(chosen, 0.14),
      'editor.wordHighlightStrongBackground': alpha(chosen, 0.2),
      'editorIndentGuide.background1': p.border,
      'editorIndentGuide.activeBackground1': alpha(chosen, 0.5),
      'editorBracketHighlight.foreground1': chosen,
      'editorBracketHighlight.foreground2': p.green,
      'editorBracketHighlight.foreground3': p.yellow,
      'editorBracketHighlight.foreground4': p.red,
      'editorBracketHighlight.foreground5': syntax.keyword,
      'editorBracketHighlight.foreground6': syntax.type,
      'editorBracketMatch.background': alpha(chosen, 0.16),
      'editorBracketMatch.border': alpha(chosen, 0.55),
      'editorGutter.background': p.bg,
      'editorWidget.background': p.bgElevated,
      'editorWidget.border': p.border,
      'editorSuggestWidget.background': p.bgElevated,
      'editorSuggestWidget.border': p.border,
      'editorSuggestWidget.selectedBackground': p.bgActive,
      'editorSuggestWidget.highlightForeground': chosen,
      'editorHoverWidget.background': p.bgElevated,
      'editorHoverWidget.border': p.border,
      'editorStickyScroll.background': p.bg,
      'editorStickyScrollHover.background': p.bgElevated,
      'editorOverviewRuler.border': '#00000000',
      'editorError.foreground': p.red,
      'editorWarning.foreground': p.yellow,
      'editorInfo.foreground': chosen,
      'input.background': p.bg,
      'input.border': p.border,
      'input.foreground': p.text,
      'focusBorder': alpha(chosen, 0.65),
      'list.hoverBackground': p.bgHover,
      'list.activeSelectionBackground': p.bgActive,
      'list.activeSelectionForeground': p.textStrong,
      'list.inactiveSelectionBackground': p.bgHover,
      'scrollbarSlider.background': alpha(p.textFaint, 0.28),
      'scrollbarSlider.hoverBackground': alpha(p.textFaint, 0.45),
      'scrollbarSlider.activeBackground': alpha(chosen, 0.55),
      'minimap.background': p.bg,
      'minimap.selectionHighlight': alpha(chosen, 0.25)
    }
  }
}

export function monacoThemeId(themeId: ThemeId, accent: string | null): string {
  return `algo-${themeId}-${accent ? accent.replace('#', '').toLowerCase() : 'auto'}`
}
