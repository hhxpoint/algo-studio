import { shell } from 'electron'
import { isExternalHttpUrl } from './core/app-page'
import { testEnv } from './core/test-hooks'

/**
 * 冒烟期间「交给系统浏览器」的链接只记录、不真的打开——
 * 否则每次 npm run smoke 都会在开发者机器上弹出浏览器窗口。
 */
export const externalOpenedForTest: string[] = []

/**
 * 交给系统浏览器打开一个外部链接。只有不带凭据的 http / https 才放行。
 * 题面里的链接、Monaco 认出的 URL 都走这里；file: 与自定义协议在 isExternalHttpUrl 就被挡下。
 */
export function openExternal(url: string): void {
  if (!isExternalHttpUrl(url)) return
  if (testEnv('ALGO_SMOKE') === '1') {
    externalOpenedForTest.push(url)
    return
  }
  void shell.openExternal(url).catch((err: unknown) => {
    console.warn(`[window] 系统浏览器打开失败: ${url} ${String(err)}`)
  })
}
