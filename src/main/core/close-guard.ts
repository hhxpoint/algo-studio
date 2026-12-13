/**
 * 关闭窗口前的「有没有没保存的东西」检查。
 *
 * 纯流程，不依赖 electron：对话框怎么弹、渲染进程怎么问，都由调用方注入，
 * 这样每一个分支都能用假的依赖直接单测。真正的接线和文案在 ipc/lifecycle.ts。
 *
 * 这段流程两头都是坑：拦得太死，用户关不掉窗口；放得太松，没保存的代码就没了。
 * 所以原则是——只要拿不准，就不关。
 */

export interface CloseCheck {
  /** 还没保存的文件数 */
  dirty: number
  /** 保存过程中出现的第一个错误 */
  error?: string | null
}

/** 需要问用户的场合 */
export type ClosePrompt =
  | { kind: 'unsaved'; dirty: number }
  | { kind: 'unresponsive' }
  | { kind: 'save-failed'; error: string; remaining: number }

/** 对话框里的三类按钮。各场合对应哪个文案由调用方决定 */
export type CloseChoice = 'primary' | 'secondary' | 'cancel'

export interface CloseGuardDeps {
  /**
   * 向渲染进程询问（check）或下达保存指令（save）。
   * 返回 null 表示渲染进程没有响应——崩溃、卡死，或者还没加载完。
   */
  ask(action: 'check' | 'save'): Promise<CloseCheck | null>
  /** 弹对话框，等用户选择 */
  confirm(prompt: ClosePrompt): Promise<CloseChoice>
}

export type CloseOutcome =
  /** 可以关了。force 为 true 表示渲染进程没响应，别指望它能配合着正常关闭 */
  | { close: true; force: boolean }
  /** 留在原地 */
  | { close: false }

export async function resolveClose(deps: CloseGuardDeps): Promise<CloseOutcome> {
  const state = await deps.ask('check')

  if (state === null) {
    // 渲染进程没有响应。不能把用户锁在窗口里，但也不能装作没东西要保存：问一句。
    const choice = await deps.confirm({ kind: 'unresponsive' })
    // 渲染进程不配合，关窗只能靠强拆（destroy）；取消则什么都不做
    return choice === 'primary' ? { close: true, force: true } : { close: false }
  }

  if (state.dirty <= 0) return { close: true, force: false }

  const choice = await deps.confirm({ kind: 'unsaved', dirty: state.dirty })
  // cancel：什么都不做。secondary（不保存）：直接关。
  if (choice === 'cancel') return { close: false }
  if (choice === 'secondary') return { close: true, force: false }

  // primary（保存并关闭）：让渲染进程把没保存的都写盘，再看结果
  const saved = await deps.ask('save')
  if (saved === null) return { close: false }

  const remaining = saved.dirty
  if (remaining <= 0 && !saved.error) return { close: true, force: false }

  const retry = await deps.confirm({
    kind: 'save-failed',
    error: saved.error ?? '未知错误',
    remaining: Math.max(remaining, 1)
  })
  return retry === 'primary' ? { close: true, force: false } : { close: false }
}
