/**
 * 「这是不是我们自己的页面」的唯一判据。
 *
 * 应用只有一页：打包后是 file:// 下的 index.html，开发时是 Vite dev server。
 * 题面来自外站，渲染进程因此被视为不可信——主进程的每一道 IPC、每一次窗口内跳转，
 * 都要用这里的方法回答同一个问题：对面还是我们自己那一页吗。
 * 判据只放一处，免得导航拦截和 IPC 校验各写一套、慢慢漂移。
 */

const pages = new Set<string>()

/** 启动时登记应用入口页面的地址（开发模式是 dev server，打包后是 index.html） */
export function registerAppPage(url: string): void {
  pages.add(url)
}

export function appPages(): string[] {
  return [...pages]
}

/**
 * 页面身份 = 协议 + 主机 + 路径。
 * hash 与 query 属于同一份文档，变了也不算换页面；解析不了的地址没有身份。
 */
export function pageIdentity(raw: string): string | null {
  try {
    const url = new URL(raw)
    const identity = `${url.protocol}//${url.host}${url.pathname}`
    // Windows 的文件路径不区分大小写，file: 地址同理
    return process.platform === 'win32' ? identity.toLowerCase() : identity
  } catch {
    return null
  }
}

export function isSamePage(a: string, b: string): boolean {
  const left = pageIdentity(a)
  return left !== null && left === pageIdentity(b)
}

/** 一个来源必要的全部信息：把 Electron 的事件对象拍平，方便单测 */
export interface SenderView {
  /** 来源页面的地址 */
  url: string
  /** 是不是主框架；子框架一律不信，哪怕它就在我们自己的页面里 */
  isMainFrame: boolean
  /** 来源是否还活着；框架已销毁时 Electron 给的是 null */
  alive: boolean
}

/** IPC 的调用方是不是「我们自己的页面、主框架、且还活着」 */
export function isTrustedSender(sender: SenderView, pagesToTrust: string[] = appPages()): boolean {
  if (!sender.alive || !sender.isMainFrame) return false
  return pagesToTrust.some((page) => isSamePage(page, sender.url))
}

/**
 * 可以交给系统浏览器打开的地址：只有不带凭据的 http / https。
 * file:、自定义协议、javascript: 一律不碰——系统浏览器对它们的行为不受我们控制。
 */
export function isExternalHttpUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false
    return !url.username && !url.password
  } catch {
    return false
  }
}
