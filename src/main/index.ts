import { app, BrowserWindow, Menu, shell } from 'electron'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { registerWorkspaceIpc, openWorkspace } from './ipc/workspace'

const isDev = !app.isPackaged
/** 冒烟模式：不开窗、截图到 out/smoke.png 后立即退出，用于 CI 与本地回归 */
const isSmoke = process.env['ALGO_SMOKE'] === '1'

function createWindow(): BrowserWindow {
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
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false
    }
  })

  win.once('ready-to-show', () => {
    if (!isSmoke) win.show()
  })

  // 外部链接一律交给系统浏览器，绝不在应用内打开
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })

  if (isSmoke) runSmokeTest(win)

  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (isDev && devUrl) {
    win.loadURL(devUrl)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

/** 渲染进程一旦抛错，冒烟必须失败，而不是截一张“看起来正常”的空图 */
function runSmokeTest(win: BrowserWindow): void {
  const wc = win.webContents as unknown as NodeJS.EventEmitter & {
    capturePage: () => Promise<{ toPNG: () => Buffer }>
    executeJavaScript: (code: string) => Promise<unknown>
  }
  let rendererError: string | null = null

  wc.on('console-message', (...args: unknown[]) => {
    // Electron 新版是 (event, { level, message })，旧版是 (event, level, message, ...)
    let level = 'info'
    let message = ''
    const detail = args.find(
      (a) => a !== null && typeof a === 'object' && 'message' in (a as Record<string, unknown>)
    ) as { level?: string; message?: string } | undefined
    if (detail) {
      level = String(detail.level ?? 'info')
      message = String(detail.message ?? '')
    } else if (typeof args[1] === 'number') {
      message = String(args[2] ?? '')
    }
    const line = `[smoke][console:${level}] ${message}`
    if (level === 'error') rendererError ??= line
    console.log(line)
  })

  wc.once('did-fail-load', (...args: unknown[]) => {
    const [, code, desc, url] = args as [unknown, number, string, string]
    rendererError = `did-fail-load ${code} ${desc} ${url}`
  })

  wc.once('did-finish-load', () => {
    setTimeout(async () => {
      try {
        // 让冒烟真正走一遍「点开文件」，而不是只截一张空壳界面
        if (process.env['ALGO_SMOKE_OPEN_FIRST'] === '1') {
          const clicked = await wc.executeJavaScript(
            `(() => { const el = document.querySelector('[data-type="file"]'); if (!el) return false; el.click(); return true })()`
          )
          console.log(`[smoke] 点击首个文件: ${clicked ? 'ok' : '未找到文件节点'}`)
          await new Promise((r) => setTimeout(r, 1200))
        }
        const image = await wc.capturePage()
        const outPath = join(app.getAppPath(), 'out', 'smoke.png')
        await writeFile(outPath, image.toPNG())
        console.log(`[smoke] captured ${outPath}`)
      } catch (err) {
        rendererError ??= `capture failed: ${String(err)}`
      }
      if (rendererError) {
        console.error(`[smoke] FAILED: ${rendererError}`)
        app.exit(1)
      } else {
        console.log('[smoke] PASSED')
        app.exit(0)
      }
    }, 2500)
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
    registerWorkspaceIpc()

    // 启动时预置工作区：冒烟测试用它注入 fixture，M1 的「恢复上次目录」也走这条路径
    const presetDir = process.env['ALGO_OPEN_DIR']
    if (presetDir) {
      try {
        await openWorkspace(presetDir)
        console.log(`[workspace] 预设目录已打开: ${presetDir}`)
      } catch (err) {
        console.error(`[workspace] 预设目录打开失败: ${String(err)}`)
      }
    }

    createWindow()

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow()
    })
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
