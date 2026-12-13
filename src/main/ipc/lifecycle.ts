import { BrowserWindow, dialog, type MessageBoxOptions, type WebContents } from 'electron'
import {
  resolveClose,
  type CloseCheck,
  type CloseChoice,
  type CloseGuardDeps,
  type CloseOutcome,
  type ClosePrompt
} from '../core/close-guard'
import { testEnv } from '../core/test-hooks'
import { on } from './guard'

/**
 * 关闭窗口前的保存检查在 Electron 里的接线。决策流程在 core/close-guard.ts。
 *
 * 所有会结束这个窗口的路径——点叉、Alt+F4、退出应用、「重启并安装」更新——都先过这里：
 * 主进程问渲染进程「有几个没保存的」（ui:close-request），必要时弹原生对话框，
 * 再让渲染进程把没保存的都写盘。全链路不阻塞主进程。
 */

/** 等渲染进程回答「有几个没保存的」最多这么久；超时按「没有响应」处理 */
const CHECK_TIMEOUT_MS = 5000
/** 保存可能要写很多文件、还可能撞上杀毒软件扫描，等久一点 */
const SAVE_TIMEOUT_MS = 20000
/**
 * 放行许可的有效期。许可只管「接下来这一次关闭」，并且等不到就作废：
 * 万一放行之后窗口并没有关（比如安装器没起来），守卫必须自己恢复，不能一直敞着。
 */
const PERMIT_MS = 5000

/** 冒烟断言用：关闭流程实际走过的步骤。正常运行时只增不减，量很小 */
export const closeGuardTrace: string[] = []

interface PendingAsk {
  sender: WebContents
  settle: (reply: CloseCheck | null) => void
}

const pending = new Map<number, PendingAsk>()
let sequence = 0

function askRenderer(win: BrowserWindow, action: 'check' | 'save'): Promise<CloseCheck | null> {
  return new Promise((resolve) => {
    if (win.isDestroyed()) {
      resolve(null)
      return
    }
    const id = ++sequence
    const timer = setTimeout(() => {
      pending.delete(id)
      resolve(null)
    }, action === 'save' ? SAVE_TIMEOUT_MS : CHECK_TIMEOUT_MS)
    pending.set(id, {
      sender: win.webContents,
      settle: (reply) => {
        clearTimeout(timer)
        resolve(reply)
      }
    })
    try {
      win.webContents.send('ui:close-request', { id, action })
    } catch {
      // 渲染进程已经没了：按「没有响应」处理
      pending.delete(id)
      clearTimeout(timer)
      resolve(null)
    }
  })
}

const CHOICES: readonly string[] = ['primary', 'secondary', 'cancel']
let scriptCursor = 0

/**
 * 冒烟用：让对话框按脚本自动应答，整个关闭流程才能无人值守地跑完。
 * 脚本是一串逗号隔开的选项，每弹一次窗依次取一个，用完后沿用最后一个。
 */
function scriptedAnswer(): CloseChoice | null {
  const raw = testEnv('ALGO_SMOKE_CLOSE_ANSWER') ?? ''
  const script = raw.split(',').filter((part) => CHOICES.includes(part))
  const choice = script[Math.min(scriptCursor, script.length - 1)]
  scriptCursor += 1
  return (choice as CloseChoice | undefined) ?? null
}

/** 为什么要结束窗口：按钮文案跟着变，流程不变 */
type Purpose = 'close' | 'update'

function dialogFor(prompt: ClosePrompt, purpose: Purpose): {
  options: MessageBoxOptions
  /** 用户点的是第几个按钮 */
  choice: (index: number) => CloseChoice
} {
  const base = { title: 'Algo Studio', noLink: true }
  const restarting = purpose === 'update'
  switch (prompt.kind) {
    case 'unsaved':
      return {
        options: {
          ...base,
          type: 'warning',
          message: `有 ${prompt.dirty} 个文件还没保存`,
          detail: restarting
            ? '重启安装更新前保存吗？选择「不保存」的话，这些修改会丢失。'
            : '关闭前保存吗？选择「不保存」的话，这些修改会丢失。',
          buttons: restarting ? ['保存并重启安装', '不保存', '取消'] : ['保存并关闭', '不保存', '取消'],
          defaultId: 0,
          cancelId: 2
        },
        choice: (index) => (index === 0 ? 'primary' : index === 1 ? 'secondary' : 'cancel')
      }
    case 'unresponsive':
      return {
        options: {
          ...base,
          type: 'warning',
          message: 'Algo Studio 没有响应',
          detail: restarting
            ? '现在重启安装的话，未保存的修改可能会丢失。'
            : '现在关闭的话，未保存的修改可能会丢失。',
          buttons: restarting ? ['仍要重启安装', '取消'] : ['仍要关闭', '取消'],
          // 拿不准的场合默认「取消」：手滑按回车不应该丢代码
          defaultId: 1,
          cancelId: 1
        },
        // index 为 -1（按 Esc 或点右上角的叉）时同样落在 cancel
        choice: (index) => (index === 0 ? 'primary' : 'cancel')
      }
    case 'save-failed':
      return {
        options: {
          ...base,
          type: 'error',
          message: `有 ${prompt.remaining} 个文件没能保存`,
          detail: `${prompt.error}\n\n${restarting ? '仍然安装' : '仍然关闭'}的话，这些修改会丢失。`,
          buttons: restarting ? ['不保存，直接安装', '取消'] : ['不保存，直接关闭', '取消'],
          defaultId: 1,
          cancelId: 1
        },
        choice: (index) => (index === 0 ? 'primary' : 'cancel')
      }
  }
}

async function confirm(win: BrowserWindow, prompt: ClosePrompt, purpose: Purpose): Promise<CloseChoice> {
  const script = scriptedAnswer()
  if (script) {
    closeGuardTrace.push(`answer:${script}`)
    return script
  }
  const { options, choice } = dialogFor(prompt, purpose)
  const parent = win.isDestroyed() ? null : win
  const { response } = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)
  return choice(response)
}

export function registerLifecycleIpc(): void {
  on('ui:close-reply', (event, rawId: unknown, rawReply: unknown) => {
    if (typeof rawId !== 'number' || !rawReply || typeof rawReply !== 'object') return
    const ask = pending.get(rawId)
    // 只认发起这次询问的那个页面；别的页面、过期的回复一律忽略
    if (!ask || ask.sender !== event.sender || ask.sender.isDestroyed()) return
    pending.delete(rawId)
    const reply = rawReply as Record<string, unknown>
    const dirty = reply.dirty
    ask.settle({
      // 回答得不成样子时，宁可当成「有没保存的」，多问一句不亏
      dirty: typeof dirty === 'number' && Number.isFinite(dirty) ? Math.max(0, Math.trunc(dirty)) : 1,
      error: typeof reply.error === 'string' ? reply.error.slice(0, 500) : null
    })
  })
}

interface Guard {
  /** 放行许可：有它的时候，下一次 close 事件直接通过 */
  approved: boolean
  permit: ReturnType<typeof setTimeout> | null
  /** 保存检查正在进行（对话框开着） */
  busy: boolean
  /** 我们的页面在渲染进程里跑起来过（did-finish-load 之后） */
  loaded: boolean
  /** 渲染进程没了：崩溃、被杀。内存里的修改随之消失，再问也没有意义 */
  gone: boolean
}

const guards = new WeakMap<BrowserWindow, Guard>()

function newGuard(): Guard {
  return { approved: false, permit: null, busy: false, loaded: false, gone: false }
}

/**
 * 渲染进程里还可能有没保存的修改吗？页面没加载完、或者渲染进程已经没了，答案是否定的，直接放行。
 * 这一条同时防住两件坏事：启动途中点关闭要干等一个超时、再被「没有响应」吓一跳；
 * 渲染进程崩溃之后窗口关不掉。
 */
function rendererMayHoldUnsaved(win: BrowserWindow, guard: Guard): boolean {
  if (guard.gone) return false
  if (guard.loaded) return true
  // 监听器没赶上 did-finish-load（比如守卫装晚了）：只要页面已经停下且有地址，就当它在跑
  try {
    return !win.webContents.isLoading() && win.webContents.getURL() !== ''
  } catch {
    return false
  }
}

function approve(guard: Guard): void {
  guard.approved = true
  if (guard.permit) clearTimeout(guard.permit)
  guard.permit = setTimeout(() => {
    guard.approved = false
    guard.permit = null
  }, PERMIT_MS)
  guard.permit.unref?.()
}

function consumeApproval(guard: Guard): void {
  // 许可只管这一次。窗口如果没关成，下一次关闭要重新检查
  guard.approved = false
  if (guard.permit) clearTimeout(guard.permit)
  guard.permit = null
}

/** 走一遍保存检查。close 为 true 表示可以结束这个窗口了（许可已发） */
async function runCheck(win: BrowserWindow, guard: Guard, purpose: Purpose): Promise<CloseOutcome> {
  if (guard.approved) return { close: true, force: false }
  if (!rendererMayHoldUnsaved(win, guard)) {
    // 只有「安装更新」会走到这里（关窗口在 close 处理器里已经直接放行了）：
    // 没有东西可丢，也不需要许可——app.quit() 触发的 close 处理器同样会直接放行
    closeGuardTrace.push('skip:renderer-not-running')
    return { close: true, force: false }
  }
  guard.busy = true
  const deps: CloseGuardDeps = {
    ask: (action) => {
      closeGuardTrace.push(`ask:${action}`)
      return askRenderer(win, action)
    },
    confirm: (prompt) => {
      closeGuardTrace.push(`prompt:${prompt.kind}`)
      if (prompt.kind === 'save-failed') closeGuardTrace.push(`save-error:${prompt.error}`)
      return confirm(win, prompt, purpose)
    }
  }
  try {
    const outcome = await resolveClose(deps)
    closeGuardTrace.push(outcome.close ? `close:force=${outcome.force}` : 'stay')
    if (outcome.close) approve(guard)
    return outcome
  } catch (err: unknown) {
    closeGuardTrace.push(`error:${String(err)}`)
    if (purpose === 'update') {
      // 安装更新这条路：不安装没有任何损失，宁可停下来
      console.error(`[update] 安装前的保存检查出错，取消安装: ${String(err)}`)
      return { close: false }
    }
    // 检查流程自己出了错。比起把用户关在窗口里，这里选择放行，并把错误留在日志里。
    console.error(`[window] 关闭前的保存检查出错，直接放行: ${String(err)}`)
    approve(guard)
    return { close: true, force: false }
  } finally {
    guard.busy = false
  }
}

/**
 * 拦下窗口的关闭：先确认没有未保存的修改，再真的关。
 * 每个窗口装一次就够；应用退出（包括自动更新重启）走的也是这条路径。
 */
export function installCloseGuard(win: BrowserWindow): void {
  const guard = newGuard()
  guards.set(win, guard)

  const wc = win.webContents
  wc.on('did-start-loading', () => {
    guard.loaded = false
  })
  wc.on('did-finish-load', () => {
    // 崩溃后重新加载了页面：渲染进程又活了，守卫恢复工作
    guard.loaded = true
    guard.gone = false
  })
  wc.on('render-process-gone', () => {
    guard.gone = true
    guard.loaded = false
  })

  win.on('close', (event) => {
    if (guard.approved) {
      consumeApproval(guard)
      return
    }
    // 没有东西可丢（页面没加载完、渲染进程没了）：不拦，让窗口正常关。
    // 这里不能走下面的「拦下 → 检查 → 再 close()」：检查不发许可，那样会原地打转。
    if (!rendererMayHoldUnsaved(win, guard)) {
      closeGuardTrace.push('skip:renderer-not-running')
      return
    }
    event.preventDefault()
    // 对话框开着的时候又会来一次关闭请求（比如连点两次叉），别重复走流程
    if (guard.busy) return

    void runCheck(win, guard, 'close')
      .then((outcome) => {
        if (!outcome.close || win.isDestroyed()) return
        // 渲染进程没响应时 close() 可能会卡住，直接销毁
        if (outcome.force) win.destroy()
        else win.close()
      })
      .catch((err: unknown) => {
        console.error(`[window] 关闭流程出错: ${String(err)}`)
      })
  })
}

/**
 * 自动更新「重启并安装」专用。安装器一旦启动，几秒内就会自行结束本程序，
 * 所以没保存的修改必须在启动安装器之前问清楚——关窗守卫面对的是 taskkill，来不及。
 * 返回 true 表示可以继续安装。
 */
export async function approveQuit(sender: WebContents): Promise<boolean> {
  const win = BrowserWindow.fromWebContents(sender)
  const guard = win ? guards.get(win) : undefined
  // 不是我们守着的窗口（理论上不该有）：没有东西可丢
  if (!win || !guard) return true
  // 关闭检查的对话框已经开着：别再叠一个
  if (guard.busy) return false
  return (await runCheck(win, guard, 'update')).close
}
