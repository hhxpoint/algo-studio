/**
 * 调试的数据形状：主进程的调试服务算、渲染进程显示，两边共用。
 *
 * 只支持 C++（gdb/MI）和 Python（内置解释器 + trace 原型），
 * 每次只调试当前打开的那个源文件。
 */

export type DebugLang = 'cpp' | 'python'

export type DebugStatus =
  | 'idle'
  | 'starting'
  | 'running'
  | 'paused'
  | 'exited'
  | 'error'

export interface DebugVariable {
  name: string
  value: string
  type?: string
}

export interface DebugStop {
  reason: 'entry' | 'breakpoint' | 'step'
  /** 源文件绝对路径（与发起调试的文件一致） */
  file: string
  line: number
  function?: string
  variables: DebugVariable[]
}

export interface DebugSnapshot {
  /** 是否有会话（含已结束、等待用户关闭的状态） */
  active: boolean
  sessionId: number
  status: DebugStatus
  lang: DebugLang | null
  file: string | null
  stop: DebugStop | null
  output: string
  stderr: string
  compileOutput: string
  error: string | null
  exitCode: number | null
  truncated: boolean
}

export interface DebugStartRequest {
  file: string
  lang: DebugLang
  stdin: string
  breakpoints: number[]
}

export type DebugCommand = 'continue' | 'next' | 'step' | 'out' | 'stop'

export const IDLE_DEBUG: DebugSnapshot = {
  active: false,
  sessionId: 0,
  status: 'idle',
  lang: null,
  file: null,
  stop: null,
  output: '',
  stderr: '',
  compileOutput: '',
  error: null,
  exitCode: null,
  truncated: false
}

export const DEBUG_COMMANDS: DebugCommand[] = ['continue', 'next', 'step', 'out', 'stop']

export function isDebugLang(value: unknown): value is DebugLang {
  return value === 'cpp' || value === 'python'
}

export function isDebugCommand(value: unknown): value is DebugCommand {
  return typeof value === 'string' && (DEBUG_COMMANDS as string[]).includes(value)
}
