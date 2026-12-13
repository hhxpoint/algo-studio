import { app, type BrowserWindow } from 'electron'
import { chmodSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import type { FakeUpdater } from './core/update/fake-updater'
import { closeGuardTrace } from './ipc/lifecycle'

/**
 * 关闭守卫的端到端探针：真的去关窗口，看没保存的修改会不会被悄悄丢掉。
 *
 * 单测证明决策表是对的，接线测试证明 Electron 那一层没接错；
 * 但「编辑器里的改动 → 脏标记 → IPC 往返 → 对话框 → 写盘 → 窗口关闭」这条链路
 * 只有把构建产物启动起来才走得到。窗口一关进程就没了，所以每种场景各跑一轮，
 * 由 scripts/smoke.mjs 用 ALGO_SMOKE_CLOSE_PROBE=<场景> 逐个启动。
 *
 * 对话框由 ALGO_SMOKE_CLOSE_ANSWER 按脚本应答（见 ipc/lifecycle.ts）。
 */

export const CLOSE_PROBE_MODES = ['guards', 'discard', 'clean', 'save-failed', 'hang', 'crashed'] as const
export type CloseProbeMode = (typeof CLOSE_PROBE_MODES)[number]

export interface CloseProbeContext {
  mode: CloseProbeMode
  win: BrowserWindow
  /** ALGO_SMOKE_FAKE_UPDATE=1 时存在：用来把真实的 update:install 通道走一遍 */
  updater: FakeUpdater | null
  evalInPage: (code: string) => Promise<unknown>
  sleep: (ms: number) => Promise<void>
  fail: (reason: string) => void
}

/** 守卫实际走过的步骤，和 ipc/lifecycle.ts 里 push 的字符串一一对应 */
const CHECK = 'ask:check'
const STAY = [CHECK, 'prompt:unsaved', 'answer:cancel', 'stay']
const SAVED = [CHECK, 'prompt:unsaved', 'answer:primary', 'ask:save', 'close:force=false']
const DISCARDED = [CHECK, 'prompt:unsaved', 'answer:secondary', 'close:force=false']
const CLEAN = [CHECK, 'close:force=false']
const FORCED = [CHECK, 'prompt:unresponsive', 'answer:primary', 'close:force=true']
const CRASHED = ['skip:renderer-not-running']
const SAVE_FAILED = [
  CHECK,
  'prompt:unsaved',
  'answer:primary',
  'ask:save',
  'prompt:save-failed',
  'save-error:*',
  'answer:cancel',
  'stay'
]

const show = (steps: string[]): string => steps.join(' > ') || '(无)'

/** save-error 后面跟的是系统给的错误文本（路径随环境变），比较时抹掉 */
function normalized(trace: string[]): string[] {
  return trace.map((step) => (step.startsWith('save-error:') ? 'save-error:*' : step))
}

function expectTrace(ctx: CloseProbeContext, label: string, expected: string[]): void {
  const actual = [...closeGuardTrace]
  if (JSON.stringify(normalized(actual)) !== JSON.stringify(expected)) {
    ctx.fail(`${label}：关闭流程的步骤不对。期望 ${show(expected)}；实际 ${show(actual)}`)
  }
}

/** 轮询直到条件成立；超时返回 false */
async function until(
  ctx: CloseProbeContext,
  probe: () => Promise<boolean>,
  timeoutMs = 10_000
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await probe()) return true
    await ctx.sleep(100)
  }
  return false
}

const editorText = async (ctx: CloseProbeContext): Promise<string> =>
  (await ctx.evalInPage('window.__algoEditorText ?? ""')) as string

const activePath = async (ctx: CloseProbeContext): Promise<string> =>
  (await ctx.evalInPage(
    `document.querySelector('.tab.is-active')?.getAttribute('data-tab') ?? ''`
  )) as string

const diskText = (file: string): Promise<string> => readFile(file, 'utf8')

const tabCount = async (ctx: CloseProbeContext): Promise<number> =>
  (await ctx.evalInPage(`document.querySelectorAll('[data-tab]').length`)) as number

/** 磁盘核对里的失败记成冒烟失败，而不是让异常中断后面的步骤 */
async function checkDisk(ctx: CloseProbeContext, label: string, check: () => Promise<void>): Promise<void> {
  try {
    await check()
  } catch (err) {
    ctx.fail(`${label}：${err instanceof Error ? err.message : String(err)}`)
  }
}

/** 打开 main.cpp，关之前先敲一行字。返回文件路径和当时的磁盘内容 */
async function prepare(ctx: CloseProbeContext, marker: string | null): Promise<{ file: string; before: string }> {
  await ctx.evalInPage(`(() => {
    const el = [...document.querySelectorAll('[data-type="file"]')]
      .find((e) => (e.getAttribute('data-path') || '').endsWith('main.cpp'))
    el?.click()
    return true
  })()`)
  // window.__algoEditorText 可能是上一份文档留下的，不能拿它判断「新文档已经打开」：
  // 先等标签栏出现 main.cpp 的活动标签，再留一点时间给 Monaco 换模型
  const active = await until(
    ctx,
    async () => (await activePath(ctx)).endsWith('main.cpp') && (await editorText(ctx)).includes('twoSum')
  )
  if (!active) ctx.fail('探针没能打开 main.cpp')
  await ctx.sleep(700)
  const file = await activePath(ctx)
  const before = await diskText(file)
  if (marker) await typeMarker(ctx, marker)
  return { file, before }
}

/**
 * 往编辑器里敲一行字。走的是 Monaco 的输入法提交路径——和真人打字一样会弄脏文档，
 * 而不是直接改模型：要验证的正是「编辑器里的改动有没有被当成没保存的修改」。
 */
async function typeMarker(ctx: CloseProbeContext, marker: string): Promise<void> {
  await ctx.evalInPage(`(() => {
    window.__algoSetCursor?.(1, 1)
    const ta = document.querySelector('.monaco-editor textarea')
    if (!ta) return false
    ta.focus()
    const fire = (type, data) => ta.dispatchEvent(new CompositionEvent(type, { bubbles: true, cancelable: true, data }))
    fire('compositionstart', '')
    fire('compositionupdate', ${JSON.stringify(marker)})
    fire('compositionend', ${JSON.stringify(marker)})
    return true
  })()`)
  const typed = await until(ctx, async () => (await editorText(ctx)).includes(marker))
  if (!typed) ctx.fail(`探针没能把「${marker}」敲进编辑器`)
  // 脏标记要经 store 反映到标签栏：关窗守卫问的就是这个数
  const dirty = await until(
    ctx,
    async () =>
      (await ctx.evalInPage(`Boolean(document.querySelector('.tab.is-active .tab-dirty'))`)) === true
  )
  if (!dirty) ctx.fail('敲了字，但标签上没有出现未保存标记')
}

/**
 * 请求关闭窗口，等守卫做出决定。返回从请求到决定用了多少毫秒。
 * 窗口真关掉以后 window-all-closed 会让应用自己退出，可断言还没做完：先按住 before-quit。
 */
async function attemptClose(ctx: CloseProbeContext): Promise<number> {
  closeGuardTrace.length = 0
  const hold = (event: { preventDefault: () => void }): void => event.preventDefault()
  app.on('before-quit', hold)
  const started = Date.now()
  try {
    ctx.win.close()
    const decided = await until(
      ctx,
      async () =>
        closeGuardTrace.some(
          (step) => step === 'stay' || step.startsWith('close:') || step.startsWith('skip:')
        ),
      30_000
    )
    console.log(`[smoke] 关闭守卫做出决定用了 ${Date.now() - started}ms，步骤：${show(closeGuardTrace)}`)
    if (!decided) {
      ctx.fail(`关闭守卫在 30s 内没有做出决定（实际步骤：${show(closeGuardTrace)}）`)
      return Date.now() - started
    }
    if (!closeGuardTrace.includes('stay')) {
      const gone = await until(ctx, async () => ctx.win.isDestroyed())
      if (!gone) ctx.fail('守卫已经放行，但窗口没有关掉')
    }
    return Date.now() - started
  } finally {
    app.removeListener('before-quit', hold)
  }
}

/** 守卫决定关的那些场景：窗口必须真的关掉 */
async function expectWindowGone(ctx: CloseProbeContext, label: string): Promise<void> {
  const gone = await until(ctx, async () => ctx.win.isDestroyed(), 2000)
  if (!gone) ctx.fail(`${label}：守卫放行了，窗口却没有关掉`)
}

/** 通过命令面板执行一条命令：「关闭全部标签」只有这一个入口 */
async function runCommand(ctx: CloseProbeContext, label: string): Promise<void> {
  await ctx.evalInPage(
    `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'P', ctrlKey: true, shiftKey: true, cancelable: true, bubbles: true }))`
  )
  const opened = await until(
    ctx,
    async () => (await ctx.evalInPage(`Boolean(document.querySelector('.palette-input'))`)) === true
  )
  if (!opened) {
    ctx.fail(`命令面板没有打开（要执行「${label}」）`)
    return
  }
  await ctx.evalInPage(`(() => {
    const el = document.querySelector('.palette-input')
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(label)})
    el.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`)
  await ctx.sleep(250)
  const first = (await ctx.evalInPage(
    `document.querySelector('.palette-row .palette-label')?.textContent ?? ''`
  )) as string
  if (first !== label) {
    ctx.fail(`命令面板里第一项不是「${label}」，而是「${first || '(空)'}」`)
    await ctx.evalInPage(
      `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`
    )
    return
  }
  await ctx.evalInPage(`document.querySelector('.palette-row').click()`)
}

/**
 * 窗口以外的三条路：关单个标签、关全部标签、切换目录。它们都在渲染进程里用 window.confirm 问；
 * 这里把 confirm 换成录音机——既看它问没问，也由它替用户回答。
 */
async function stubConfirm(ctx: CloseProbeContext): Promise<void> {
  await ctx.evalInPage(`(() => {
    window.__probeConfirms = []
    window.__probeAnswer = false
    window.confirm = (message) => { window.__probeConfirms.push(String(message)); return window.__probeAnswer }
    return true
  })()`)
}

async function askedConfirm(ctx: CloseProbeContext, fragment: string): Promise<boolean> {
  const messages = (await ctx.evalInPage('window.__probeConfirms')) as string[]
  return messages.some((message) => message.includes(fragment))
}

async function guardsInsideTheWindow(ctx: CloseProbeContext): Promise<void> {
  const { file } = await prepare(ctx, '// probe-close-all')
  await stubConfirm(ctx)

  // 1) 关单个标签
  await ctx.evalInPage(`document.querySelector('.tab.is-active .tab-close')?.click()`)
  await ctx.sleep(300)
  if ((await tabCount(ctx)) !== 1) ctx.fail('关单个标签：用户选了不关，标签却没了')
  if (!(await askedConfirm(ctx, '未保存'))) ctx.fail('关单个标签：有未保存的修改却没有问')

  // 2) 关全部标签
  await runCommand(ctx, '关闭全部标签')
  await ctx.sleep(300)
  if ((await tabCount(ctx)) !== 1) ctx.fail('关闭全部标签：用户选了不关，标签却没了')
  if (!(await askedConfirm(ctx, '关闭全部标签'))) ctx.fail('关闭全部标签：有未保存的修改却没有问')

  // 3) 切换目录。目录一旦选了，主进程那边就已经切换过去了，所以必须在弹目录对话框之前问
  const rootBefore = (await ctx.evalInPage('window.api.getRoot()')) as string
  await ctx.evalInPage(
    `(() => { const b = [...document.querySelectorAll('.side-tabs .ghost-btn')].find((x) => x.textContent === '打开'); b?.click(); return true })()`
  )
  await ctx.sleep(300)
  if ((await ctx.evalInPage('window.api.getRoot()')) !== rootBefore) {
    ctx.fail('切换目录：用户选了不换，目录却换了')
  }
  if (!(await askedConfirm(ctx, '切换目录'))) ctx.fail('切换目录：有未保存的修改却没有问')

  // 4) 重启并安装更新。走的是真实的 update:install 通道；这一轮的更新器是假的，它有没有被启动，calls 里一清二楚
  if (!ctx.updater) {
    ctx.fail('安装更新探针需要 ALGO_SMOKE_FAKE_UPDATE=1')
  } else {
    ctx.updater.emit('update-downloaded', { version: '99.0.0' })
    closeGuardTrace.length = 0
    const status = (await ctx.evalInPage('window.api.updateInstall()')) as { state?: string } | null
    expectTrace(ctx, '安装更新（取消）', STAY)
    if (ctx.updater.calls.includes('quitAndInstall')) ctx.fail('安装更新：用户选了取消，安装器却被启动了')
    if (status?.state !== 'downloaded') {
      ctx.fail(`安装更新：取消后状态应该还是「已下载」，实际是 ${status?.state ?? '(无)'}`)
    }
    if ((await tabCount(ctx)) !== 1) ctx.fail('安装更新：取消后标签不见了')
  }

  // 5) 关全部标签、这次用户选「先保存」：文件真的写盘之后才关
  await ctx.evalInPage(`(() => { window.__probeAnswer = true; return true })()`)
  await runCommand(ctx, '关闭全部标签')
  const closed = await until(ctx, async () => (await tabCount(ctx)) === 0)
  if (!closed) ctx.fail('关闭全部标签（先保存）：标签没有关掉')
  await checkDisk(ctx, '关闭全部标签（先保存）', async () => {
    if (!(await diskText(file)).includes('// probe-close-all')) throw new Error('标签关了，但修改没有写盘')
  })

  // 6) 关窗口、用户点「取消」：窗口和修改都原样留着
  await prepare(ctx, '// probe-stay')
  await attemptClose(ctx)
  expectTrace(ctx, '关窗口（取消）', STAY)
  if (ctx.win.isDestroyed()) ctx.fail('关窗口（取消）：窗口却没了')
  await checkDisk(ctx, '关窗口（取消）', async () => {
    if ((await diskText(file)).includes('// probe-stay')) throw new Error('用户选了取消，修改却被写进了磁盘')
  })

  // 7) 同一个窗口再关一次、这次选「保存并关闭」：上一次的取消不能留下后遗症
  await attemptClose(ctx)
  expectTrace(ctx, '关窗口（保存并关闭）', SAVED)
  await expectWindowGone(ctx, '关窗口（保存并关闭）')
  await checkDisk(ctx, '关窗口（保存并关闭）', async () => {
    const after = await diskText(file)
    if (!after.includes('// probe-stay') || !after.includes('// probe-close-all')) {
      throw new Error('选了「保存并关闭」，修改却没有写盘')
    }
  })
}

export async function runCloseProbe(ctx: CloseProbeContext): Promise<void> {
  console.log(`[smoke] step: 关闭守卫（${ctx.mode}）`)
  // 工作区是异步打开的：等文件树出来再动手
  const tree = await until(
    ctx,
    async () =>
      ((await ctx.evalInPage(`document.querySelectorAll('[data-type="file"]').length`)) as number) > 0
  )
  if (!tree) {
    ctx.fail('关闭守卫探针启动后没有看到文件树')
    return
  }

  switch (ctx.mode) {
    case 'guards':
      await guardsInsideTheWindow(ctx)
      break

    case 'discard': {
      const { file, before } = await prepare(ctx, '// probe-discard')
      await attemptClose(ctx)
      expectTrace(ctx, '不保存', DISCARDED)
      await expectWindowGone(ctx, '不保存')
      await checkDisk(ctx, '不保存', async () => {
        const after = await diskText(file)
        if (after !== before) throw new Error('选了「不保存」，磁盘上的文件却被改了')
      })
      break
    }

    case 'clean': {
      // 一个字没改就关：只问一次，一个对话框都不弹
      await prepare(ctx, null)
      await attemptClose(ctx)
      expectTrace(ctx, '没有未保存的文件', CLEAN)
      await expectWindowGone(ctx, '没有未保存的文件')
      break
    }

    case 'save-failed': {
      const { file, before } = await prepare(ctx, '// probe-save-failed')
      // 只读属性让写盘失败（Windows 上是 EPERM），模拟「磁盘写不进去」
      chmodSync(file, 0o444)
      try {
        await attemptClose(ctx)
      } finally {
        chmodSync(file, 0o666)
      }
      expectTrace(ctx, '保存失败', SAVE_FAILED)
      if (ctx.win.isDestroyed()) ctx.fail('保存失败后用户选了取消：窗口却没了')
      if (!(await editorText(ctx)).includes('// probe-save-failed')) {
        ctx.fail('保存失败后用户选了取消：编辑器里的修改却不见了')
      }
      // 对话框里要告诉用户是哪个文件、为什么没存下来；Electron 给 IPC 错误套的那层包装不该出现
      const reason = closeGuardTrace.find((step) => step.startsWith('save-error:')) ?? ''
      if (!reason.includes('main.cpp')) ctx.fail(`保存失败的对话框没有指出是哪个文件：${reason || '(空)'}`)
      if (reason.includes('Error invoking remote method')) ctx.fail(`保存失败的对话框里带着 IPC 包装文本：${reason}`)
      await checkDisk(ctx, '保存失败', async () => {
        if ((await diskText(file)) !== before) throw new Error('写盘失败了，磁盘上的文件却变了')
      })
      break
    }

    case 'hang': {
      const { file, before } = await prepare(ctx, '// probe-hang')
      // 让渲染进程的主线程忙 20 秒：IPC 消息排着队，没有人处理
      void Promise.resolve(
        ctx.evalInPage(`(() => { const end = Date.now() + 20000; while (Date.now() < end) {} return true })()`)
      ).catch(() => {})
      await ctx.sleep(300)
      const elapsed = await attemptClose(ctx)
      expectTrace(ctx, '没有响应', FORCED)
      // 等满 5 秒超时就该有决定，不能被卡死的渲染进程拖住
      if (elapsed > 12_000) ctx.fail(`渲染进程卡死时关闭耗时 ${elapsed}ms，远超 5 秒超时`)
      await expectWindowGone(ctx, '没有响应')
      // 这种情况修改救不回来（渲染进程已经不工作了），但磁盘上的文件不能被动
      await checkDisk(ctx, '没有响应', async () => {
        if ((await diskText(file)) !== before) throw new Error('磁盘上的文件被改了')
      })
      break
    }

    case 'crashed': {
      const { file, before } = await prepare(ctx, '// probe-crash')
      const gone = new Promise<boolean>((resolve) => {
        ctx.win.webContents.once('render-process-gone', () => resolve(true))
      })
      ctx.win.webContents.forcefullyCrashRenderer()
      if (!(await Promise.race([gone, ctx.sleep(5000).then(() => false)]))) {
        // 渲染进程还活着就别往下关：没有脚本应答，真对话框会把冒烟挂住
        ctx.fail('没能让渲染进程崩溃，这个场景没法验证')
        return
      }
      await ctx.sleep(200)
      const elapsed = await attemptClose(ctx)
      expectTrace(ctx, '崩溃后关闭', CRASHED)
      // 渲染进程都没了，不可能还有东西可保存：不该干等 5 秒超时，也不该弹「没有响应」
      if (elapsed > 3000) ctx.fail(`渲染进程崩溃后关闭耗时 ${elapsed}ms，不该等超时`)
      await expectWindowGone(ctx, '崩溃后关闭')
      await checkDisk(ctx, '崩溃后关闭', async () => {
        if ((await diskText(file)) !== before) throw new Error('磁盘上的文件被改了')
      })
      break
    }
  }
}
