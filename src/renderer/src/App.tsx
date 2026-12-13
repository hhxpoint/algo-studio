import { useCallback, useEffect, useMemo, useState } from 'react'
import Editor from './editor/Editor'
import FileTree from './components/FileTree'
import Tabs from './components/Tabs'
import Palette, { type PaletteItem } from './components/Palette'
import RunPanel from './components/RunPanel'
import ProblemPanel from './components/ProblemPanel'
import SyncPanel from './components/SyncPanel'
import LspPanel from './components/LspPanel'
import UpdatePanel from './components/UpdatePanel'
import Splitter from './components/Splitter'
import ThemePanel from './components/ThemePanel'
import { useActiveTab, useWorkspace } from './state/store'
import { documentText, isDocumentDirty } from './state/documents'
import { useCursor } from './state/statusStore'
import { useRun } from './state/runStore'
import { useSync } from './state/syncStore'
import { useLsp } from './state/lspStore'
import { useUpdate } from './state/updateStore'
import { useUi } from './state/uiStore'
import {
  DEFAULT_LAYOUT,
  RUN_MAX,
  RUN_MIN,
  SIDEBAR_MAX,
  SIDEBAR_MIN
} from './theme/themes'
import { detectLanguage, LANGUAGE_LABEL, toRunnerLang } from './utils/language'
import { basename } from './utils/path'
import { errorText } from './utils/errors'
import type { LspLocation, LspStatus } from '../../shared/lsp'
import type { UpdateStatus } from '../../shared/update'
import type { TreeNode } from './types'

type PaletteMode = 'command' | 'file' | null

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

/** 有未保存修改的文件路径。每次都从 store 现取：保存期间列表可能已经变了 */
function dirtyPaths(): string[] {
  return useWorkspace.getState().tabs.filter((tab) => tab.dirty).map((tab) => tab.path)
}

/** 光标单独订阅：它每次按键都变，不能让整个 App 跟着重渲染 */
function CursorPosition() {
  const line = useCursor((s) => s.line)
  const column = useCursor((s) => s.column)
  return (
    <span>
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
  const [side, setSide] = useState<'files' | 'oj'>('files')
  const [themeOpen, setThemeOpen] = useState(false)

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

  /** 把一个文档写盘。不要求它是活动标签：关窗口前的「保存并关闭」要能一次存好几个 */
  const saveDocument = useCallback(
    async (path: string): Promise<number> => {
      const content = documentText(path)
      if (content === undefined) throw new Error('文档已经关闭')
      const res = await window.api.writeFile(path, content)
      // 写盘期间继续打字的那些改动仍然算没保存：以真正写下去的内容为基线
      markSaved(path, content)
      void window.api.lspSync({ file: path, content }).catch(() => {})
      return res.bytes
    },
    [markSaved]
  )

  const save = useCallback(async () => {
    const path = useWorkspace.getState().activePath
    if (!path) return
    try {
      const bytes = await saveDocument(path)
      notify(`已保存 · ${(bytes / 1024).toFixed(1)} KB`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [notify, saveDocument])

  /** 把给定的文件逐个写盘，返回没存下来的。一个失败不牵连其余的：能救回来的都救 */
  const saveEach = useCallback(
    async (paths: string[]): Promise<{ path: string; message: string }[]> => {
      const failed: { path: string; message: string }[] = []
      for (const path of paths) {
        try {
          await saveDocument(path)
        } catch (e) {
          failed.push({ path, message: errorText(e) })
        }
      }
      return failed
    },
    [saveDocument]
  )

  // 关窗口、退出应用、安装更新之前，主进程会先来问一句。
  // 保存失败的文件名带回去，主进程据此决定要不要再问一次「仍然关闭？」。
  useEffect(
    () =>
      window.api.onCloseRequest(async (action) => {
        if (action === 'check') return { dirty: dirtyPaths().length }
        const failed = await saveEach(dirtyPaths())
        const remaining = dirtyPaths().length
        // 保存期间又敲了字：不算出错，但也绝不能当成「都存好了」
        if (failed.length === 0 && remaining > 0) {
          return { dirty: remaining, error: '保存过程中文件又有新的修改' }
        }
        const first = failed[0]
        return { dirty: remaining, error: first ? `${basename(first.path)}：${first.message}` : null }
      }),
    [saveEach]
  )

  /**
   * 做会丢掉未保存修改的事之前先问清楚（关闭全部标签、切换目录）。
   * 返回 true 表示可以继续。两条路：先全部保存，或者明确放弃；拿不准就什么都不做。
   */
  const confirmDiscardingUnsaved = useCallback(
    async (action: string): Promise<boolean> => {
      const dirty = dirtyPaths().length
      if (dirty === 0) return true
      const saveFirst = window.confirm(
        `${dirty} 个文件有未保存的修改。\n\n确定 = 先保存，再${action}\n取消 = 不保存（会再确认一次）`
      )
      if (saveFirst) {
        const failed = await saveEach(dirtyPaths())
        // 有文件存不下来就不往下走，修改留在编辑器里
        if (failed.length > 0) {
          setError(`有 ${failed.length} 个文件没能保存：${failed.map((f) => basename(f.path)).join('、')}`)
          return false
        }
        return true
      }
      return window.confirm(
        `放弃这 ${dirty} 个文件的修改并${action}？\n\n确定 = 放弃并${action}\n取消 = 什么都不做`
      )
    },
    [saveEach]
  )

  const openFolder = useCallback(async () => {
    // 先处理未保存的修改，再弹目录对话框：目录一旦选了，主进程那边就已经切换过去了
    if (!(await confirmDiscardingUnsaved('切换目录'))) return
    try {
      const info = await window.api.openFolder()
      if (!info) return
      closeAll()
      setWorkspace(info.root, info.name, info.tree)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }, [closeAll, confirmDiscardingUnsaved, setWorkspace])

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

  const runActive = useCallback(async () => {
    const state = useWorkspace.getState()
    const tab = state.tabs.find((t) => t.path === state.activePath)
    const run = useRun.getState()
    run.setOpen(true)
    if (!tab) return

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
      {
        id: 'close-all',
        label: '关闭全部标签',
        // 和单个标签一样：有没保存的修改就先问，别一键全丢
        run: () => void confirmDiscardingUnsaved('关闭全部标签').then((ok) => ok && closeAll())
      },
      {
        id: 'quick-open',
        label: '快速打开文件…',
        hint: 'Ctrl+P',
        run: () => setPalette('file')
      },
      { id: 'appearance', label: '外观与主题…', hint: '拖拽分栏 / 换主题', run: () => setThemeOpen(true) },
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
      confirmDiscardingUnsaved,
      openFolder,
      restartLsp,
      runActive,
      runOpen,
      save,
      setLspOpen,
      setUpdateOpen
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
      if (!mod) return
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
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activePath, closeTabWithGuard, openFolder, runActive])

  const language = active ? LANGUAGE_LABEL[detectLanguage(active.path)] ?? '纯文本' : ''
  const relPath = active && root ? active.path.slice(root.length + 1) : ''
  const dirty = active?.dirty ?? false

  return (
    <div className="app">
      <header className="titlebar">
        <div className="brand">
          Algo<span>Studio</span>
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
              文件
            </button>
            <button
              className={`side-tab${side === 'oj' ? ' is-active' : ''}`}
              onClick={() => setSide('oj')}
            >
              题库
            </button>
            <span className="side-tabs-spacer" />
            <button
              className="ghost-btn"
              onClick={() => void useWorkspace.getState().refreshTree()}
              title="刷新文件树"
            >
              ⟳
            </button>
            <button className="ghost-btn" onClick={() => void openFolder()} title="Ctrl+O">
              打开
            </button>
          </div>
          {side === 'files' ? (
            tree.length > 0 ? (
              <FileTree
                key={root ?? ''}
                tree={tree}
                rootName={rootName ?? ''}
                currentPath={activePath}
                onOpen={openFile}
              />
            ) : (
              <div className="sidebar-empty">
                <p>还没有打开目录</p>
                <button className="primary-btn" onClick={() => void openFolder()}>
                  选择刷题目录
                </button>
              </div>
            )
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
              ▶ 运行
            </button>
          </div>
          <Editor
            tabs={tabs}
            tab={active}
            restoreCursor={restoreCursor}
            onSave={() => void save()}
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
              className={`sync-badge update-badge is-${updateState}`}
              title={updateStatus?.message ?? '更新'}
              onClick={() => setUpdateOpen(true)}
              data-testid="update-badge"
            >
              {updateLabel}
            </button>
          )}
          <button
            className="sync-badge theme-badge"
            title="主题、强调色与布局"
            onClick={() => setThemeOpen(true)}
            data-testid="theme-badge"
          >
            外观
          </button>
          <button
            className={`sync-badge lsp-badge is-${lspState}`}
            title={lspTitle}
            onClick={() => setLspOpen(true)}
            data-testid="lsp-badge"
          >
            LSP
          </button>
          <button
            className={`sync-badge is-${syncStatus?.state ?? 'disabled'}`}
            title={syncStatus?.message ?? '同步未配置'}
            onClick={() => setSyncOpen(true)}
            data-testid="sync-badge"
          >
            {SYNC_LABEL[syncStatus?.state ?? 'disabled']}
          </button>
          <span>{tabs.length} 个标签</span>
          <span>{language}</span>
          <CursorPosition />
          <span>UTF-8</span>
        </span>
      </footer>

      {syncOpen && <SyncPanel onClose={() => setSyncOpen(false)} />}
      {lspOpen && <LspPanel onClose={() => setLspOpen(false)} />}
      {updateOpen && <UpdatePanel onClose={() => setUpdateOpen(false)} />}
      {themeOpen && <ThemePanel onClose={() => setThemeOpen(false)} />}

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

      {toast ? <div className="toast">{toast}</div> : null}
    </div>
  )
}
