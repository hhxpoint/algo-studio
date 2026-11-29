import { useEffect, useRef } from 'react'
import monaco from './monaco-setup'
import { detectLanguage } from '../utils/language'

export interface EditorFile {
  path: string
  name: string
  content: string
}

interface Props {
  file: EditorFile | null
  onChange: (value: string) => void
  onSave: () => void
  onCursor: (pos: { line: number; column: number }) => void
}

export default function Editor({ file, onChange, onSave, onCursor }: Props) {
  const hostRef = useRef<HTMLDivElement>(null)
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null)
  const modelsRef = useRef(new Map<string, monaco.editor.ITextModel>())

  // 回调放 ref，避免因 props 变化重建命令
  const cbRef = useRef({ onChange, onSave, onCursor })
  cbRef.current = { onChange, onSave, onCursor }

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
      minimap: { enabled: true, renderCharacters: false, maxColumn: 90, scale: 1 },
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

    editor.onDidChangeModelContent(() => cbRef.current.onChange(editor.getValue()))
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

  useEffect(() => {
    const editor = editorRef.current
    if (!editor || !file) return

    let model = modelsRef.current.get(file.path)
    if (!model) {
      model = monaco.editor.createModel(
        file.content,
        detectLanguage(file.path),
        monaco.Uri.file(file.path)
      )
      modelsRef.current.set(file.path, model)
    }

    if (editor.getModel() !== model) {
      editor.setModel(model)
      editor.setScrollTop(0)
      editor.setPosition({ lineNumber: 1, column: 1 })
      editor.focus()
    }
  }, [file?.path, file?.content])

  return (
    <div className="editor-host">
      <div ref={hostRef} className="editor-surface" />
      {!file && (
        <div className="editor-empty">
          <div className="editor-empty-title">Algo Studio</div>
          <div className="editor-empty-sub">
            打开一个刷题目录开始，或按 <kbd>Ctrl</kbd> + <kbd>O</kbd>
          </div>
        </div>
      )}
    </div>
  )
}
