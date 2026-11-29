import { useEffect, useRef } from 'react'
import monaco from './monaco-setup'
import { detectLanguage } from '../utils/language'
import type { Tab } from '../state/store'

interface Props {
  tabs: Tab[]
  tab: Tab | null
  restoreCursor: { path: string; line: number; column: number } | null
  onChange: (value: string) => void
  onSave: () => void
  onCursor: (pos: { line: number; column: number }) => void
  onCursorRestored: () => void
}

export default function Editor({
  tabs,
  tab,
  restoreCursor,
  onChange,
  onSave,
  onCursor,
  onCursorRestored
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const modelsRef = useRef(new Map<string, monaco.editor.ITextModel>())
  const viewStatesRef = useRef(new Map<string, monaco.editor.ICodeEditorViewState | null>())
  const currentPathRef = useRef<string | null>(null)

  // 回调放 ref，避免因 props 变化重建命令
  const cbRef = useRef({ onChange, onSave, onCursor, onCursorRestored })
  cbRef.current = { onChange, onSave, onCursor, onCursorRestored }

  useEffect(() => {
    const host = hostRef.current
    if (!host) return

    const editor = monaco.editor.create(host, {
      theme: 'algo-dark',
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
      linkedEditing: true
    })

    editorRef.current = editor

    editor.onDidChangeModelContent(() => {
      const path = currentPathRef.current
      if (path) cbRef.current.onChange(editor.getValue())
    })
    editor.onDidChangeCursorPosition((e) =>
      cbRef.current.onCursor({ line: e.position.lineNumber, column: e.position.column })
    )
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => cbRef.current.onSave())

    const ro = new ResizeObserver(() => editor.layout())
    ro.observe(host)

    return () => {
      ro.disconnect()
      editor.dispose()
      modelsRef.current.forEach((m) => m.dispose())
      modelsRef.current.clear()
      editorRef.current = null
    }
  }, [])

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
        tab.content,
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
