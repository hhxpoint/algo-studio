import { app, BrowserWindow, ipcMain, Menu, shell } from 'electron'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import { registerWorkspaceIpc, openWorkspace, stopWorkspaceWatcher } from './ipc/workspace'
import { registerSessionIpc, readSession } from './ipc/session'
import { registerRunnerIpc } from './ipc/runner'
import { registerOjIpc } from './ipc/oj'
import { registerSearchIpc } from './ipc/search'
import { registerDebugIpc, disposeDebug } from './ipc/debug'
import { registerSyncIpc } from './ipc/sync'
import { registerLspIpc, disposeLsp } from './ipc/lsp'
import { registerUpdateIpc } from './ipc/update'
import { loadSettings, startScheduler } from './core/sync/service'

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
    backgroundColor: '#171310',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#171310',
      symbolColor: '#b5a695',
      height: 36
    },
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      spellcheck: false,
      // 冒烟窗口是隐藏的：不关后台节流的话，隐藏窗口不推进 CSS 过渡，也不容易出帧，
      // 截图会停在旧状态甚至等帧超时。产品窗口正常可见，不受影响。
      backgroundThrottling: !isSmoke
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
  const withTimeout = <T>(promise: Promise<T>, ms: number, label: string): Promise<T> =>
    Promise.race([
      promise,
      new Promise<T>((_resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(label)), ms)
        timer.unref?.()
      })
    ])

  try {
    wc.debugger.attach('1.3')
    const result = (await withTimeout(
      wc.debugger.sendCommand('Page.captureScreenshot', { format: 'png' }) as Promise<{ data: string }>,
      15_000,
      'CDP screenshot 超过 15s'
    )) as { data: string }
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
  const image = await withTimeout(wc.capturePage(), 15_000, 'capturePage 超过 15s')
  await writeFile(target, image.toPNG())
}

/** 渲染进程一旦抛错，冒烟必须失败，而不是截一张“看起来正常”的空图 */
/** 主题切换时同步原生窗口底色和标题栏按钮颜色，避免亮色主题右上角还是黑块 */
function registerWindowChromeIpc(): void {
  ipcMain.handle('ui:window-chrome', (_event, input: unknown) => {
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

function runSmokeTest(win: BrowserWindow): void {
  const wc = win.webContents as unknown as NodeJS.EventEmitter & {
    capturePage: () => Promise<{ toPNG: () => Buffer }>
    executeJavaScript: (code: string) => Promise<unknown>
    sendInputEvent: (event: Electron.KeyboardInputEvent) => void
    insertCSS: (css: string) => Promise<string>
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
    console.error('[smoke] 超过 180s 未完成，强制退出')
    finish(2)
  }, 180_000)

  wc.once('did-finish-load', () => {
    setTimeout(() => {
      void (async () => {
        // 隐藏窗口里 Chromium 不推进 CSS 过渡：计算样式和截图会停在过渡起点
        // （例如侧签高亮还留在上一项）。只在冒烟里关掉 transition，动画保留用来正常出帧。
        await wc
          .insertCSS('*, *::before, *::after { transition: none !important; }')
          .catch(() => {})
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
        const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
        const ensureFile = async (suffix: string): Promise<string> => {
          const clicked = await wc.executeJavaScript(`(() => {
            const el = [...document.querySelectorAll('[data-type="file"]')]
              .find((e) => ((e.getAttribute('data-path') || '').toLowerCase()).endsWith(${JSON.stringify(suffix.toLowerCase())}))
            if (!el) return false
            el.click()
            return true
          })()`)
          console.log(`[smoke] 打开 ${suffix}: ${clicked}`)
          await sleep(800)
          return (await wc.executeJavaScript(
            `document.querySelector('.tab.is-active')?.getAttribute('data-tab') ?? ''`
          )) as string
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

        // 基础现场截图先落盘：后面的 LSP / IME 步骤会改变编辑器状态，
        // 这里保证 smoke.png 始终是“打开文件后的稳定画面”。
        const layoutInfo = (await wc.executeJavaScript(`(() => {
          const size = (el) => el ? {
            w: Math.round(el.getBoundingClientRect().width),
            h: Math.round(el.getBoundingClientRect().height),
            display: getComputedStyle(el).display
          } : null
          return {
            window: window.innerWidth,
            host: size(document.querySelector('.editor-host')),
            surface: size(document.querySelector('.editor-surface')),
            monaco: size(document.querySelector('.monaco-editor')),
            minimap: size(document.querySelector('.minimap'))
          }
        })()`)) as { monaco?: { w: number } | null }
        console.log(`[smoke] layout: ${JSON.stringify(layoutInfo)}`)
        if (!layoutInfo.monaco || layoutInfo.monaco.w <= 0) {
          rendererError ??= '编辑器没有拿到有效宽度'
        }
        await captureToFile(wc, join(app.getAppPath(), 'out', 'smoke.png'))
        console.log('[smoke] captured out/smoke.png')

        // 设置：主题、强调色、编辑器设置即时生效、分栏条键盘调整
        if (process.env['ALGO_SMOKE_UI'] === '1') {
          console.log('[smoke] step: 设置面板')
          const openedSettings = await wc.executeJavaScript(
            `(() => { const b = document.querySelector('[data-testid="settings-badge"]'); if (!b) return false; b.click(); return true })()`
          )
          await sleep(400)
          const settingsInfo = (await wc.executeJavaScript(`(() => ({
            panel: Boolean(document.querySelector('[data-testid="settings-panel"]')),
            cards: document.querySelectorAll('.theme-card').length,
            theme: document.documentElement.dataset.theme
          }))()`)) as { panel: boolean; cards: number; theme: string }
          console.log(`[smoke] 设置面板: ${JSON.stringify(settingsInfo)}（入口 ${openedSettings}）`)
          if (!settingsInfo.panel || settingsInfo.cards < 5) {
            rendererError ??= '设置面板或主题卡片没有渲染'
          }

          await wc.executeJavaScript(
            `document.querySelector('[data-testid="theme-dawn"]')?.click()`
          )
          await sleep(500)
          const dawnTheme = (await wc.executeJavaScript(
            `document.documentElement.dataset.theme`
          )) as string
          console.log(`[smoke] 切到亮色主题: ${dawnTheme}`)
          if (dawnTheme !== 'dawn') rendererError ??= '主题切换没有落到 documentElement'

          const dawnAccent = (await wc.executeJavaScript(
            `getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()`
          )) as string
          const monacoBg = (await wc.executeJavaScript(
            `getComputedStyle(document.querySelector('.monaco-editor')).backgroundColor`
          )) as string
          console.log(`[smoke] 亮色主题强调色: ${dawnAccent}，Monaco 底色: ${monacoBg}`)
          if (monacoBg !== 'rgb(250, 247, 240)') {
            rendererError ??= `Monaco 没有跟随亮色主题（${monacoBg}）`
          }
          await captureToFile(wc, join(app.getAppPath(), 'out', 'smoke-theme.png'))
          console.log('[smoke] captured out/smoke-theme.png')

          const customAccent = (await wc.executeJavaScript(`(() => {
            const dot = document.querySelectorAll('.accent-dot')[2]
            if (!dot) return ''
            dot.click()
            return getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
          })()`)) as string
          console.log(`[smoke] 自定义强调色: ${customAccent}`)
          if (!/^#/.test(customAccent)) rendererError ??= '强调色没有写入 CSS 变量'

          // 编辑器设置：字号改动要立即落到 Monaco，恢复默认要还原
          const navClicked = await wc.executeJavaScript(
            `(() => { const b = [...document.querySelectorAll('.settings-nav-item')].find((x) => x.textContent === '编辑器'); if (!b) return false; b.click(); return true })()`
          )
          await sleep(300)
          if (!navClicked) rendererError ??= '设置面板没有编辑器分类'
          await wc.executeJavaScript(
            `document.querySelector('[data-testid="settings-font-inc"]')?.click()`
          )
          await wc.executeJavaScript(
            `document.querySelector('[data-testid="settings-font-inc"]')?.click()`
          )
          await sleep(400)
          const fontAfterInc = (await wc.executeJavaScript(
            `(() => ({
              value: document.querySelector('[data-testid="settings-font-value"]')?.textContent ?? '',
              font: getComputedStyle(document.querySelector('.monaco-editor .view-lines')).fontSize
            }))()`
          )) as { value: string; font: string }
          console.log(`[smoke] 字号改到 ${fontAfterInc.value}，Monaco 字号: ${fontAfterInc.font}`)
          if (fontAfterInc.value !== '16' || fontAfterInc.font !== '16px') {
            rendererError ??= `编辑器字号设置没有生效（${fontAfterInc.value} / ${fontAfterInc.font}）`
          }
          await wc.executeJavaScript(
            `document.querySelector('[data-testid="settings-editor-reset"]')?.click()`
          )
          await sleep(400)
          const fontAfterReset = (await wc.executeJavaScript(
            `(() => ({
              value: document.querySelector('[data-testid="settings-font-value"]')?.textContent ?? '',
              font: getComputedStyle(document.querySelector('.monaco-editor .view-lines')).fontSize
            }))()`
          )) as { value: string; font: string }
          console.log(`[smoke] 恢复默认后字号: ${fontAfterReset.value} / ${fontAfterReset.font}`)
          if (fontAfterReset.value !== '14' || fontAfterReset.font !== '14px') {
            rendererError ??= `恢复默认编辑器设置没有生效（${fontAfterReset.value} / ${fontAfterReset.font}）`
          }

          // 回到默认主题并关闭面板，避免影响后续截图
          await wc.executeJavaScript(
            `(() => { const b = [...document.querySelectorAll('.settings-nav-item')].find((x) => x.textContent === '外观'); if (!b) return false; b.click(); return true })()`
          )
          await sleep(200)
          await wc.executeJavaScript(
            `document.querySelector('[data-testid="theme-midnight"]')?.click()`
          )
          await wc.executeJavaScript(
            `document.querySelector('.accent-auto')?.click()`
          )
          await wc.executeJavaScript(
            `document.querySelector('[data-testid="theme-reset-layout"]')?.click()`
          )
          await sleep(300)
          await wc.executeJavaScript(
            `document.querySelector('[data-testid="settings-close"]')?.click()`
          )

          // 侧栏分栏条：指针拖动和键盘都应改变宽度，双击复位
          const sidebarBefore = (await wc.executeJavaScript(
            `document.querySelector('[data-testid="sidebar"]')?.getBoundingClientRect().width ?? 0`
          )) as number
          await wc.executeJavaScript(`(() => {
            const el = document.querySelector('[data-testid="splitter-sidebar"]')
            if (!el) return false
            el.dispatchEvent(new PointerEvent('pointerdown', {
              bubbles: true, button: 0, pointerId: 1, clientX: 271, clientY: 300
            }))
            el.dispatchEvent(new PointerEvent('pointermove', {
              bubbles: true, pointerId: 1, clientX: 340, clientY: 300
            }))
            return true
          })()`)
          await sleep(350)
          const sidebarAfter = (await wc.executeJavaScript(
            `document.querySelector('[data-testid="sidebar"]')?.getBoundingClientRect().width ?? 0`
          )) as number
          console.log(`[smoke] 侧栏指针拖动: ${sidebarBefore} -> ${sidebarAfter}`)
          if (sidebarAfter <= sidebarBefore) rendererError ??= '侧栏分栏条没有响应指针拖动'
          await wc.executeJavaScript(
            `document.querySelector('[data-testid="splitter-sidebar"]')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, clientX: 340, clientY: 300 }))`
          )
          await sleep(200)

          await wc.executeJavaScript(
            `document.querySelector('[data-testid="splitter-sidebar"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))`
          )
          await sleep(250)
          const sidebarKeyboard = (await wc.executeJavaScript(
            `document.querySelector('[data-testid="sidebar"]')?.getBoundingClientRect().width ?? 0`
          )) as number
          console.log(`[smoke] 侧栏键盘: ${sidebarAfter} -> ${sidebarKeyboard}`)
          if (sidebarKeyboard <= sidebarAfter) rendererError ??= '侧栏分栏条没有响应键盘'

          await wc.executeJavaScript(
            `document.querySelector('[data-testid="splitter-sidebar"]')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`
          )
          await sleep(250)
          const sidebarReset = (await wc.executeJavaScript(
            `document.querySelector('[data-testid="sidebar"]')?.getBoundingClientRect().width ?? 0`
          )) as number
          console.log(`[smoke] 侧栏复位: ${sidebarReset}`)
          if (Math.abs(sidebarReset - 268) > 1) rendererError ??= '双击分栏条没有恢复默认宽度'
        }

        // 语言服务：假服务器走真实 IPC 和 Monaco 提供器，验证补全 / 悬停 / 跳转 / 状态面板
        if (process.env['ALGO_SMOKE_LSP'] === '1') {
          const file = await ensureFile('completion.cpp')
          type SmokeStatus = { language: string; state: string; message: string; command?: string | null }
          let statuses: SmokeStatus[] = []
          for (let i = 0; i < 50; i++) {
            statuses = (await wc.executeJavaScript('window.api.lspStatus()')) as SmokeStatus[]
            if (statuses.some((s) => s.language === 'cpp' && s.state === 'ready')) break
            await sleep(200)
          }
          console.log(`[smoke] LSP 状态: ${JSON.stringify(statuses)}`)
          if (!statuses.some((s) => s.language === 'cpp' && s.state === 'ready')) {
            rendererError ??= 'LSP 未就绪'
          }

          const content = (await wc.executeJavaScript('window.__algoEditorText ?? ""')) as string
          if (!file || !content) {
            rendererError ??= 'LSP 目标文件没有打开'
          } else {
            const req = { file, content, line: 5, column: 9 }
            const items = (await wc.executeJavaScript(
              `window.api.lspComplete(${JSON.stringify(req)})`
            )) as Array<{ label?: string }>
            const labels = items.map((item) => String(item.label ?? ''))
            console.log(`[smoke] LSP 补全: ${labels.join(', ')}`)
            if (!labels.some((label) => label.includes('push_back'))) {
              rendererError ??= 'LSP 补全没有 push_back'
            }

            const hover = (await wc.executeJavaScript(
              `window.api.lspHover(${JSON.stringify({ ...req, line: 4, column: 17 })})`
            )) as { contents?: string } | null
            console.log(`[smoke] LSP 悬停: ${hover?.contents ? 'ok' : '空'}`)
            if (!hover?.contents) rendererError ??= 'LSP 悬停为空'

            const defs = (await wc.executeJavaScript(
              `window.api.lspDefinition(${JSON.stringify({ ...req, line: 5, column: 5 })})`
            )) as Array<{ file?: string; line?: number; column?: number }>
            console.log(`[smoke] LSP 跳转: ${JSON.stringify(defs)}`)
            if (defs.length === 0) rendererError ??= 'LSP 定义跳转为空'

            // F12 走自定义跳转（会真的打开目标文件）；真实 clangd 的目标可能在同一文件，
            // 只在假服务器（固定返回 other.cpp）时断言标签切换。
            if (process.env['ALGO_LSP_FAKE_SERVER']) {
              await wc.executeJavaScript(
                `window.__algoSetCursor?.(5, 5); document.querySelector('.monaco-editor textarea')?.focus(); true`
              )
              await sleep(150)
              await wc.executeJavaScript(`(() => {
                const ta = document.querySelector('.monaco-editor textarea')
                ta?.dispatchEvent(new KeyboardEvent('keydown', {
                  key: 'F12', code: 'F12', keyCode: 123, which: 123, bubbles: true, cancelable: true
                }))
                return true
              })()`)
              let jumped = ''
              for (let i = 0; i < 20; i++) {
                await sleep(150)
                jumped = (await wc.executeJavaScript(
                  `document.querySelector('.tab.is-active')?.getAttribute('data-tab') ?? ''`
                )) as string
                if (jumped.toLowerCase().endsWith('other.cpp')) break
              }
              console.log(`[smoke] LSP F12 跳转: ${jumped}`)
              if (!jumped.toLowerCase().endsWith('other.cpp')) {
                rendererError ??= 'F12 没有跳到定义文件'
              }
            }
          }

          await wc.executeJavaScript(`document.querySelector('[data-testid="lsp-badge"]')?.click()`)
          await sleep(600)
          const panel = await wc.executeJavaScript(`Boolean(document.querySelector('.lsp-panel'))`)
          console.log(`[smoke] LSP 面板: ${panel}`)
          if (!panel) rendererError ??= 'LSP 面板没有渲染'
          await captureToFile(wc, join(app.getAppPath(), 'out', 'smoke-lsp.png'))
          console.log('[smoke] captured out/smoke-lsp.png')
          await wc.executeJavaScript(
            `document.querySelector('.lsp-panel .sync-head .ghost-btn')?.click()`
          )
          await sleep(300)
        }

        // 外壳的全局样式不能漏进 Monaco：补全行内部同样使用 main / body 这类通用类名
        {
          const leaked = (await wc.executeJavaScript(`(() => {
            const host = document.querySelector('.monaco-editor')
            if (!host) return 'no-editor'
            const outer = document.createElement('div')
            outer.className = 'body'
            const inner = document.createElement('div')
            inner.className = 'main'
            outer.appendChild(inner)
            host.appendChild(outer)
            const a = getComputedStyle(outer).display
            const b = getComputedStyle(inner)
            const result = a + '/' + b.display + '/' + b.borderTopWidth
            outer.remove()
            return result
          })()`)) as string
          console.log(`[smoke] 编辑器内通用类名样式: ${leaked}`)
          if (leaked !== 'block/block/0px') rendererError ??= '全局样式泄漏进 Monaco，补全列表会失效'
        }

        // 焦点在代码里按 Ctrl+Enter 必须运行，且不能往代码里插入空行
        if (process.env['ALGO_SMOKE_RUN'] === '1') {
          const before = (await wc.executeJavaScript('window.__algoEditorText ?? ""')) as string
          await wc.executeJavaScript(
            `(document.querySelector('.monaco-editor textarea, .monaco-editor .native-edit-context'))?.focus()`
          )
          wc.sendInputEvent({ type: 'keyDown', keyCode: 'Return', modifiers: ['control'] })
          wc.sendInputEvent({ type: 'keyUp', keyCode: 'Return', modifiers: ['control'] })
          let opened = false
          for (let i = 0; i < 25 && !opened; i++) {
            await new Promise((r) => setTimeout(r, 200))
            opened = (await wc.executeJavaScript(
              `Boolean(document.querySelector('[data-testid="runpanel"]'))`
            )) as boolean
          }
          const after = (await wc.executeJavaScript('window.__algoEditorText ?? ""')) as string
          console.log(`[smoke] 编辑器内 Ctrl+Enter: 运行面板=${opened} 代码未变=${before === after}`)
          if (!opened || before !== after) rendererError ??= '编辑器内 Ctrl+Enter 没有触发运行'
          for (let i = 0; i < 100; i++) {
            const busy = (await wc.executeJavaScript(
              `Boolean(document.querySelector('.run-spinner'))`
            )) as boolean
            if (!busy) break
            await new Promise((r) => setTimeout(r, 200))
          }
        }

        // 中文输入法：用 CDP 注入组合输入并提交，验证 Monaco 的文本提交与光标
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

        // 题库面板：搜索 -> 打开题面 -> 创建文件（fixture 模式，不联网）
        if (process.env['ALGO_SMOKE_OJ'] === '1') {
          const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
          console.log('[smoke] step: 切到题库')
          await wc.executeJavaScript(
            `(() => { const b = [...document.querySelectorAll('.side-tab')].find((x) => x.textContent === '题库'); if (!b) return false; b.click(); return true })()`
          )
          await sleep(400)

          await wc.executeJavaScript(`(() => {
            const el = document.querySelector('[data-testid="oj-keyword"]')
            if (!el) return false
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
            setter.call(el, '两数')
            el.dispatchEvent(new Event('input', { bubbles: true }))
            return true
          })()`)
          await sleep(200)
          await wc.executeJavaScript(
            `(() => { const b = [...document.querySelectorAll('.oj-search .ghost-btn')][0]; if (!b) return false; b.click(); return true })()`
          )

          let rows = 0
          for (let i = 0; i < 25 && rows === 0; i++) {
            await sleep(200)
            rows = (await wc.executeJavaScript(
              `document.querySelectorAll('.oj-row').length`
            )) as number
          }
          console.log(`[smoke] 题库结果: ${rows}`)
          if (rows === 0) rendererError ??= '题库搜索没有结果'

          await wc.executeJavaScript(`document.querySelector('.oj-row')?.click()`)
          let hasDetail = false
          for (let i = 0; i < 25 && !hasDetail; i++) {
            await sleep(200)
            hasDetail = (await wc.executeJavaScript(
              `Boolean(document.querySelector('.oj-detail'))`
            )) as boolean
          }
          console.log(`[smoke] 题面加载: ${hasDetail}`)
          if (!hasDetail) rendererError ??= '题面没有加载出来'

          await captureToFile(wc, join(app.getAppPath(), 'out', 'smoke-oj.png'))
          console.log('[smoke] captured out/smoke-oj.png')

          await wc.executeJavaScript(
            `document.querySelector('[data-testid="oj-create"]')?.click()`
          )
          let created = ''
          for (let i = 0; i < 40 && !created; i++) {
            await sleep(250)
            created = (await wc.executeJavaScript(
              `document.querySelector('.oj-created')?.textContent ?? ''`
            )) as string
          }
          console.log(`[smoke] 创建题解: ${created || '(无)'}`)
          if (!created) rendererError ??= '创建题解文件失败'
        }

        // 全工作区搜索 + 文件树右键菜单：真跑一次 IPC 往返，确认界面接的是主进程
        if (process.env['ALGO_SMOKE_SEARCH'] === '1') {
          const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
          console.log('[smoke] step: 全工作区搜索')
          const switched = await wc.executeJavaScript(
            `(() => { const b = [...document.querySelectorAll('.side-tab')].find((x) => x.textContent === '搜索'); if (!b) return false; b.click(); return true })()`
          )
          if (!switched) rendererError ??= '搜索标签没有渲染'
          await sleep(400)
          const typed = await wc.executeJavaScript(`(() => {
            const el = document.querySelector('.search-input')
            if (!el) return false
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
            setter.call(el, 'twoSum')
            el.dispatchEvent(new Event('input', { bubbles: true }))
            const go = document.querySelector('.search-go')
            if (!go) return false
            go.click()
            return true
          })()`)
          if (!typed) rendererError ??= '搜索输入框没有渲染'

          let hits = 0
          for (let i = 0; i < 30 && hits === 0; i++) {
            await sleep(200)
            hits = (await wc.executeJavaScript(
              `document.querySelectorAll('.search-hit').length`
            )) as number
          }
          console.log(`[smoke] 搜索结果: ${hits}`)
          if (hits === 0) rendererError ??= '全工作区搜索没有结果'
          const activeSideTab = (await wc.executeJavaScript(
            `document.querySelector('.side-tab.is-active')?.textContent ?? ''`
          )) as string
          console.log(`[smoke] 搜索侧签高亮: ${activeSideTab || '(无)'}`)
          if (activeSideTab !== '搜索') rendererError ??= '搜索面板的侧签高亮不对'
          await captureToFile(wc, join(app.getAppPath(), 'out', 'smoke-search.png'))
          console.log('[smoke] captured out/smoke-search.png')

          const jumped = await wc.executeJavaScript(`(() => {
            const hit = document.querySelector('.search-hit')
            if (!hit) return ''
            hit.click()
            return true
          })()`)
          await sleep(500)
          const searchTab = await wc.executeJavaScript(
            `document.querySelector('.tab.is-active')?.getAttribute('data-tab') ?? ''`
          )
          const searchCursor = (await wc.executeJavaScript('window.__algoCursor ?? null')) as {
            line: number
          } | null
          console.log(
            `[smoke] 搜索跳转: ${Boolean(jumped)} -> ${searchTab} @ ${searchCursor?.line ?? '?'}`
          )
          if (!searchTab) rendererError ??= '点击搜索结果没有打开文件'
          if (!searchCursor || searchCursor.line < 2) {
            rendererError ??= '点击搜索结果没有跳到对应行'
          }

          // 回到文件树，右键一个文件，确认菜单渲染出来
          await wc.executeJavaScript(
            `(() => { const b = [...document.querySelectorAll('.side-tab')].find((x) => x.textContent === '文件'); if (!b) return false; b.click(); return true })()`
          )
          await sleep(300)
          const dispatched = await wc.executeJavaScript(`(() => {
            const row = document.querySelector('[data-type="file"]')
            if (!row) return false
            row.dispatchEvent(new MouseEvent('contextmenu', {
              bubbles: true, cancelable: true, clientX: 120, clientY: 220
            }))
            return true
          })()`)
          await sleep(300)
          const menu = (await wc.executeJavaScript(
            `Boolean(document.querySelector('.tree-menu'))`
          )) as boolean
          console.log(`[smoke] 文件树右键菜单: ${dispatched && menu}`)
          if (!dispatched || !menu) rendererError ??= '文件树右键菜单没有渲染'
          await captureToFile(wc, join(app.getAppPath(), 'out', 'smoke-tree-menu.png'))
          console.log('[smoke] captured out/smoke-tree-menu.png')
          await wc.executeJavaScript(
            `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`
          )
          await sleep(200)
        }

        if (process.env['ALGO_SMOKE_RUN'] === '1') {
          const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
          // 题库那一步把侧栏切走了，跑之前先切回文件树
          await wc.executeJavaScript(
            `(() => { const b = [...document.querySelectorAll('.side-tab')].find((x) => x.textContent === '文件'); if (!b) return false; b.click(); return true })()`
          )
          await sleep(400)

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

          if (process.env['ALGO_SMOKE_UI'] === '1') {
            const runBefore = (await wc.executeJavaScript(
              `document.querySelector('[data-testid="runpanel"]')?.getBoundingClientRect().height ?? 0`
            )) as number
            await wc.executeJavaScript(
              `document.querySelector('[data-testid="splitter-run"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))`
            )
            await sleep(250)
            const runAfter = (await wc.executeJavaScript(
              `document.querySelector('[data-testid="runpanel"]')?.getBoundingClientRect().height ?? 0`
            )) as number
            console.log(`[smoke] 运行面板高度: ${runBefore} -> ${runAfter}`)
            if (runAfter <= runBefore) rendererError ??= '运行面板分栏条没有响应键盘'
            await wc.executeJavaScript(
              `document.querySelector('[data-testid="splitter-run"]')?.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`
            )
            await sleep(250)
            const runReset = (await wc.executeJavaScript(
              `document.querySelector('[data-testid="runpanel"]')?.getBoundingClientRect().height ?? 0`
            )) as number
            console.log(`[smoke] 运行面板复位: ${runReset}`)
            if (Math.abs(runReset - 248) > 1) rendererError ??= '双击运行面板分栏条没有恢复默认高度'
          }
        }
        // 调试：真实走一次 Python 调试会话（断点 → 变量 → 下一步 → 继续到结束）
        if (process.env['ALGO_SMOKE_DEBUG'] === '1') {
          const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
          console.log('[smoke] step: 调试（断点 / 变量 / 单步）')
          await wc.executeJavaScript(
            `(() => { const b = [...document.querySelectorAll('.side-tab')].find((x) => x.textContent === '文件'); if (!b) return false; b.click(); return true })()`
          )
          await sleep(300)
          const openedDebugFile = await ensureFile('debug.py')
          console.log(`[smoke] 打开 debug.py: ${openedDebugFile ? 'ok' : '失败'}`)
          if (!openedDebugFile) rendererError ??= '调试用的 debug.py 没有打开'

          await wc.executeJavaScript(`(() => {
            if (!document.querySelector('[data-testid="runpanel"]')) {
              document.querySelector('[data-testid="run-inline"]')?.click()
            }
            return true
          })()`)
          await sleep(400)
          const stdinFilled = (await wc.executeJavaScript(`(() => {
            const el = document.querySelector('[data-testid="run-stdin"]')
            if (!el) return false
            const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
            setter.call(el, '3 4')
            el.dispatchEvent(new Event('input', { bubbles: true }))
            return true
          })()`)) as boolean
          if (!stdinFilled) rendererError ??= '调试前填写输入失败'
          await sleep(200)

          const toggled = (await wc.executeJavaScript(
            `(() => { const fn = window.__algoToggleBreakpoint; if (typeof fn !== 'function') return false; fn(2); return true })()`
          )) as boolean
          await sleep(300)
          console.log(`[smoke] 设置断点: ${toggled}`)
          if (!toggled) rendererError ??= '断点辅助接口不可用'

          const startedDebug = (await wc.executeJavaScript(`(() => {
            const b = document.querySelector('[data-testid="debug-button"]')
            if (!b || b.disabled) return false
            b.click()
            return true
          })()`)) as boolean
          console.log(`[smoke] 点击调试: ${startedDebug}`)
          if (!startedDebug) rendererError ??= '调试按钮不可用或没有渲染'

          let debugStatus = ''
          for (let i = 0; i < 60; i++) {
            await sleep(250)
            debugStatus = (await wc.executeJavaScript(
              `document.querySelector('[data-testid="debug-status"]')?.textContent ?? ''`
            )) as string
            if (debugStatus.includes('已暂停')) break
          }
          console.log(`[smoke] 调试状态: ${debugStatus || '(无)'}`)
          if (!debugStatus.includes('已暂停') || !debugStatus.includes('第 2 行')) {
            rendererError ??= `调试没有停在断点: ${debugStatus || '无状态'}`
          }
          const pausedVars = (await wc.executeJavaScript(
            `[...document.querySelectorAll('.debug-var')].map((el) => ({
              name: el.querySelector('.debug-var-name')?.textContent ?? '',
              value: el.querySelector('.debug-var-value')?.textContent ?? ''
            }))`
          )) as Array<{ name: string; value: string }>
          console.log(`[smoke] 断点处变量: ${JSON.stringify(pausedVars)}`)
          const hasAB = pausedVars.some((v) => v.name === 'a' && v.value === '3') &&
            pausedVars.some((v) => v.name === 'b' && v.value === '4')
          if (!hasAB) rendererError ??= '断点处的变量没有显示 a=3, b=4'
          await captureToFile(wc, join(app.getAppPath(), 'out', 'smoke-debug.png'))
          console.log('[smoke] captured out/smoke-debug.png')
          // Monaco 的装饰 DOM 在渲染帧里才建出来；截图会强制出一帧，之后再看断点圆点与执行行高亮
          const decor = (await wc.executeJavaScript(`({
            breakpoints: document.querySelectorAll('.debug-bp').length,
            lines: document.querySelectorAll('.debug-line').length
          })`)) as { breakpoints: number; lines: number }
          console.log(`[smoke] 编辑器调试装饰: ${JSON.stringify(decor)}`)
          if (decor.breakpoints < 1) rendererError ??= '编辑器没有画出断点标记'
          if (decor.lines < 1) rendererError ??= '编辑器没有高亮当前执行行'

          const nextClicked = (await wc.executeJavaScript(`(() => {
            const b = document.querySelector('[data-testid="debug-next"]')
            if (!b) return false
            b.click()
            return true
          })()`)) as boolean
          if (!nextClicked) rendererError ??= '下一步按钮不可用'
          let stepStatus = ''
          for (let i = 0; i < 40; i++) {
            await sleep(200)
            stepStatus = (await wc.executeJavaScript(
              `document.querySelector('[data-testid="debug-status"]')?.textContent ?? ''`
            )) as string
            if (stepStatus.includes('第 3 行')) break
          }
          console.log(`[smoke] 单步后状态: ${stepStatus || '(无)'}`)
          if (!stepStatus.includes('第 3 行')) rendererError ??= `单步没有停到第 3 行: ${stepStatus}`
          const steppedVars = (await wc.executeJavaScript(
            `[...document.querySelectorAll('.debug-var')].map((el) => ({
              name: el.querySelector('.debug-var-name')?.textContent ?? '',
              value: el.querySelector('.debug-var-value')?.textContent ?? ''
            }))`
          )) as Array<{ name: string; value: string }>
          console.log(`[smoke] 单步后变量: ${JSON.stringify(steppedVars)}`)
          if (!steppedVars.some((v) => v.name === 's' && v.value === '7')) {
            rendererError ??= '单步后变量没有显示 s=7'
          }

          await wc.executeJavaScript(`document.querySelector('[data-testid="debug-continue"]')?.click()`)
          let exitedStatus = ''
          for (let i = 0; i < 40; i++) {
            await sleep(200)
            exitedStatus = (await wc.executeJavaScript(
              `document.querySelector('[data-testid="debug-status"]')?.textContent ?? ''`
            )) as string
            if (exitedStatus.includes('调试结束')) break
          }
          const debugOut = (await wc.executeJavaScript(
            `document.querySelector('[data-testid="run-output"]')?.textContent ?? ''`
          )) as string
          console.log(`[smoke] 调试结束: ${exitedStatus || '(无)'}，输出: ${JSON.stringify(debugOut.trim())}`)
          if (!exitedStatus.includes('调试结束')) rendererError ??= `调试没有正常结束: ${exitedStatus}`
          if (debugOut.trim() !== '7') rendererError ??= `调试运行的输出不对: ${JSON.stringify(debugOut)}`

          await wc.executeJavaScript(`document.querySelector('[data-testid="debug-close"]')?.click()`)
          await sleep(400)
          const debugClosed = (await wc.executeJavaScript(
            `!document.querySelector('[data-testid="debug-pane"]') && Boolean(document.querySelector('[data-testid="debug-button"]'))`
          )) as boolean
          console.log(`[smoke] 关闭调试面板: ${debugClosed}`)
          if (!debugClosed) rendererError ??= '关闭调试后界面没有恢复'
        }

        // 同步设置面板：只需要能打开并渲染（真推送由 live.test.ts 覆盖）
        if (process.env['ALGO_SMOKE_SYNC'] === '1') {
          const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
          const opened = await wc.executeJavaScript(
            `(() => { const b = document.querySelector('[data-testid="sync-badge"]'); if (!b) return false; b.click(); return true })()`
          )
          console.log(`[smoke] 同步面板打开: ${opened}`)
          await sleep(500)
          const hasPanel = await wc.executeJavaScript(
            `Boolean(document.querySelector('.sync-panel'))`
          )
          console.log(`[smoke] 同步面板渲染: ${hasPanel}`)
          if (!hasPanel) rendererError ??= '同步设置面板没渲染出来'
          await wc.executeJavaScript(
            `document.querySelector('.sync-panel .sync-head .ghost-btn')?.click()`
          )
          await sleep(300)
          // 这里不再截图：弹层打开后 CDP screenshot 偶发挂住，
          // 面板本身已由 DOM 断言覆盖，真推送由 live.test.ts 覆盖。
        }
        if (process.env['ALGO_SMOKE_IME'] === '1') {
          await ensureFile('main.cpp')
          await sleep(400)
          await wc.executeJavaScript(
            `window.__algoSetCursor?.(1, 1); document.querySelector('.monaco-editor textarea')?.focus(); true`
          )
          await sleep(200)

          const before = (await wc.executeJavaScript(
            '({ text: window.__algoEditorText ?? "", cursor: window.__algoCursor })'
          )) as { text: string; cursor: unknown }

          // 用真实的 compositionstart/update/end 事件序列模拟输入法提交。
          // 这里验证的是编辑器对组合输入的处理，候选框位置属于系统输入法，仍需人工看一眼。
          const injected = (await wc.executeJavaScript(`(() => {
            const ta = document.querySelector('.monaco-editor textarea')
            if (!ta) return { ok: false, reason: '没有找到编辑器输入区' }
            ta.focus()
            const fire = (type, data) => {
              ta.dispatchEvent(new CompositionEvent(type, { bubbles: true, cancelable: true, data }))
            }
            fire('compositionstart', '')
            fire('compositionupdate', 'liang shu zhi he')
            fire('compositionupdate', '两数之和')
            fire('compositionend', '两数之和')
            return { ok: true }
          })()`)) as { ok: boolean; reason?: string }
          console.log(`[smoke] IME 事件注入: ${JSON.stringify(injected)}`)
          if (!injected.ok) rendererError ??= `IME 注入失败: ${injected.reason ?? '未知原因'}`
          await sleep(400)

          const after = (await wc.executeJavaScript(
            '({ text: window.__algoEditorText ?? "", cursor: window.__algoCursor })'
          )) as { text: string; cursor: unknown }
          console.log(
            `[smoke] IME 输入后: ${JSON.stringify(after.text.slice(0, 24))} cursor=${JSON.stringify(after.cursor)}`
          )
          if (before.text === after.text) rendererError ??= 'IME 输入没有改变内容'
          if (!after.text.includes('两数之和')) rendererError ??= 'IME 提交后编辑器里没有中文'
          await captureToFile(wc, join(app.getAppPath(), 'out', 'smoke-ime.png'))
          console.log('[smoke] captured out/smoke-ime.png')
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
    registerWindowChromeIpc()
    registerWorkspaceIpc()
    registerSessionIpc()
    registerRunnerIpc()
    registerOjIpc()
    registerSearchIpc()
    registerDebugIpc()
    registerSyncIpc()
    registerLspIpc()
    registerUpdateIpc()
    await loadSettings()
    startScheduler()

    // 启动时预置工作区：先授权目录并并行扫描，窗口不用等文件树读完才出现
    const presetDir = process.env['ALGO_OPEN_DIR']
    const restoreDir = presetDir ?? (await readSession())?.root ?? null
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
    void disposeDebug()
  })

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
