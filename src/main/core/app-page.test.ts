import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { isExternalHttpUrl, isSamePage, isTrustedSender, pageIdentity } from './app-page'

const APP = 'file:///C:/Apps/Algo%20Studio/resources/app.asar/out/renderer/index.html'
const DEV = 'http://localhost:5173/'

describe('页面身份', () => {
  it('hash 与 query 变了仍是同一页', () => {
    expect(isSamePage(APP, `${APP}#/some/route`)).toBe(true)
    expect(isSamePage(APP, `${APP}?t=1734000000000`)).toBe(true)
    expect(isSamePage(DEV, `${DEV}?token=abc`)).toBe(true)
  })

  it('换了文件、换了站点、换了端口，都不是同一页', () => {
    expect(isSamePage(APP, APP.replace('index.html', 'other.html'))).toBe(false)
    expect(isSamePage(APP, 'https://leetcode.cn/problems/two-sum/')).toBe(false)
    expect(isSamePage(DEV, 'http://localhost:5174/')).toBe(false)
    expect(isSamePage(DEV, 'http://127.0.0.1:5173/')).toBe(false)
    // 同一个文件名、但落在别的目录里（例如工作区里的一份 index.html）
    expect(isSamePage(APP, 'file:///C:/work/solutions/index.html')).toBe(false)
  })

  it('解析不了的地址没有身份', () => {
    for (const bad of ['', 'not a url', '::']) {
      expect(pageIdentity(bad), bad).toBeNull()
      expect(isSamePage(APP, bad), bad).toBe(false)
    }
  })

  it('about:blank 与 data: 地址永远不是我们的页面', () => {
    expect(isSamePage(APP, 'about:blank')).toBe(false)
    expect(isSamePage(APP, 'data:text/html,<script>alert(1)</script>')).toBe(false)
  })

  it('地址里的中文与百分号编码被当成同一个页面', () => {
    const fromPath = pathToFileURL('C:\\Users\\卒星轩\\Apps\\index.html').href
    const encoded = 'file:///C:/Users/%E5%8D%92%E6%98%9F%E8%BD%A9/Apps/index.html'
    expect(fromPath).toBe(encoded)
    expect(isSamePage(fromPath, encoded)).toBe(true)
  })

  it('file: 地址的比较大小写与平台保持一致', () => {
    const lower = APP.toLowerCase()
    if (process.platform === 'win32') {
      expect(isSamePage(APP, lower)).toBe(true)
    } else {
      expect(isSamePage(APP, lower)).toBe(false)
    }
  })
})

describe('可信来源', () => {
  const pages = [APP]

  it('我们自己的页面、主框架、活着 => 可信', () => {
    expect(isTrustedSender({ url: APP, isMainFrame: true, alive: true }, pages)).toBe(true)
    expect(isTrustedSender({ url: `${APP}#/x`, isMainFrame: true, alive: true }, pages)).toBe(true)
  })

  it('外站页面即使是主框架也不可信', () => {
    expect(
      isTrustedSender({ url: 'https://evil.example/', isMainFrame: true, alive: true }, pages)
    ).toBe(false)
  })

  it('自己页面里的子框架不可信', () => {
    expect(isTrustedSender({ url: APP, isMainFrame: false, alive: true }, pages)).toBe(false)
  })

  it('框架已销毁不可信', () => {
    expect(isTrustedSender({ url: APP, isMainFrame: true, alive: false }, pages)).toBe(false)
  })

  it('还没登记任何页面时，什么都不信', () => {
    expect(isTrustedSender({ url: APP, isMainFrame: true, alive: true }, [])).toBe(false)
  })
})

describe('可以交给系统浏览器打开的地址', () => {
  it('普通的 http / https 可以', () => {
    expect(isExternalHttpUrl('https://leetcode.cn/problems/two-sum/')).toBe(true)
    expect(isExternalHttpUrl('http://localhost:3000/a?b=1#c')).toBe(true)
  })

  it('其它协议一律不碰', () => {
    for (const bad of [
      'javascript:alert(1)',
      'file:///C:/Windows/System32/cmd.exe',
      'mailto:a@b.c',
      'ms-settings:privacy',
      'shell:downloads',
      'data:text/html,<script>alert(1)</script>'
    ]) {
      expect(isExternalHttpUrl(bad), bad).toBe(false)
    }
  })

  it('地址里夹带凭据的不碰（钓鱼常用套路）', () => {
    expect(isExternalHttpUrl('https://github.com:secret@evil.example/')).toBe(false)
  })

  it('解析不了的字符串不碰', () => {
    expect(isExternalHttpUrl('')).toBe(false)
    expect(isExternalHttpUrl('见 https://example.com')).toBe(false)
  })
})
