import type { BrowserWindow, IpcMainEvent, WebContents } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * 关闭守卫的接线：不用真 Electron，用假的窗口和 ipcMain 把
 * 「close 事件 → 问渲染进程 → 对话框 → 再关」整条链路走一遍。
 *
 * 决策表本身在 core/close-guard.test.ts；这里验证的是 Electron 这一层有没有接错。
 * 接错的后果只有两种，都比没有守卫更糟：窗口关不掉，或者不问就关。
 */

const { registered, showMessageBox, fromWebContents } = vi.hoisted(() => ({
  registered: new Map<string, (...args: unknown[]) => unknown>(),
  showMessageBox: vi.fn(),
  fromWebContents: vi.fn()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: vi.fn(),
    on: (channel: string, listener: (...args: unknown[]) => void) => {
      registered.set(`on:${channel}`, listener)
    }
  },
  dialog: { showMessageBox },
  BrowserWindow: { fromWebContents }
}))

const PAGE = 'file:///C:/Apps/Algo Studio/resources/app.asar/out/renderer/index.html'

interface Ask {
  id: number
  action: string
}

/**
 * 假窗口：close() 会真的触发 close 监听器，并报告这次关闭有没有被拦下；
 * 没被拦下就算窗口关掉了（和 Electron 的行为一致）。
 */
function fakeWindow(alreadyLoaded = false) {
  const winListeners = new Map<string, Array<(event: { preventDefault: () => void }) => void>>()
  const wcListeners = new Map<string, Array<() => void>>()
  const sent: Ask[] = []
  const prevented: boolean[] = []
  const state = { destroyed: false, loading: false, url: alreadyLoaded ? PAGE : '', destroyCalls: 0 }

  const emitWc = (name: string): void => {
    for (const listener of wcListeners.get(name) ?? []) listener()
  }

  const webContents = {
    send: (channel: string, payload: Ask) => {
      expect(channel).toBe('ui:close-request')
      sent.push(payload)
    },
    on: (name: string, listener: () => void) => {
      wcListeners.set(name, [...(wcListeners.get(name) ?? []), listener])
    },
    isDestroyed: () => state.destroyed,
    isLoading: () => state.loading,
    getURL: () => state.url,
    // guard 校验调用方时要读主框架
    mainFrame: { frameTreeNodeId: 1 }
  }

  const win = {
    webContents,
    isDestroyed: () => state.destroyed,
    on: (name: string, listener: (event: { preventDefault: () => void }) => void) => {
      winListeners.set(name, [...(winListeners.get(name) ?? []), listener])
    },
    /** 返回这次关闭有没有被拦下 */
    close: (): boolean => {
      let blocked = false
      for (const listener of winListeners.get('close') ?? []) {
        listener({
          preventDefault: () => {
            blocked = true
          }
        })
      }
      prevented.push(blocked)
      if (!blocked) state.destroyed = true
      return blocked
    },
    destroy: () => {
      state.destroyed = true
      state.destroyCalls += 1
    }
  }

  return {
    win: win as unknown as BrowserWindow,
    webContents: webContents as unknown as WebContents,
    sent,
    prevented,
    /** 发起一次关闭，返回这次关闭有没有被拦下 */
    close: win.close,
    // 用方法而不是 getter：build() 里的一次对象展开会把 getter 求值成快照
    destroyCalls: (): number => state.destroyCalls,
    /** 开始加载：地址有了，页面还没跑起来 */
    startLoading: (): void => {
      state.url = PAGE
      state.loading = true
      emitWc('did-start-loading')
    },
    /** 页面加载完：渲染进程里我们的代码开始跑 */
    finishLoading: (): void => {
      state.url = PAGE
      state.loading = false
      emitWc('did-finish-load')
    },
    crash: (): void => emitWc('render-process-gone')
  }
}

/** 让已经排队的微任务全部跑完：守卫的每一步都是 await 串起来的，链路有好几层 */
async function flush(): Promise<void> {
  for (let round = 0; round < 5; round++) {
    for (let i = 0; i < 10; i++) await Promise.resolve()
    await vi.advanceTimersByTimeAsync(0)
  }
}

/** 每个用例都用一份全新的模块实例：脚本游标、询问序号这些模块级状态不能串 */
async function build(script: string | undefined, alreadyLoaded: boolean) {
  vi.resetModules()
  if (script) vi.stubEnv('ALGO_SMOKE_CLOSE_ANSWER', script)
  const appPage = await import('../core/app-page')
  const lifecycle = await import('./lifecycle')
  // 定时器在模块加载之后才换成假的，免得影响 import 本身
  vi.useFakeTimers()
  appPage.registerAppPage(PAGE)

  const w = fakeWindow(alreadyLoaded)
  fromWebContents.mockReturnValue(w.win)
  lifecycle.registerLifecycleIpc()
  lifecycle.installCloseGuard(w.win)

  return {
    ...w,
    trace: (): string[] => [...lifecycle.closeGuardTrace],
    /** 把渲染进程的答复送回去。page 用于模拟别的页面冒充 */
    reply: (payload: unknown, page: string = PAGE): void => {
      const ask = w.sent.at(-1)
      if (!ask) throw new Error('主进程还没有问过渲染进程')
      const listener = registered.get('on:ui:close-reply') as (
        event: IpcMainEvent,
        id: unknown,
        reply: unknown
      ) => void
      listener(
        {
          sender: w.webContents,
          senderFrame: { url: page, frameTreeNodeId: 1 }
        } as unknown as IpcMainEvent,
        ask.id,
        payload
      )
    },
    /** 安装更新那条路径上的保存检查 */
    approveQuit: (): Promise<boolean> => lifecycle.approveQuit(w.webContents)
  }
}

const harness = (script?: string) => build(script, false)

interface DialogOptions {
  cancelId?: number
}

function lastDialog(): DialogOptions {
  return showMessageBox.mock.calls.at(-1)!.at(-1) as DialogOptions
}

beforeEach(() => {
  registered.clear()
  fromWebContents.mockReset()
  showMessageBox.mockReset()
  // 默认点「取消」。各对话框的取消按钮序号不一样（cancelId），不能写死
  showMessageBox.mockImplementation(async (...args: unknown[]) => {
    const options = args.at(-1) as DialogOptions
    return { response: options.cancelId ?? 1, checkboxChecked: false }
  })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
})

describe('关闭守卫的接线', () => {
  it('页面还没加载完就关窗口：不拦也不问，窗口直接关掉', async () => {
    const h = await harness()
    expect(h.close()).toBe(false)
    expect(h.sent).toEqual([])
    expect(h.trace()).toEqual(['skip:renderer-not-running'])
  })

  it('加载途中也一样：内存里不可能有没保存的修改', async () => {
    const h = await harness()
    h.startLoading()
    expect(h.close()).toBe(false)
    expect(h.sent).toEqual([])
  })

  it('页面加载完之后：先拦下，问清楚「有没有没保存的」再放行；没有就不弹对话框', async () => {
    const h = await harness()
    h.finishLoading()
    expect(h.close()).toBe(true)
    expect(h.sent).toEqual([{ id: 1, action: 'check' }])
    h.reply({ dirty: 0 })
    await flush()
    expect(h.prevented).toEqual([true, false])
    expect(showMessageBox).not.toHaveBeenCalled()
    expect(h.trace()).toEqual(['ask:check', 'close:force=false'])
  })

  it('用户点「取消」：窗口留在原地；再关一次必须重新问，而不是沿用上次的结论', async () => {
    const h = await harness('cancel,cancel')
    h.finishLoading()
    h.close()
    await flush()
    h.reply({ dirty: 2 })
    await flush()
    expect(h.trace()).toEqual(['ask:check', 'prompt:unsaved', 'answer:cancel', 'stay'])
    expect(h.prevented).toEqual([true])

    h.close()
    await flush()
    expect(h.sent).toEqual([
      { id: 1, action: 'check' },
      { id: 2, action: 'check' }
    ])
    h.reply({ dirty: 2 })
    await flush()
    expect(h.prevented).toEqual([true, true])
  })

  it('对话框开着的时候又来一次关闭（连点两次叉）：不重复走流程', async () => {
    const h = await harness('cancel')
    h.finishLoading()
    h.close()
    await flush()
    h.close()
    await flush()
    // 两次关闭都被拦下，但渲染进程只被问了一次
    expect(h.prevented).toEqual([true, true])
    expect(h.sent).toHaveLength(1)
  })

  it('答复不成样子（dirty 不是数字）：当成有没保存的，宁可多问一句', async () => {
    const h = await harness('secondary')
    h.finishLoading()
    h.close()
    await flush()
    h.reply({ dirty: 'abc' })
    await flush()
    expect(h.trace()).toEqual(['ask:check', 'prompt:unsaved', 'answer:secondary', 'close:force=false'])
    expect(h.prevented).toEqual([true, false])
  })

  it('别的页面冒充答复：不认；等到超时按「没有响应」处理', async () => {
    const h = await harness()
    h.finishLoading()
    h.close()
    await flush()
    h.reply({ dirty: 0 }, 'https://evil.example/')
    await vi.advanceTimersByTimeAsync(4999)
    expect(showMessageBox).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await flush()
    // 默认按钮是「取消」：窗口留下
    expect(h.trace()).toEqual(['ask:check', 'prompt:unresponsive', 'stay'])
    expect(h.prevented).toEqual([true])
  })

  it('渲染进程没有响应：等满 5 秒才弹窗；用户点「仍要关闭」就直接销毁窗口', async () => {
    const h = await harness()
    h.finishLoading()
    showMessageBox.mockResolvedValueOnce({ response: 0, checkboxChecked: false })
    h.close()
    await flush()
    await vi.advanceTimersByTimeAsync(4999)
    expect(showMessageBox).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    await flush()
    expect(h.destroyCalls()).toBe(1)
    expect(h.trace()).toEqual(['ask:check', 'prompt:unresponsive', 'close:force=true'])
  })

  it('渲染进程崩溃之后：窗口必须还关得掉，而且不用等超时、不用再问', async () => {
    const h = await harness()
    h.finishLoading()
    h.crash()
    expect(h.close()).toBe(false)
    expect(h.sent).toEqual([])
    expect(h.trace()).toEqual(['skip:renderer-not-running'])
  })

  it('崩溃后页面重新加载：渲染进程又活了，守卫恢复工作', async () => {
    const h = await harness()
    h.finishLoading()
    h.crash()
    h.finishLoading()
    expect(h.close()).toBe(true)
    expect(h.sent).toEqual([{ id: 1, action: 'check' }])
  })

  it('守卫装晚了、没赶上 did-finish-load：只要页面已经在跑，照样要问', async () => {
    const h = await build(undefined, true)
    expect(h.close()).toBe(true)
    expect(h.sent).toEqual([{ id: 1, action: 'check' }])
  })

  it('有未保存的文件时的对话框：三个按钮，回车落在「保存并关闭」', async () => {
    const h = await harness()
    h.finishLoading()
    h.close()
    await flush()
    h.reply({ dirty: 3 })
    await flush()
    expect(lastDialog()).toMatchObject({
      type: 'warning',
      message: '有 3 个文件还没保存',
      detail: '关闭前保存吗？选择「不保存」的话，这些修改会丢失。',
      buttons: ['保存并关闭', '不保存', '取消'],
      defaultId: 0,
      cancelId: 2
    })
  })

  it('保存失败的对话框：带上渲染进程给的错误，默认按钮是「取消」', async () => {
    const h = await harness()
    h.finishLoading()
    h.close()
    await flush()
    // 第一个对话框里选「保存并关闭」
    showMessageBox.mockResolvedValueOnce({ response: 0, checkboxChecked: false })
    h.reply({ dirty: 1 })
    await flush()
    expect(h.sent.at(-1)).toEqual({ id: 2, action: 'save' })

    h.reply({ dirty: 1, error: 'main.cpp：EPERM: operation not permitted' })
    await flush()
    expect(lastDialog()).toMatchObject({
      type: 'error',
      message: '有 1 个文件没能保存',
      detail: 'main.cpp：EPERM: operation not permitted\n\n仍然关闭的话，这些修改会丢失。',
      buttons: ['不保存，直接关闭', '取消'],
      defaultId: 1,
      cancelId: 1
    })
    // 默认（取消）：窗口留下，修改都还在
    await flush()
    expect(h.prevented).toEqual([true])
    expect(h.trace()).toContain('save-error:main.cpp：EPERM: operation not permitted')
  })
})

describe('安装更新之前的保存检查', () => {
  it('有未保存的文件、用户点「取消」：返回 false，由调用方决定不启动安装器', async () => {
    const h = await harness('cancel')
    h.finishLoading()
    const closing = h.approveQuit()
    await flush()
    h.reply({ dirty: 1 })
    await expect(closing).resolves.toBe(false)
    // 没有发出放行许可：之后关窗口仍然会被拦下
    expect(h.close()).toBe(true)
  })

  it('检查通过：返回 true；随后 app.quit() 触发的 close 直接放行', async () => {
    const h = await harness()
    h.finishLoading()
    const closing = h.approveQuit()
    await flush()
    h.reply({ dirty: 0 })
    await expect(closing).resolves.toBe(true)
    expect(h.close()).toBe(false)
  })

  it('放行许可会过期：安装器没起来、那次关闭一直没来，5 秒后守卫自己恢复', async () => {
    const h = await harness()
    h.finishLoading()
    const closing = h.approveQuit()
    await flush()
    h.reply({ dirty: 0 })
    await expect(closing).resolves.toBe(true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(h.close()).toBe(true)
    expect(h.sent.at(-1)).toEqual({ id: 2, action: 'check' })
  })

  it('放行许可只用一次：被一次没关成的关闭用掉之后，下一次关闭要重新检查', async () => {
    const h = await harness()
    h.finishLoading()
    // 另一个监听器总会拦下关闭（模拟「别的代码也不让关」）
    h.win.on('close', (event) => event.preventDefault())
    const closing = h.approveQuit()
    await flush()
    h.reply({ dirty: 0 })
    await expect(closing).resolves.toBe(true)
    // 守卫放行了，但窗口被别人拦下，没有关成
    expect(h.close()).toBe(true)
    // 许可已经用掉：这次关闭必须重新问
    expect(h.close()).toBe(true)
    expect(h.sent.at(-1)).toEqual({ id: 2, action: 'check' })
  })

  it('对话框的按钮写的是「重启安装」，不是「关闭」', async () => {
    const h = await harness()
    h.finishLoading()
    const closing = h.approveQuit()
    await flush()
    h.reply({ dirty: 2 })
    await flush()
    expect(lastDialog()).toMatchObject({
      detail: '重启安装更新前保存吗？选择「不保存」的话，这些修改会丢失。',
      buttons: ['保存并重启安装', '不保存', '取消'],
      defaultId: 0
    })
    // 默认点「取消」
    await expect(closing).resolves.toBe(false)
  })

  it('关闭检查的对话框正开着：不再叠一个更新检查', async () => {
    const h = await harness()
    h.finishLoading()
    h.close()
    await flush()
    await expect(h.approveQuit()).resolves.toBe(false)
    expect(h.sent).toHaveLength(1)
  })

  it('渲染进程没响应而用户选「仍要重启安装」：返回 true', async () => {
    const h = await harness('primary')
    h.finishLoading()
    const closing = h.approveQuit()
    await flush()
    await vi.advanceTimersByTimeAsync(5000)
    await expect(closing).resolves.toBe(true)
    expect(h.trace()).toEqual(['ask:check', 'prompt:unresponsive', 'answer:primary', 'close:force=true'])
  })
})
