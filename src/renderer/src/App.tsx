import { useCallback, useEffect, useMemo, useState } from 'react'
import Editor from './editor/Editor'
import FileTree from './components/FileTree'
import Tabs from './components/Tabs'
import Icon from './components/Icon'
import Palette, { type PaletteItem } from './components/Palette'
import RunPanel from './components/RunPanel'
import ProblemPanel from './components/ProblemPanel'
import SearchPanel from './components/SearchPanel'
import EntryPrompt from './components/EntryPrompt'
import SyncPanel from './components/SyncPanel'
import LspPanel from './components/LspPanel'
import UpdatePanel from './components/UpdatePanel'
import Splitter from './components/Splitter'
import SettingsPanel from './components/SettingsPanel'
import { useActiveTab, useWorkspace } from './state/store'
import { documentText, isDocumentDirty } from './state/documents'
import { useCursor } from './state/statusStore'
import { useRun } from './state/runStore'
import { useSync } from './state/syncStore'
import { useLsp } from './state/lspStore'
import { useUpdate } from './state/updateStore'
import { useUi } from './state/uiStore'
import { useDebug } from './state/debugStore'
import {
  DEFAULT_LAYOUT,
  RUN_MAX,
  RUN_MIN,
  SIDEBAR_MAX,
  SIDEBAR_MIN
} from './theme/themes'
import { detectLanguage, LANGUAGE_LABEL, toRunnerLang } from './utils/language'
import { basename, joinPath } from './utils/path'
import type { LspLocation, LspStatus } from '../../shared/lsp'
import type { UpdateStatus } from '../../shared/update'
import type { TreeNode } from './types'

type PaletteMode = 'command' | 'file' | null

type PromptState =
  | { mode: 'create'; kind: 'file' | 'dir'; parent: TreeNode | null }
  | { mode: 'rename'; node: TreeNode }

const SYNC_LABEL: Record<string, string> = {
  disabled: '未同步',
  idle: '待同步',
  syncing: '同步中…',
  ok: '已同步',
  error: '同步失败'
}

function flattenFiles(nodes: TreeNode[], out: TreeNode[] = []): TreeNode[] {
  for (const node of nodes) {
    if (node.type === 'file') out.push(node)
    else if (node.children) flattenFiles(node.children, out)
  }
  return out
}

/** 光标单独订阅：它每次按键都变，不能让整个 App 跟着重渲染 */
function CursorPosition() {
  const line = useCursor((s) => s.line)
  const column = useCursor((s) => s.column)
  return (
    <span className="status-item is-muted">
      Ln {line}, Col {column}
    </span>
  )
}

export default function App() {
  const root = useWorkspace((s) => s.root)
  const rootName = useWorkspace((s) => s.rootName)
  const tree = useWorkspace((s) => s.tree)
  const tabs = useWorkspace((s) => s.tabs)
  const activePath = useWorkspace((s) => s.activePath)
  const restoreCursor = useWorkspace((s) => s.restoreCursor)
  const setWorkspace = useWorkspace((s) => s.setWorkspace)
  const openTab = useWorkspace((s) => s.openTab)
  const closeTab = useWorkspace((s) => s.closeTab)
  const closeAll = useWorkspace((s) => s.closeAll)
  const activate = useWorkspace((s) => s.activate)
  const markSaved = useWorkspace((s) => s.markSaved)
  const setRestoreCursor = useWorkspace((s) => s.setRestoreCursor)
  const consumeRestoreCursor = useWorkspace((s) => s.consumeRestoreCursor)

  const active = useActiveTab()

  const toolchains = useRun((s) => s.toolchains)
  const setToolchains = useRun((s) => s.setToolchains)
  const runOpen = useRun((s) => s.open)

  const [toast, setToast] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [palette, setPalette] = useState<PaletteMode>(null)
  const [side, setSide] = useState<'files' | 'search' | 'oj'>('files')
  const [prompt, setPrompt] = useState<PromptState | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)

  const sidebarWidth = useUi((s) => s.sidebarWidth)
  const runHeight = useUi((s) => s.runHeight)
  const setSidebarWidth = useUi((s) => s.setSidebarWidth)
  const setRunHeight = useUi((s) => s.setRunHeight)

  const syncStatus = useSync((s) => s.status)
  const syncOpen = useSync((s) => s.open)
  const setSyncOpen = useSync((s) => s.setOpen)
  const initSync = useSync((s) => s.init)

  const lspStatuses: LspStatus[] = useLsp((s) => s.statuses)
  const lspOpen = useLsp((s) => s.open)
  const setLspOpen = useLsp((s) => s.setOpen)
  const initLsp = useLsp((s) => s.init)
  const restartLsp = useLsp((s) => s.restart)

  const updateStatus: UpdateStatus | null = useUpdate((s) => s.status)
  const updateOpen = useUpdate((s) => s.open)
  const setUpdateOpen = useUpdate((s) => s.setOpen)
  const initUpdate = useUpdate((s) => s.init)
  const checkUpdate = useUpdate((s) => s.check)

  const notify = useCallback((message: string) => setToast(message), [])

  useEffect(() => {
    if (!toast) return
    const timer = setTimeout(() => setToast(null), 1800)
    return () => clearTimeout(timer)
  }, [toast])

  // 窗口变小后，上次保存的宽度/高度可能已经越界，先钳回来
  useEffect(() => {
    const clampLayout = (): void => {
      const ui = useUi.getState()
      const sideMax = Math.max(
        SIDEBAR_MIN,
        Math.min(SIDEBAR_MAX, window.innerWidth - 420)
      )
      if (ui.sidebarWidth > sideMax) ui.setSidebarWidth(sideMax)
      const runMax = Math.max(
        RUN_MIN,
        Math.min(RUN_MAX, window.innerHeight - 36 - 24 - 34 - 150)
      )
      if (ui.runHeight > runMax) ui.setRunHeight(runMax)
    }
    clampLayout()
    window.addEventListener('resize', clampLayout)
    return () => window.removeEventListener('resize', clampLayout)
  }, [])

  const openFolder = useCallback(async () => {
    try {
      const info = await window.api.openFolder()
      if (!info) return
      closeAll()
      setWorkspace(info.root, info.name, info.tree)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [closeAll, setWorkspace])

  const openFile = useCallback(
    async (node: TreeNode) => {
      if (node.type !== 'file') return
      const existing = useWorkspace.getState().tabs.find((t) => t.path === node.path)
      if (existing) {
        activate(node.path)
        return
      }
      try {
        const res = await window.api.readFile(node.path)
        openTab(res.path, node.name, res.content)
        setError(null)
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
    },
    [activate, openTab]
  )

  const save = useCallback(async () => {
    const path = useWorkspace.getState().activePath
    if (!path) return
    const content = documentText(path) ?? ''
    try {
      const res = await window.api.writeFile(path, content)
      markSaved(path, content)
      void window.api.lspSync({ file: path, content }).catch(() => {})
      notify(`已保存 · ${(res.bytes / 1024).toFixed(1)} KB`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [markSaved, notify])

  const openLocation = useCallback(
    async (location: LspLocation) => {
      const state = useWorkspace.getState()
      if (!state.tabs.some((tab) => tab.path === location.file)) {
        try {
          const file = await window.api.readFile(location.file)
          openTab(file.path, basename(file.path), file.content)
        } catch (e) {
          setError(`无法打开定义所在文件：${e instanceof Error ? e.message : String(e)}`)
          return
        }
      }
      activate(location.file)
      setRestoreCursor({ path: location.file, line: location.line, column: location.column })
    },
    [activate, openTab, setRestoreCursor]
  )

  const openSearchHit = useCallback(
    async (path: string, line: number, column: number) => {
      const state = useWorkspace.getState()
      if (!state.tabs.some((tab) => tab.path === path)) {
        try {
          const file = await window.api.readFile(path)
          openTab(file.path, basename(file.path), file.content)
        } catch (e) {
          setError(`无法打开搜索到的文件：${e instanceof Error ? e.message : String(e)}`)
          return
        }
      }
      activate(path)
      setRestoreCursor({ path, line, column })
    },
    [activate, openTab, setRestoreCursor]
  )

  const submitEntry = useCallback(
    async (value: string) => {
      if (!prompt) return
      if (prompt.mode === 'create') {
        const parent = prompt.parent?.path ?? root
        if (!parent) throw new Error('先打开一个目录')
        const target = joinPath(parent, value)
        const res = await window.api.createEntry(target, prompt.kind)
        setPrompt(null)
        void useWorkspace.getState().refreshTree()
        if (prompt.kind === 'file') {
          openTab(res.path, value, '')
          notify('已新建文件')
        } else {
          notify('已新建文件夹')
        }
      } else {
        const res = await window.api.renameEntry(prompt.node.path, value)
        useWorkspace.getState().renamePath(res.from, res.to, value)
        setPrompt(null)
        void useWorkspace.getState().refreshTree()
        notify('已重命名')
      }
      setError(null)
    },
    [notify, openTab, prompt, root]
  )

  const trashNode = useCallback(
    async (node: TreeNode) => {
      const state = useWorkspace.getState()
      const inside = (path: string): boolean =>
        path === node.path ||
        path.startsWith(`${node.path}/`) ||
        path.startsWith(`${node.path}\\`)
      const affected = state.tabs.filter((tab) => inside(tab.path))
      if (affected.some((tab) => tab.dirty)) {
        const names = affected
          .filter((tab) => tab.dirty)
          .map((tab) => tab.name)
          .join('、')
        if (!window.confirm(`${names} 有未保存的修改，删除后就找不回来了。仍要移进回收站？`)) return
      }
      if (!window.confirm(`把「${node.name}」移进回收站？`)) return
      try {
        await window.api.trashEntry(node.path)
        for (const tab of affected) useWorkspace.getState().closeTab(tab.path)
        void useWorkspace.getState().refreshTree()
        setError(null)
        notify('已移进回收站')
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
    },
    [notify]
  )

  const revealNode = useCallback((node: TreeNode) => {
    void window.api.revealEntry(node.path).catch((e: unknown) => {
      setError(e instanceof Error ? e.message : String(e))
    })
  }, [])

  const closeTabWithGuard = useCallback(
    (path: string) => {
      const tab = useWorkspace.getState().tabs.find((t) => t.path === path)
      if (!tab) return
      if (tab.dirty && !window.confirm(`${tab.name} 有未保存的修改，仍要关闭？`)) return
      closeTab(path)
    },
    [closeTab]
  )

  const runnerLang = active ? toRunnerLang(detectLanguage(active.path)) : null
  const toolchain = runnerLang ? toolchains.find((t) => t.id === runnerLang) : undefined
  const canRun = Boolean(active && runnerLang && toolchain?.available)
  const disabledReason = !active
    ? '先打开一个文件'
    : !runnerLang
      ? '这个文件类型不支持本地运行'
      : !toolchain
        ? '工具链还在探测'
        : !toolchain.available
          ? (toolchain.hint ?? '没有找到可用的编译器')
          : null
  const canDebug = Boolean(
    active && (runnerLang === 'cpp' || runnerLang === 'python') && toolchain?.available
  )
  const debugDisabledReason = !active
    ? '先打开一个文件'
    : runnerLang !== 'cpp' && runnerLang !== 'python'
      ? '目前只支持调试 C++ 和 Python 文件'
      : !toolchain
        ? '工具链还在探测'
        : !toolchain.available
          ? (toolchain.hint ?? '没有找到可用的编译器')
          : null

  const runActive = useCallback(async () => {
    const state = useWorkspace.getState()
    const tab = state.tabs.find((t) => t.path === state.activePath)
    const run = useRun.getState()
    run.setOpen(true)
    if (!tab) return
    if (useDebug.getState().snapshot.active) {
      await window.api.debugStop().catch(() => {})
    }

    const lang = toRunnerLang(detectLanguage(tab.path))
    if (!lang) {
      run.setError('这个文件类型不支持本地运行')
      return
    }

    run.setRunning(true)
    run.reset()
    try {
      // 跑的是磁盘上的文件，先落盘，别让用户对着屏幕上的新代码看旧结果
      if (isDocumentDirty(tab.path)) {
        const content = documentText(tab.path) ?? ''
        await window.api.writeFile(tab.path, content)
        useWorkspace.getState().markSaved(tab.path, content)
      }
      const expected = run.expected.trim() ? run.expected : null
      const result = await window.api.runProgram({
        file: tab.path,
        lang,
        stdin: run.stdin,
        expected
      })
      run.setResult(result)
    } catch (e) {
      run.setError(e instanceof Error ? e.message : String(e))
    } finally {
      run.setRunning(false)
    }
  }, [])

  const startDebug = useCallback(async () => {
    const state = useWorkspace.getState()
    const tab = state.tabs.find((t) => t.path === state.activePath)
    const run = useRun.getState()
    run.setOpen(true)
    if (!tab) return
    const lang = toRunnerLang(detectLanguage(tab.path))
    if (lang !== 'cpp' && lang !== 'python') {
      run.setError('目前支持调试 C++ 和 Python 文件')
      return
    }
    try {
      // 调试读的是磁盘上的源文件，先落盘
      if (isDocumentDirty(tab.path)) {
        const content = documentText(tab.path) ?? ''
        await window.api.writeFile(tab.path, content)
        useWorkspace.getState().markSaved(tab.path, content)
      }
      await window.api.debugStart({
        file: tab.path,
        lang,
        stdin: run.stdin,
        breakpoints: useDebug.getState().breakpoints[tab.path] ?? []
      })
    } catch (e) {
      run.setError(`无法开始调试：${e instanceof Error ? e.message : String(e)}`)
    }
  }, [])

  useEffect(() => {
    let alive = true
    void window.api
      .debugState()
      .then((snapshot) => {
        if (alive) useDebug.getState().setSnapshot(snapshot)
      })
      .catch(() => {})
    const off = window.api.onDebugState((snapshot) => {
      useDebug.getState().setSnapshot(snapshot)
    })
    return () => {
      alive = false
      off()
    }
  }, [])

  useEffect(() => {
    void initSync()
  }, [initSync])

  useEffect(() => {
    void initLsp()
  }, [initLsp])

  useEffect(() => {
    void initUpdate()
  }, [initUpdate])

  // 外部改动（git pull、脚本生成、OJ 建题）后文件树自动跟上，不用手动重开目录
  useEffect(() => {
    return window.api.onTreeChanged(() => {
      void useWorkspace.getState().refreshTree()
    })
  }, [])

  useEffect(() => {
    let cancelled = false
    void window.api
      .detectToolchains()
      .then((list) => {
        if (!cancelled) setToolchains(list)
      })
      .catch(() => {
        // 探测失败就让运行按钮保持禁用，不影响编辑
      })
    return () => {
      cancelled = true
    }
  }, [setToolchains])

  // 启动时恢复现场：主进程已按下 session.root 打开目录，这里把标签接回去
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const currentRoot = await window.api.getRoot()
        if (!currentRoot || cancelled) return
        const restoredTree = await window.api.loadTree()
        if (cancelled) return
        setWorkspace(currentRoot, basename(currentRoot), restoredTree)

        const session = await window.api.loadSession()
        if (!session || session.root !== currentRoot) return
        // 用户已经开始翻文件了就别再覆盖他的现场
        if (useWorkspace.getState().tabs.length > 0) return
        for (const path of session.tabs) {
          if (cancelled) return
          try {
            const file = await window.api.readFile(path)
            openTab(file.path, basename(file.path), file.content)
          } catch {
            // 文件被删/改名就跳过，不阻塞启动
          }
        }
        if (session.active) activate(session.active)
        if (session.cursor) setRestoreCursor(session.cursor)
      } catch {
        // 恢复失败不影响正常启动
      }
    })()
    return () => {
      cancelled = true
    }
  }, [activate, openTab, setRestoreCursor, setWorkspace])

  // 现场持久化：路径变了才写，打字不触发
  const tabPathsKey = tabs.map((t) => t.path).join('|')
  useEffect(() => {
    if (!root) return
    const timer = setTimeout(() => {
      const { line, column } = useCursor.getState()
      void window.api.saveSession({
        version: 1,
        root,
        tabs: tabPathsKey ? tabPathsKey.split('|') : [],
        active: activePath,
        cursor: activePath ? { path: activePath, line, column } : null
      })
    }, 600)
    return () => clearTimeout(timer)
  }, [root, tabPathsKey, activePath])

  // 光标单独持久化：连续移动不写盘，停下 1s 记一次，重启能接着上次的位置
  useEffect(() => {
    if (!root) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const unsubscribe = useCursor.subscribe(() => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => {
        timer = null
        const state = useWorkspace.getState()
        const { line, column } = useCursor.getState()
        void window.api.saveSession({
          version: 1,
          root,
          tabs: state.tabs.map((t) => t.path),
          active: state.activePath,
          cursor: state.activePath ? { path: state.activePath, line, column } : null
        })
      }, 1000)
    })
    return () => {
      unsubscribe()
      if (timer) clearTimeout(timer)
    }
  }, [root])

  const files = useMemo(() => flattenFiles(tree), [tree])

  const lspError = lspStatuses.some((status) => status.state === 'error')
  const lspBusy = lspStatuses.some(
    (status) => status.state === 'starting' || status.state === 'indexing'
  )
  const lspReady = lspStatuses.some((status) => status.state === 'ready')
  const lspState = lspError ? 'error' : lspBusy ? 'indexing' : lspReady ? 'ready' : 'unavailable'
  const lspTitle = lspStatuses.length
    ? lspStatuses.map((status) => `${status.label}: ${status.message}`).join('；')
    : '语言服务未检测'

  const updateState = updateStatus?.state ?? 'idle'
  const showUpdateBadge = updateState !== 'idle' && updateState !== 'disabled'
  const updateLabel =
    updateState === 'available'
      ? `更新 v${updateStatus?.version ?? ''}`
      : updateState === 'downloading'
        ? `更新 ${updateStatus?.percent ?? 0}%`
        : updateState === 'downloaded'
          ? '待安装'
          : updateState === 'checking'
            ? '检查中'
            : updateState === 'error'
              ? '更新失败'
              : ''

  const commands: PaletteItem[] = useMemo(
    () => [
      { id: 'open-folder', label: '打开目录…', hint: 'Ctrl+O', run: () => void openFolder() },
      { id: 'save', label: '保存当前文件', hint: 'Ctrl+S', run: () => void save() },
      { id: 'run', label: '运行当前文件', hint: 'Ctrl+Enter', run: () => void runActive() },
      { id: 'debug', label: '调试当前文件', hint: 'F5', run: () => void startDebug() },
      {
        id: 'debug-stop',
        label: '停止调试',
        hint: 'Shift+F5',
        run: () => void window.api.debugStop().catch(() => {})
      },
      {
        id: 'toggle-run',
        label: runOpen ? '收起运行面板' : '展开运行面板',
        run: () => useRun.getState().toggle()
      },
      {
        id: 'close-tab',
        label: '关闭当前标签',
        hint: 'Ctrl+W',
        run: () => activePath && closeTabWithGuard(activePath)
      },
      { id: 'close-all', label: '关闭全部标签', run: () => closeAll() },
      {
        id: 'quick-open',
        label: '快速打开文件…',
        hint: 'Ctrl+P',
        run: () => setPalette('file')
      },
      { id: 'settings', label: '设置…', hint: 'Ctrl+,', run: () => setSettingsOpen(true) },
      { id: 'lsp-panel', label: '语言服务设置…', run: () => setLspOpen(true) },
      { id: 'lsp-restart', label: '重启语言服务', run: () => void restartLsp() },
      {
        id: 'update-check',
        label: '检查更新…',
        run: () => {
          void checkUpdate()
          setUpdateOpen(true)
        }
      }
    ],
    [
      activePath,
      checkUpdate,
      closeAll,
      closeTabWithGuard,
      openFolder,
      restartLsp,
      runActive,
      runOpen,
      save,
      setLspOpen,
      setUpdateOpen,
      startDebug
    ]
  )

  const fileItems: PaletteItem[] = useMemo(
    () =>
      files.map((f) => ({
        id: f.path,
        label: f.name,
        hint: root ? f.path.slice(root.length + 1) : f.path,
        run: () => void openFile(f)
      })),
    [files, openFile, root]
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      const mod = e.ctrlKey || e.metaKey
      if (!mod) {
        if (e.key === 'F5') {
          e.preventDefault()
          const status = useDebug.getState().snapshot.status
          if (e.shiftKey) {
            void window.api.debugStop().catch(() => {})
          } else if (status === 'paused') {
            void window.api.debugCommand('continue').catch(() => {})
          } else if (status !== 'starting' && status !== 'running') {
            void startDebug()
          }
        } else if (e.key === 'F10' && useDebug.getState().snapshot.status === 'paused') {
          e.preventDefault()
          void window.api.debugCommand('next').catch(() => {})
        } else if (e.key === 'F11' && useDebug.getState().snapshot.status === 'paused') {
          e.preventDefault()
          void window.api.debugCommand('step').catch(() => {})
        }
        return
      }
      const key = e.key.toLowerCase()
      if (key === 'enter') {
        e.preventDefault()
        void runActive()
      } else if (key === 'o') {
        e.preventDefault()
        void openFolder()
      } else if (key === 'p' && e.shiftKey) {
        e.preventDefault()
        setPalette('command')
      } else if (key === 'p') {
        e.preventDefault()
        setPalette('file')
      } else if (key === 'w') {
        e.preventDefault()
        if (activePath) closeTabWithGuard(activePath)
      } else if (key === 'f' && e.shiftKey) {
        e.preventDefault()
        setSide('search')
      } else if (key === ',') {
        e.preventDefault()
        setSettingsOpen(true)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activePath, closeTabWithGuard, openFolder, runActive, startDebug])

  const language = active ? LANGUAGE_LABEL[detectLanguage(active.path)] ?? '纯文本' : ''
  const relPath = active && root ? active.path.slice(root.length + 1) : ''
  const dirty = active?.dirty ?? false

  return (
    <div className="app">
      <header className="titlebar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
              <path
                d="M3.6 12.6 8 3.4l4.4 9.2M5.6 9.4h4.8"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="brand-name">
            Algo<span className="brand-accent"> Studio</span>
          </span>
        </div>
        <div className="titlebar-file">
          {active ? active.name : ''}
          {dirty ? <span className="dot">●</span> : null}
        </div>
      </header>

      <div className="body">
        <aside
          className="sidebar"
          style={{ width: sidebarWidth, flexBasis: sidebarWidth }}
          data-testid="sidebar"
        >
          <div className="side-tabs">
            <button
              className={`side-tab${side === 'files' ? ' is-active' : ''}`}
              onClick={() => setSide('files')}
            >
              <Icon kind="folder" size={13} />
              <span>文件</span>
            </button>
            <button
              className={`side-tab${side === 'search' ? ' is-active' : ''}`}
              onClick={() => setSide('search')}
              title="在工作区中搜索 (Ctrl+Shift+F)"
            >
              <Icon kind="search" size={13} />
              <span>搜索</span>
            </button>
            <button
              className={`side-tab${side === 'oj' ? ' is-active' : ''}`}
              onClick={() => setSide('oj')}
            >
              <Icon kind="book" size={13} />
              <span>题库</span>
            </button>
            <span className="side-tabs-spacer" />
            <button
              className="ghost-btn icon-btn"
              onClick={() => void useWorkspace.getState().refreshTree()}
              title="刷新文件树"
              aria-label="刷新文件树"
            >
              <Icon kind="refresh" size={13} />
            </button>
            <button
              className="ghost-btn icon-btn"
              onClick={() => void openFolder()}
              title="打开目录 (Ctrl+O)"
              aria-label="打开目录"
            >
              <Icon kind="folder-open" size={13} />
            </button>
          </div>
          {side === 'files' ? (
            tree.length > 0 ? (
              <FileTree
                key={rootName ?? ''}
                tree={tree}
                rootName={rootName ?? ''}
                currentPath={activePath}
                onOpen={openFile}
                actions={{
                  onCreate: (parent, kind) => setPrompt({ mode: 'create', kind, parent }),
                  onRename: (node) => setPrompt({ mode: 'rename', node }),
                  onTrash: (node) => void trashNode(node),
                  onReveal: revealNode
                }}
              />
            ) : (
              <div className="sidebar-empty">
                <p>还没有打开目录</p>
                <button className="primary-btn" onClick={() => void openFolder()}>
                  选择刷题目录
                </button>
              </div>
            )
          ) : side === 'search' ? (
            <SearchPanel
              key={rootName ?? ''}
              rootName={rootName}
              onOpen={(path, line, column) => void openSearchHit(path, line, column)}
            />
          ) : (
            <ProblemPanel />
          )}
        </aside>

        <Splitter
          orientation="vertical"
          value={sidebarWidth}
          min={SIDEBAR_MIN}
          max={SIDEBAR_MAX}
          defaultValue={DEFAULT_LAYOUT.sidebarWidth}
          onChange={setSidebarWidth}
          label="调整侧栏宽度"
          testId="splitter-sidebar"
        />

        <main className="main">
          <div className="tabbar-row">
            <Tabs
              tabs={tabs}
              activePath={activePath}
              onActivate={activate}
              onClose={closeTabWithGuard}
            />
            <button
              className="tabbar-run"
              disabled={!canRun}
              title={disabledReason ?? 'Ctrl+Enter'}
              onClick={() => void runActive()}
              data-testid="run-inline"
            >
              <Icon kind="play" size={12} />
              <span>运行</span>
            </button>
          </div>
          <Editor
            tabs={tabs}
            tab={active}
            restoreCursor={restoreCursor}
            onSave={() => void save()}
            onRun={() => void runActive()}
            onCursorRestored={consumeRestoreCursor}
            onOpenLocation={(location) => void openLocation(location)}
            onMessage={notify}
          />
          {runOpen && (
            <Splitter
              orientation="horizontal"
              value={runHeight}
              min={RUN_MIN}
              max={RUN_MAX}
              defaultValue={DEFAULT_LAYOUT.runHeight}
              onChange={setRunHeight}
              label="调整运行面板高度"
              testId="splitter-run"
            />
          )}
          <RunPanel
            canRun={canRun}
            disabledReason={disabledReason}
            onRun={() => void runActive()}
            canDebug={canDebug}
            debugDisabledReason={debugDisabledReason}
            onDebug={() => void startDebug()}
            height={runHeight}
          />
        </main>
      </div>

      <footer className="statusbar">
        <span className="status-path">
          {error ? <span className="status-error">{error}</span> : relPath || '就绪'}
        </span>
        <span className="status-right">
          {showUpdateBadge && (
            <button
              className={`status-item sync-badge update-badge is-${updateState}`}
              title={updateStatus?.message ?? '更新'}
              onClick={() => setUpdateOpen(true)}
              data-testid="update-badge"
            >
              {updateLabel}
            </button>
          )}
          <button
            className="status-item sync-badge settings-badge"
            title="设置：外观、编辑器、语言服务、同步、更新"
            onClick={() => setSettingsOpen(true)}
            data-testid="settings-badge"
          >
            设置
          </button>
          <button
            className={`status-item sync-badge lsp-badge is-${lspState}`}
            title={lspTitle}
            onClick={() => setLspOpen(true)}
            data-testid="lsp-badge"
          >
            LSP
          </button>
          <button
            className={`status-item sync-badge is-${syncStatus?.state ?? 'disabled'}`}
            title={syncStatus?.message ?? '同步未配置'}
            onClick={() => setSyncOpen(true)}
            data-testid="sync-badge"
          >
            {SYNC_LABEL[syncStatus?.state ?? 'disabled']}
          </button>
          <span className="status-item is-muted">{tabs.length} 个标签</span>
          <span className="status-item is-muted">{language}</span>
          <CursorPosition />
          <span className="status-item is-muted">UTF-8</span>
        </span>
      </footer>

      {settingsOpen && (
        <SettingsPanel
          onClose={() => setSettingsOpen(false)}
          onOpenLsp={() => setLspOpen(true)}
          onOpenSync={() => setSyncOpen(true)}
          onOpenUpdate={() => setUpdateOpen(true)}
        />
      )}
      {syncOpen && <SyncPanel onClose={() => setSyncOpen(false)} />}
      {lspOpen && <LspPanel onClose={() => setLspOpen(false)} />}
      {updateOpen && <UpdatePanel onClose={() => setUpdateOpen(false)} />}

      <Palette
        open={palette === 'command'}
        placeholder="输入命令…"
        items={commands}
        onClose={() => setPalette(null)}
      />
      <Palette
        open={palette === 'file'}
        placeholder="按文件名搜索…"
        items={fileItems}
        emptyText={tree.length ? '没有匹配的文件' : '先打开一个目录'}
        onClose={() => setPalette(null)}
      />

      {prompt ? (
        <EntryPrompt
          title={
            prompt.mode === 'create'
              ? prompt.kind === 'file'
                ? '新建文件'
                : '新建文件夹'
              : '重命名'
          }
          initial={prompt.mode === 'rename' ? prompt.node.name : ''}
          confirmLabel={prompt.mode === 'create' ? '创建' : '改名'}
          onSubmit={submitEntry}
          onCancel={() => setPrompt(null)}
        />
      ) : null}

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  )
}
