import { useEffect, useRef } from 'react'
import monaco from './monaco-setup'
import { detectLanguage } from '../utils/language'
import { lspLanguageForPath, type LspLocation } from '../../../shared/lsp'
import type { Tab } from '../state/store'
import { useWorkspace } from '../state/store'
import { documentText } from '../state/documents'
import { useCursor } from '../state/statusStore'
import { useUi } from '../state/uiStore'
import { buildMonacoTheme, monacoThemeId } from '../theme/themes'

/** 把当前主题写进 Monaco；主题名带强调色，换色时能强制重绘 */
function applyMonacoTheme(): string {
  const { themeId, accent } = useUi.getState()
  const id = monacoThemeId(themeId, accent)
  monaco.editor.defineTheme(id, buildMonacoTheme(themeId, accent))
  monaco.editor.setTheme(id)
  return id
}

interface Props {
  tabs: Tab[]
  tab: Tab | null
  restoreCursor: { path: string; line: number; column: number } | null
  onSave: () => void
  onCursorRestored: () => void
  onOpenLocation: (location: LspLocation) => void
  onMessage: (message: string) => void
}

interface SmokeWindow extends Window {
  __algoEditorText?: string
  __algoCursor?: { line: number; column: number } | null
  __algoSetCursor?: (line: number, column: number) => void
}

/** 冒烟模式专用：把编辑器状态暴露给主进程的 executeJavaScript，正常运行时什么都不做 */
function publishSmoke(editor: monaco.editor.IStandaloneCodeEditor): void {
  if (!window.api.smokeMode) return
  const smoke = window as SmokeWindow
  smoke.__algoEditorText = editor.getValue()
  const position = editor.getPosition()
  smoke.__algoCursor = position ? { line: position.lineNumber, column: position.column } : null
}

export default function Editor({
  tabs,
  tab,
  restoreCursor,
  onSave,
  onCursorRestored,
  onOpenLocation,
  onMessage
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const modelsRef = useRef(new Map<string, monaco.editor.ITextModel>())
  const viewStatesRef = useRef(new Map<string, monaco.editor.ICodeEditorViewState | null>())
  const currentPathRef = useRef<string | null>(null)
  const syncNowRef = useRef<(path: string, value: string) => void>(() => {})
  const scheduleSyncRef = useRef<(path: string, value: string) => void>(() => {})
  const syncTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>())

  const themeId = useUi((s) => s.themeId)
  const accent = useUi((s) => s.accent)

  // 回调放 ref，避免因 props 变化重建命令
  const cbRef = useRef({ onSave, onCursorRestored, onOpenLocation, onMessage })
  cbRef.current = { onSave, onCursorRestored, onOpenLocation, onMessage }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const editor = monaco.editor.create(host, {
      theme: applyMonacoTheme(),
      automaticLayout: false,
      fontSize: 14,
      lineHeight: 24,
      fontFamily: "'JetBrains Mono', 'Cascadia Code', Consolas, 'Microsoft YaHei', monospace",
      fontLigatures: true,
      letterSpacing: 0.2,
      tabSize: 4,
      insertSpaces: true,
      detectIndentation: false,
      minimap: { enabled: false, renderCharacters: false, maxColumn: 90, scale: 1 },
      smoothScrolling: true,
      cursorSmoothCaretAnimation: 'on',
      cursorBlinking: 'smooth',
      cursorWidth: 2,
      cursorSurroundingLines: 2,
      renderLineHighlight: 'all',
      renderWhitespace: 'selection',
      bracketPairColorization: { enabled: true },
      guides: { bracketPairs: true, indentation: true, highlightActiveIndentation: true },
      stickyScroll: { enabled: true },
      padding: { top: 14, bottom: 24 },
      scrollBeyondLastLine: false,
      mouseWheelZoom: true,
      wordWrap: 'off',
      rulers: [100],
      overviewRulerBorder: false,
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
      suggest: { showWords: true, preview: true },
      quickSuggestions: { other: true, comments: false, strings: false },
      formatOnPaste: true,
      linkedEditing: true,
      // 0.58 默认启用实验性的 native EditContext。它对中文输入法的兼容性还不如
      // 用了多年的 textarea 路径（候选框错位 / 组合输入丢字），这里显式关掉。
      editContext: false
    })

    editorRef.current = editor

    if (window.api.smokeMode) {
      ;(window as SmokeWindow).__algoSetCursor = (line, column) => {
        editor.setPosition({ lineNumber: line, column })
        editor.revealPositionInCenterIfOutsideViewport({ lineNumber: line, column })
        editor.focus()
      }
    }

    const syncNow = (path: string, value: string): void => {
      if (!lspLanguageForPath(path)) return
      void window.api.lspSync({ file: path, content: value }).catch(() => {})
    }

    const scheduleSync = (path: string, value: string): void => {
      if (!lspLanguageForPath(path)) return
      const previous = syncTimersRef.current.get(path)
      if (previous) clearTimeout(previous)
      const timer = setTimeout(() => {
        syncTimersRef.current.delete(path)
        syncNow(path, value)
      }, 450)
      syncTimersRef.current.set(path, timer)
    }

    syncNowRef.current = syncNow
    scheduleSyncRef.current = scheduleSync

    editor.onDidChangeModelContent(() => {
      const path = currentPathRef.current
      if (!path) return
      const value = editor.getValue()
      // 正文写入非响应式文档表；只有脏标记翻转时 store 才通知一次 React
      useWorkspace.getState().updateDocument(path, value)
      scheduleSyncRef.current(path, value)
      publishSmoke(editor)
    })
    editor.onDidChangeCursorPosition((e) => {
      // 光标走独立 store，状态栏那一小块单独重渲染
      useCursor.getState().setCursor(e.position.lineNumber, e.position.column)
      publishSmoke(editor)
    })
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => {
      cbRef.current.onSave()
      const path = currentPathRef.current
      if (path) syncNowRef.current(path, editor.getValue())
    })

    const gotoDefinition = async (): Promise<void> => {
      const model = editor.getModel()
      const position = editor.getPosition()
      if (!model || !position) return
      const file = model.uri.fsPath
      if (!file) return
      try {
        const locations = await window.api.lspDefinition({
          file,
          content: model.getValue(),
          line: position.lineNumber,
          column: position.column
        })
        const first = locations[0]
        if (!first) {
          cbRef.current.onMessage('没有找到定义')
          return
        }
        cbRef.current.onOpenLocation(first)
      } catch (err) {
        cbRef.current.onMessage(`跳转失败：${err instanceof Error ? err.message : String(err)}`)
      }
    }

    // F12 和 Ctrl+Click 都走我们自己的跳转：单编辑器 + 多标签不适合 Monaco 内置的
    // openCodeEditor（它只会找已经挂载的编辑器，不会替我们开标签）。
    editor.addCommand(monaco.KeyCode.F12, () => {
      void gotoDefinition()
    })
    const mouseSubscription = editor.onMouseDown((event) => {
      if (!(event.event.ctrlKey || event.event.metaKey)) return
      if (!event.target.position) return
      event.event.preventDefault()
      void gotoDefinition()
    })

    const ro = new ResizeObserver(() => editor.layout())
    ro.observe(host)

    return () => {
      ro.disconnect()
      mouseSubscription.dispose()
      for (const timer of syncTimersRef.current.values()) clearTimeout(timer)
      syncTimersRef.current.clear()
      syncNowRef.current = () => {}
      scheduleSyncRef.current = () => {}
      editor.dispose()
      modelsRef.current.forEach((m) => m.dispose())
      modelsRef.current.clear()
      editorRef.current = null
    }
  }, [])

  // 换主题 / 换强调色：界面 CSS 和 Monaco 一起切换
  useEffect(() => {
    applyMonacoTheme()
  }, [themeId, accent])

  // 关闭的标签要把模型一起释放，否则重新打开会读到旧的（可能是脏的）缓冲区
  useEffect(() => {
    const alive = new Set(tabs.map((t) => t.path))
    for (const [path, model] of modelsRef.current) {
      if (alive.has(path)) continue
      if (currentPathRef.current === path) {
        currentPathRef.current = null
        editorRef.current?.setModel(null)
      }
      model.dispose()
      modelsRef.current.delete(path)
      viewStatesRef.current.delete(path)
      const timer = syncTimersRef.current.get(path)
      if (timer) clearTimeout(timer)
      syncTimersRef.current.delete(path)
    }
  }, [tabs])

  // 切换标签：保存上一个的视图状态，挂载新的，再恢复
  useEffect(() => {
    const editor = editorRef.current
    if (!editor) return

    const prev = currentPathRef.current
    if (prev && prev !== tab?.path) {
      viewStatesRef.current.set(prev, editor.saveViewState())
    }

    if (!tab) {
      currentPathRef.current = null
      editor.setModel(null)
      return
    }

    let model = modelsRef.current.get(tab.path)
    if (!model) {
      model = monaco.editor.createModel(
        documentText(tab.path) ?? '',
        detectLanguage(tab.path),
        monaco.Uri.file(tab.path)
      )
      modelsRef.current.set(tab.path, model)
    }

    if (editor.getModel() !== model) {
      editor.setModel(model)
      // 短文件的小地图只是右上一块噪音，40 行以上才值得开
      editor.updateOptions({ minimap: { enabled: model.getLineCount() > 40 } })
      const view = viewStatesRef.current.get(tab.path)
      if (view) editor.restoreViewState(view)
      else editor.setPosition({ lineNumber: 1, column: 1 })
      editor.focus()
    }
    currentPathRef.current = tab.path
    syncNowRef.current(tab.path, model.getValue())
    publishSmoke(editor)
  }, [tab?.path])

  // 恢复上次光标：只在第一次挂上对应文件时生效
  useEffect(() => {
    const editor = editorRef.current
    if (!editor || !restoreCursor || restoreCursor.path !== tab?.path) return
    editor.setPosition({ lineNumber: restoreCursor.line, column: restoreCursor.column })
    editor.revealPositionInCenterIfOutsideViewport({
      lineNumber: restoreCursor.line,
      column: restoreCursor.column
    })
    cbRef.current.onCursorRestored()
  }, [restoreCursor, tab?.path])

  return (
    <div className="editor-host">
      <div ref={hostRef} className="editor-surface" data-testid="editor" />
      {!tab && (
        <div className="editor-empty">
          <div className="editor-empty-title">Algo Studio</div>
          <div className="editor-empty-sub">
            打开一个刷题目录开始，或按 <kbd>Ctrl</kbd> + <kbd>O</kbd>
          </div>
          <div className="editor-empty-sub">
            <kbd>Ctrl</kbd> + <kbd>P</kbd> 快速打开 · <kbd>Ctrl</kbd> + <kbd>Shift</kbd> +{' '}
            <kbd>P</kbd> 命令面板
          </div>
        </div>
      )}
    </div>
  )
}
