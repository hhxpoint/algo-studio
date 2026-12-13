/**
 * 给用户看的错误文案。
 *
 * 主进程的 IPC 处理器抛出的错误，到渲染进程时会被 Electron 包一层：
 * `Error invoking remote method 'workspace:write': Error: EPERM: operation not permitted`。
 * 通道名和紧跟着的那个「Error:」对用户没有任何意义，去掉。
 */
export function errorText(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  return raw.replace(/^Error invoking remote method '[^']*':\s*(?:[A-Za-z]*Error:\s*)?/, '')
}
