import { app, BrowserWindow, Menu, shell } from 'electron'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { registerWorkspaceIpc, openWorkspace } from './ipc/workspace'
import { registerSessionIpc, readSession } from './ipc/session'
import { registerRunnerIpc } from './ipc/runner'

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

/**
 * 把当前画面截到文件。
 * 隐藏窗口的合成器不会因为 DOM 变化就重绘，capturePage 经常截到上一帧（标签数对不上就是这么来的）；
 * 优先走 CDP 的 Page.captureScreenshot（直接从渲染器出图），失败再退回 capturePage。
 */
async function captureToFile(
  wc: {
    capturePage: () => Promise<{ toPNG: () => Buffer }>
    debugger: {
      attach: (v: string) => void
      detach: () => void
      sendCommand: (m: string, p?: unknown) => Promise<unknown>
    }
  },
  target: string
): Promise<void> {
  try {
    wc.debugger.attach('1.3')
    const result = (await wc.debugger.sendCommand('Page.captureScreenshot', {
      format: 'png'
    })) as { data: string }
    await writeFile(target, Buffer.from(result.data, 'base64'))
    return
  } catch (err) {
    console.warn(`[smoke] CDP 截图失败，回退 capturePage: ${String(err)}`)
  } finally {
    try {
      wc.debugger.detach()
    } catch {
      // 本来就没挂上，忽略
    }
  }
  const image = await wc.capturePage()
  await writeFile(target, image.toPNG())
}

/** 渲染进程一旦抛错，冒烟必须失败，而不是截一张“看起来正常”的空图 */
function runSmokeTest(win: BrowserWindow): void {
  const wc = win.webContents as unknown as NodeJS.EventEmitter & {
    capturePage: () => Promise<{ toPNG: () => Buffer }>
    executeJavaScript: (code: string) => Promise<unknown>
    debugger: { attach: (v: string) => void; detach: () => void; sendCommand: (m: string, p?: unknown) => Promise<unknown> }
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

  // 任何一步卡住都必须有个总闸：冒烟挂死比冒烟失败更难查
  let finished = false
  const finish = (code: number): void => {
    if (finished) return
    finished = true
    app.exit(code)
  }
  const watchdog = setTimeout(() => {
    console.error('[smoke] 超过 120s 未完成，强制退出')
    finish(2)
  }, 120_000)

  wc.once('did-finish-load', () => {
    setTimeout(() => {
      void (async () => {
        // 让冒烟真正走一遍「点开若干个文件」，而不是只截一张空壳界面
        const clickCount = Number(process.env['ALGO_SMOKE_CLICK_FILES'] ?? '0')
        if (clickCount > 0) {
          for (let i = 0; i < clickCount; i++) {
            const clicked = await wc.executeJavaScript(
              `(() => { const els = [...document.querySelectorAll('[data-type="file"]')]; const el = els[${i}]; if (!el) return false; el.click(); return true })()`
            )
            console.log(`[smoke] 打开第 ${i + 1} 个文件: ${clicked ? 'ok' : '无更多文件节点'}`)
            await new Promise((r) => setTimeout(r, 700))
          }
        }
        // 诊断用：把任意表达式丢进渲染进程跑一遍并打日志
        const evalCode = process.env['ALGO_SMOKE_EVAL']
        if (evalCode) {
          const result = await wc.executeJavaScript(evalCode)
          console.log(`[smoke][eval] ${JSON.stringify(result)}`)
        }
        const tabCount = await wc.executeJavaScript(
          `document.querySelectorAll('[data-tab]').length`
        )
        console.log(`[smoke] 标签数: ${tabCount}`)

        await captureToFile(wc, join(app.getAppPath(), 'out', 'smoke.png'))
        console.log('[smoke] captured out/smoke.png')

        // 再开一次命令面板，验证它不只是写在代码里
        if (process.env['ALGO_SMOKE_PALETTE'] === '1') {
          await wc.executeJavaScript(
            `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'P', ctrlKey: true, shiftKey: true, cancelable: true, bubbles: true }))`
          )
          await new Promise((r) => setTimeout(r, 600))
          const opened = await wc.executeJavaScript(
            `Boolean(document.querySelector('.palette-input'))`
          )
          console.log(`[smoke] 命令面板打开: ${opened}`)
          if (!opened) rendererError ??= '命令面板未打开'
          await captureToFile(wc, join(app.getAppPath(), 'out', 'smoke-palette.png'))
          console.log('[smoke] captured out/smoke-palette.png')
          // 关掉面板，否则后面的截图全是它盖在上面
          await wc.executeJavaScript(
            `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`
          )
          await new Promise((r) => setTimeout(r, 300))
        }

        // 端到端跑一次真实程序：切文件 -> 开面板 -> 填样例 -> 点运行 -> 等判决 -> 截图
        if (process.env['ALGO_SMOKE_RUN'] === '1') {
          // 先切到 answer.py（Python 程序，不用编译，跑的路径最短）。
          // 顺序很重要：如果先点运行，跑的会是 C++ 那个文件，bits/stdc++.h 编译要好几秒，
          // 期间按钮一直是「运行中…」，后续点击全被吞掉。
          const switched = await wc.executeJavaScript(`(() => {
            const el = [...document.querySelectorAll('[data-type="file"]')]
              .find((e) => (e.getAttribute('data-path') || '').endsWith('answer.py'))
            if (!el) return false
            el.click()
            return true
          })()`)
          console.log(`[smoke] 切到 answer.py: ${switched}`)
          await new Promise((r) => setTimeout(r, 800))
          const activeTab = await wc.executeJavaScript(
            `document.querySelector('.tab.is-active')?.getAttribute('data-tab') ?? '(无)'`
          )
          console.log(`[smoke] 当前标签: ${activeTab}`)

          console.log('[smoke] step: 打开运行面板')
          const openedPanel = await wc.executeJavaScript(
            `(() => { const b = document.querySelector('[data-testid="run-inline"]'); if (!b) return false; b.click(); return true })()`
          )
          console.log(`[smoke] 运行按钮: ${openedPanel}`)

          // 等第一次空跑结束（按钮从「运行中…」恢复），否则下一次点击会被 disabled 吞掉
          let idle = false
          for (let i = 0; i < 40 && !idle; i++) {
            await new Promise((r) => setTimeout(r, 250))
            idle = (await wc.executeJavaScript(
              `(() => { const b = document.querySelector('[data-testid="run-button"]'); return b ? !b.disabled : false })()`
            )) as boolean
          }
          console.log(`[smoke] 空跑结束: ${idle}`)

          const filled = await wc.executeJavaScript(`(() => {
            const setValue = (el, v) => {
              const proto = HTMLTextAreaElement.prototype
              Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v)
              el.dispatchEvent(new Event('input', { bubbles: true }))
            }
            const stdin = document.querySelector('[data-testid="run-stdin"]')
            const expected = document.querySelector('[data-testid="run-expected"]')
            if (!stdin || !expected) return false
            setValue(stdin, '1 2')
            setValue(expected, '3')
            return true
          })()`)
          console.log(`[smoke] 填写样例: ${filled}`)
          await new Promise((r) => setTimeout(r, 300))

          console.log('[smoke] step: 点击运行')
          const beforeRun = await wc.executeJavaScript(
            `(() => { const b = document.querySelector('[data-testid="run-button"]'); return b ? { disabled: b.disabled, label: b.textContent } : null })()`
          )
          console.log(`[smoke] 运钮状态: ${JSON.stringify(beforeRun)}`)
          await wc.executeJavaScript(
            `document.querySelector('[data-testid="run-button"]')?.click()`
          )

          let verdict = ''
          for (let i = 0; i < 40; i++) {
            await new Promise((r) => setTimeout(r, 300))
            const next = (await wc.executeJavaScript(
              `document.querySelector('[data-testid="run-status"]')?.textContent ?? ''`
            )) as string
            if (next) verdict = next
            if (verdict.includes('AC')) break
          }
          console.log(`[smoke] 运行判决: ${verdict || '(无)'}`)
          if (!verdict.includes('AC')) rendererError ??= `样例运行未通过: ${verdict || '没有结果'}`

          await captureToFile(wc, join(app.getAppPath(), 'out', 'smoke-run.png'))
          console.log('[smoke] captured out/smoke-run.png')
        }
      })()
        .catch((err) => {
          rendererError ??= `冒烟异常: ${String(err)}`
        })
        .finally(() => {
          clearTimeout(watchdog)
          if (rendererError) {
            console.error(`[smoke] FAILED: ${rendererError}`)
            finish(1)
          } else {
            console.log('[smoke] PASSED')
            finish(0)
          }
        })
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
    registerSessionIpc()
    registerRunnerIpc()

    // 启动时预置工作区：冒烟测试用它注入 fixture，其余情况恢复上次目录
    const presetDir = process.env['ALGO_OPEN_DIR']
    const restoreDir = presetDir ?? (await readSession())?.root ?? null
    if (restoreDir) {
      try {
        await openWorkspace(restoreDir)
        console.log(`[workspace] 已打开目录: ${restoreDir}`)
      } catch (err) {
        console.error(`[workspace] 目录打开失败: ${String(err)}`)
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
