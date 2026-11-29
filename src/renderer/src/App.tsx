import { useCallback, useEffect, useState } from 'react'
import Editor, { type EditorFile } from './editor/Editor'
import FileTree from './components/FileTree'
import { detectLanguage, LANGUAGE_LABEL } from './utils/language'
import type { TreeNode } from './types'

export default function App() {
  const [rootPath, setRootPath] = useState<string | null>(null)
  const [rootName, setRootName] = useState<string | null>(null)
  const [tree, setTree] = useState<TreeNode[]>([])
  const [file, setFile] = useState<EditorFile | null>(null)
  const [dirty, setDirty] = useState(false)
  const [cursor, setCursor] = useState({ line: 1, column: 1 })
  const [toast, setToast] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const openFolder = useCallback(async () => {
    try {
      const info = await window.api.openFolder()
      if (!info) return
      setRootPath(info.root)
      setRootName(info.name)
      setTree(info.tree)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [])

  const openFile = useCallback((node: TreeNode) => {
    if (node.type !== 'file') return
    window.api
      .readFile(node.path)
      .then((res) => {
        setFile({ path: res.path, name: node.name, content: res.content })
        setDirty(false)
        setError(null)
      })
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  const save = useCallback(async () => {
    if (!file) return
    try {
      const res = await window.api.writeFile(file.path, file.content)
      setDirty(false)
      setToast(`已保存 · ${(res.bytes / 1024).toFixed(1)} KB`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [file])

  const handleChange = useCallback(
    (value: string) => {
      setFile((prev) => (prev ? { ...prev, content: value } : prev))
      setDirty(true)
    },
    []
  )

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 1800)
    return () => clearTimeout(timer)
  }, [toast])

  // 启动时若主进程已预置工作区（冒烟 fixture / 恢复上次目录），直接把树接上
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const root = await window.api.getRoot()
        if (!root || cancelled) return
        const restored = await window.api.loadTree()
        if (cancelled) return
        setRootPath(root)
        setRootName(root.split(/[\\/]/).filter(Boolean).pop() ?? root)
        setTree(restored)
      } catch {
        // 恢复失败不影响正常启动，用户可以手动打开目录
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault()
        void openFolder()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openFolder])

  const language = file ? LANGUAGE_LABEL[detectLanguage(file.path)] ?? '纯文本' : ''
  const relPath = file && rootPath ? file.path.slice(rootPath.length + 1) : ''

  return (
    <div className="app">
      <header className="titlebar">
        <div className="brand">
          Algo<span>Studio</span>
        </div>
        <div className="titlebar-file">
          {file ? file.name : ''}
          {dirty ? <span className="dot">●</span> : null}
        </div>
      </header>

      <div className="body">
        <aside className="sidebar">
          <div className="sidebar-head">
            <span className="sidebar-title" title={rootPath ?? ''}>
              {rootName ?? '未打开目录'}
            </span>
            <button className="ghost-btn" onClick={() => void openFolder()} title="Ctrl+O">
              打开
            </button>
          </div>
          {tree.length > 0 ? (
            <FileTree
              tree={tree}
              rootName={rootName ?? ''}
              currentPath={file?.path ?? null}
              onOpen={openFile}
            />
          ) : (
            <div className="sidebar-empty">
              <p>还没有打开目录</p>
              <button className="primary-btn" onClick={() => void openFolder()}>
                选择刷题目录
              </button>
            </div>
          )}
        </aside>

        <main className="main">
          <Editor
            file={file}
            onChange={handleChange}
            onSave={() => void save()}
            onCursor={setCursor}
          />
        </main>
      </div>

      <footer className="statusbar">
        <span className="status-path">{error ? <span className="status-error">{error}</span> : relPath || '就绪'}</span>
        <span className="status-right">
          <span>{language}</span>
          <span>
            Ln {cursor.line}, Col {cursor.column}
          </span>
          <span>UTF-8</span>
        </span>
      </footer>

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  )
}
