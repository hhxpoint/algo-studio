/**
 * 主题与强调色。
 *
 * 一份调色板同时喂给 CSS 变量和 Monaco：切换主题时界面与代码高亮一起变，
 * 不要出现「外面换了、编辑器还是旧配色」的割裂感。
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
    name: '深海',
    description: '冷蓝夜色，默认',
    dark: true,
    palette: {
      bg: '#16181d',
      bgElevated: '#1b1e25',
      bgHover: '#22262f',
      bgActive: '#2b3346',
      border: '#262a33',
      text: '#d5d9e0',
      textStrong: '#ffffff',
      textDim: '#8b93a1',
      textFaint: '#5c6472',
      accent: '#7aa2f7',
      green: '#9ece6a',
      red: '#f7768e',
      yellow: '#e0af68',
      treeDir: '#b8c0cf',
      emptyTitle: '#2f3542',
      overlay: 'rgba(0, 0, 0, 0.42)',
      shadow: 'rgba(0, 0, 0, 0.5)',
      scrollbar: '#2c313b',
      scrollbarHover: '#3a4150',
      toastBg: '#232833',
      toastBorder: '#333a48',
      diffBg: '#2a1d22',
      diffBorder: '#4a2b33',
      diffText: '#f0b8c4',
      successBg: '#1b2a1f',
      successBorder: '#2f4a36',
      syntax: {
        keyword: '#bb9af7',
        string: '#9ece6a',
        number: '#ff9e64',
        comment: '#565f89',
        function: '#7aa2f7',
        type: '#2ac3de',
        variable: '#c0caf5',
        constant: '#ff9e64',
        operator: '#89ddff',
        tag: '#f7768e',
        attribute: '#e0af68'
      }
    }
  },
  {
    id: 'graphite',
    name: '石墨',
    description: '中性灰，长时间专注',
    dark: true,
    palette: {
      bg: '#151619',
      bgElevated: '#1c1d22',
      bgHover: '#25272d',
      bgActive: '#30333c',
      border: '#2a2c33',
      text: '#dedfe4',
      textStrong: '#ffffff',
      textDim: '#a0a4ad',
      textFaint: '#676c78',
      accent: '#8fb8ff',
      green: '#9ad29a',
      red: '#f07178',
      yellow: '#e6b673',
      treeDir: '#c0c5cf',
      emptyTitle: '#30343c',
      overlay: 'rgba(0, 0, 0, 0.5)',
      shadow: 'rgba(0, 0, 0, 0.55)',
      scrollbar: '#30333b',
      scrollbarHover: '#41454f',
      toastBg: '#22242b',
      toastBorder: '#343842',
      diffBg: '#2c1f23',
      diffBorder: '#4c3038',
      diffText: '#f0b8c4',
      successBg: '#1c2a20',
      successBorder: '#304b39',
      syntax: {
        keyword: '#c792ea',
        string: '#c3e88d',
        number: '#f78c6c',
        comment: '#5c6773',
        function: '#82aaff',
        type: '#89ddff',
        variable: '#d6deeb',
        constant: '#f78c6c',
        operator: '#89ddff',
        tag: '#f07178',
        attribute: '#ffcb6b'
      }
    }
  },
  {
    id: 'nord',
    name: '北境',
    description: '雾蓝灰，柔和低对比',
    dark: true,
    palette: {
      bg: '#2e3440',
      bgElevated: '#3b4252',
      bgHover: '#3b4252',
      bgActive: '#434c5e',
      border: '#3b4252',
      text: '#eceff4',
      textStrong: '#ffffff',
      textDim: '#d8dee9',
      textFaint: '#7f8b9f',
      accent: '#88c0d0',
      green: '#a3be8c',
      red: '#bf616a',
      yellow: '#ebcb8b',
      treeDir: '#d8dee9',
      emptyTitle: '#434c5e',
      overlay: 'rgba(10, 14, 20, 0.5)',
      shadow: 'rgba(0, 0, 0, 0.45)',
      scrollbar: '#434c5e',
      scrollbarHover: '#4c566a',
      toastBg: '#3b4252',
      toastBorder: '#4c566a',
      diffBg: '#3b2931',
      diffBorder: '#5a3a45',
      diffText: '#f0b8c4',
      successBg: '#2f3b32',
      successBorder: '#47594a',
      syntax: {
        keyword: '#81a1c1',
        string: '#a3be8c',
        number: '#b48ead',
        comment: '#616e88',
        function: '#88c0d0',
        type: '#8fbcbb',
        variable: '#d8dee9',
        constant: '#b48ead',
        operator: '#81a1c1',
        tag: '#bf616a',
        attribute: '#ebcb8b'
      }
    }
  },
  {
    id: 'rose',
    name: '玫瑰暮色',
    description: '紫粉暖调，夜里不刺眼',
    dark: true,
    palette: {
      bg: '#232136',
      bgElevated: '#2a273f',
      bgHover: '#312f45',
      bgActive: '#44415a',
      border: '#393552',
      text: '#e0def4',
      textStrong: '#f5f3ff',
      textDim: '#908caa',
      textFaint: '#6e6a86',
      accent: '#c4a7e7',
      green: '#9ccfd8',
      red: '#eb6f92',
      yellow: '#f6c177',
      treeDir: '#d8d3ea',
      emptyTitle: '#44415a',
      overlay: 'rgba(15, 12, 28, 0.55)',
      shadow: 'rgba(0, 0, 0, 0.5)',
      scrollbar: '#44415a',
      scrollbarHover: '#524f67',
      toastBg: '#2a273f',
      toastBorder: '#44415a',
      diffBg: '#3a2335',
      diffBorder: '#5a3448',
      diffText: '#f0b8c4',
      successBg: '#26343a',
      successBorder: '#3a4f57',
      syntax: {
        keyword: '#c4a7e7',
        string: '#f6c177',
        number: '#eb6f92',
        comment: '#6e6a86',
        function: '#9ccfd8',
        type: '#ea9a97',
        variable: '#e0def4',
        constant: '#eb6f92',
        operator: '#c4a7e7',
        tag: '#eb6f92',
        attribute: '#f6c177'
      }
    }
  },
  {
    id: 'dawn',
    name: '晨光',
    description: '亮色主题，白天更清醒',
    dark: false,
    palette: {
      bg: '#f6f7f9',
      bgElevated: '#ffffff',
      bgHover: '#eef1f6',
      bgActive: '#e2e8f2',
      border: '#dce2ea',
      text: '#24292f',
      textStrong: '#111418',
      textDim: '#57606a',
      textFaint: '#8c959f',
      accent: '#3b6fd4',
      green: '#1a7f37',
      red: '#cf222e',
      yellow: '#9a6700',
      treeDir: '#424a53',
      emptyTitle: '#d0d7de',
      overlay: 'rgba(15, 23, 42, 0.28)',
      shadow: 'rgba(31, 35, 40, 0.18)',
      scrollbar: '#c9d1d9',
      scrollbarHover: '#afb8c1',
      toastBg: '#ffffff',
      toastBorder: '#d0d7de',
      diffBg: '#ffebe9',
      diffBorder: '#ffcecb',
      diffText: '#82071e',
      successBg: '#dafbe1',
      successBorder: '#aceebb',
      syntax: {
        keyword: '#8250df',
        string: '#1a7f37',
        number: '#b35900',
        comment: '#8b949e',
        function: '#3b6fd4',
        type: '#0b7285',
        variable: '#24292f',
        constant: '#b35900',
        operator: '#0550ae',
        tag: '#116329',
        attribute: '#0550ae'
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
  { name: '潮蓝', value: '#7aa2f7' },
  { name: '青', value: '#7dcfff' },
  { name: '薄荷', value: '#2ac3de' },
  { name: '绿', value: '#9ece6a' },
  { name: '琥珀', value: '#e0af68' },
  { name: '橙', value: '#ff9e64' },
  { name: '珊瑚', value: '#f7768e' },
  { name: '紫', value: '#bb9af7' }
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

  // 原生窗口标题栏按钮也跟随主题；失败不影响界面主题
  if (typeof window !== 'undefined' && typeof window.api?.setWindowChrome === 'function') {
    void window.api
      .setWindowChrome({ background: preset.palette.bg, symbol: preset.palette.textDim })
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
