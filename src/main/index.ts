import { app, BrowserWindow, Menu, session } from 'electron'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isSamePage, registerAppPage } from './core/app-page'
import { testEnv } from './core/test-hooks'
import { openExternal } from './external'
import { handle } from './ipc/guard'
import { registerWorkspaceIpc, openWorkspace, stopWorkspaceWatcher } from './ipc/workspace'
import { registerSessionIpc, sessionRoot } from './ipc/session'
import { registerRunnerIpc } from './ipc/runner'
import { registerOjIpc } from './ipc/oj'
import { registerSyncIpc } from './ipc/sync'
import { registerLspIpc, disposeLsp } from './ipc/lsp'
import { registerUpdateIpc } from './ipc/update'
import { approveQuit, installCloseGuard, registerLifecycleIpc } from './ipc/lifecycle'
import { runSmokeTest, smokeUpdater } from './smoke'
import { loadSettings, startScheduler } from './core/sync/service'

const isDev = !app.isPackaged
/**
 * 冒烟模式：不开窗，在渲染进程里把整套流程走一遍后退出，用于 CI 与本地回归。
 * testEnv 在正式安装包里恒为 undefined，所以用户手里的安装包进不了这条分支。
 */
const isSmoke = testEnv('ALGO_SMOKE') === '1'

/** 应用唯一的入口页面：开发时是 Vite dev server，打包后是 index.html */
function entryUrl(): string {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (isDev && devUrl) return devUrl
  return pathToFileURL(join(__dirname, '../renderer/index.html')).href
}

/**
 * 应用不用摄像头、麦克风、定位、通知、全屏、指针锁定，也不枚举 USB / HID / 串口设备，
 * 这些入口一律关掉。渲染进程即使被攻破，也拿不到它们。
 * 唯一放行的是剪贴板：编辑器的复制、剪切、粘贴要用。
 */
function hardenSession(): void {
  const ses = session.defaultSession
  const clipboardOnly = new Set(['clipboard-read', 'clipboard-sanitized-write', 'deprecated-sync-clipboard-read'])
  const isAllowed = (permission: string): boolean => clipboardOnly.has(permission)
  // 两个处理器要成对设置：Chromium 先做权限检查，被拒后才会发起权限请求
  ses.setPermissionCheckHandler((_webContents, permission) => isAllowed(permission))
  ses.setPermissionRequestHandler((_webContents, permission, callback) => {
    if (!isAllowed(permission)) console.warn(`[permission] 已拒绝: ${permission}`)
    callback(isAllowed(permission))
  })
  ses.setDevicePermissionHandler(() => false)
  // 应用没有下载功能；页面发起的下载一律取消，不给「诱饵下载」留机会
  ses.on('will-download', (event) => {
    event.preventDefault()
    console.warn('[session] 已取消页面发起的下载')
  })
  // 应用不使用 <webview>；即使哪天它被打开，也不允许挂到窗口上
  app.on('web-contents-created', (_event, contents) => {
    contents.on('will-attach-webview', (event) => event.preventDefault())
  })
}

function createWindow(): BrowserWindow {
  const page = entryUrl()
  registerAppPage(page)

  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 940,
    minHeight: 600,
    show: false,
    backgroundColor: '#16181d',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#16181d',
      symbolColor: '#c3c7d1',
      height: 36
    },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      // 渲染进程不可信（题面来自外站）：放进沙箱、隔离上下文、不给 Node。
      // preload 只用 contextBridge 和 ipcRenderer，在沙箱里都能正常工作。
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      // 把文件拖进窗口时不跳转：跳走的话，preload 暴露的能力会跟着页面一起给别人
      navigateOnDragDrop: false
    }
  })

  win.once('ready-to-show', () => {
    if (!isSmoke) win.show()
  })

  // 「新开窗口」一律不批；http(s) 链接交给系统浏览器，绝不在应用内打开
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternal(url)
    return { action: 'deny' }
  })

  // 应用只有一页。窗口内跳到任何别处——题面里的链接、被注入的 location.href、拖进来的文件——
  // 都等于把 preload 暴露的 window.api（读写文件、运行程序）原样带给对方，所以除了自己这一页一律拦下。
  // setWindowOpenHandler 管不到这种跳转：它只处理「新开窗口」。
  win.webContents.on('will-navigate', (details) => {
    if (isSamePage(details.url, page)) return
    details.preventDefault()
    console.error(`[window] 已拦截窗口内跳转: ${details.url}`)
  })

  if (isSmoke) runSmokeTest(win)

  // 关窗口（包括退出应用）之前先确认没有未保存的修改。
  // 「重启并安装」更新走的是另一条路（ipc/update.ts），同样先过这道检查。
  installCloseGuard(win)

  if (page.startsWith('file:')) win.loadFile(join(__dirname, '../renderer/index.html'))
  else win.loadURL(page)

  return win
}

/** 主题切换时同步原生窗口底色和标题栏按钮颜色，避免亮色主题右上角还是黑块 */
function registerWindowChromeIpc(): void {
  handle('ui:window-chrome', (_event, input: unknown) => {
    if (!input || typeof input !== 'object') return
    const chrome = input as { background?: unknown; symbol?: unknown }
    if (
      typeof chrome.background !== 'string' ||
      !/^#[0-9a-f]{6}$/i.test(chrome.background) ||
      typeof chrome.symbol !== 'string' ||
      !/^#[0-9a-f]{6}$/i.test(chrome.symbol)
    ) {
      return
    }
    for (const win of BrowserWindow.getAllWindows()) {
      win.setBackgroundColor(chrome.background)
      if (process.platform === 'win32') {
        try {
          win.setTitleBarOverlay({
            color: chrome.background,
            symbolColor: chrome.symbol,
            height: 36
          })
        } catch {
          // 极旧版本 Electron 没有这个 API；保留默认标题栏颜色
        }
      }
    }
  })
}

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows()
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.hhxpoint.algostudio')
    Menu.setApplicationMenu(null)
    hardenSession()
    registerWindowChromeIpc()
    registerWorkspaceIpc()
    registerSessionIpc()
    registerRunnerIpc()
    registerOjIpc()
    registerSyncIpc()
    registerLspIpc()
    registerUpdateIpc({
      beforeInstall: (event) => approveQuit(event.sender),
      // 冒烟的关闭守卫探针要用一个假的更新器把「重启并安装」这条通道走一遍；平时是 null
      adapter: smokeUpdater()
    })
    registerLifecycleIpc()
    await loadSettings()
    startScheduler()

    // 启动时预置工作区：先授权目录并并行扫描，窗口不用等文件树读完才出现。
    // 上次的目录已经不在了就不恢复（sessionRoot 会判断）。
    const presetDir = testEnv('ALGO_OPEN_DIR')
    const restoreDir = presetDir ?? (await sessionRoot())
    const restoring = restoreDir
      ? openWorkspace(restoreDir)
          .then(() => {
            console.log(`[workspace] 已打开目录: ${restoreDir}`)
          })
          .catch((err) => {
            console.error(`[workspace] 目录打开失败: ${String(err)}`)
          })
      : null

    createWindow()

    if (restoring) await restoring

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('before-quit', () => {
    stopWorkspaceWatcher()
    disposeLsp()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
