import { marked } from 'marked'
import DOMPurify from 'dompurify'

marked.setOptions({ gfm: true, breaks: false })

// 题面里的链接一律「新开窗口」。在 Electron 里这会走到主进程的 setWindowOpenHandler，
// 由它交给系统浏览器。不加 target 的话，点击就是「当前窗口内跳转」——整个应用会被带到外站，
// 而 preload 暴露的 window.api（读写文件、运行程序）会原样留在那个外站页面上。
// 主进程另有 will-navigate 兜底；这里是第一道，保证链接还能正常打开。
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('target', '_blank')
    node.setAttribute('rel', 'noopener noreferrer')
  }
})

/** 题面来自外部，必须先消毒再进 innerHTML。禁掉原始 HTML 里的脚本与事件属性。 */
export function renderMarkdown(markdown: string): string {
  const html = marked.parse(markdown, { async: false }) as string
  return DOMPurify.sanitize(html, {
    FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed'],
    FORBID_ATTR: ['onerror', 'onload', 'onclick']
  })
}

declare global {
  interface Window {
    /** 冒烟专用：让主进程能对渲染结果做断言 */
    __algoRenderMarkdown?: (markdown: string) => string
  }
}

// 冒烟模式专用：把渲染函数暴露给主进程的 executeJavaScript，正常运行时什么都不做
if (typeof window !== 'undefined' && window.api?.smokeMode) {
  window.__algoRenderMarkdown = renderMarkdown
}
