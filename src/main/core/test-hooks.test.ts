import { afterEach, describe, expect, it } from 'vitest'
import { detectPackaged, isPackagedBuild, testEnv } from './test-hooks'

describe('测试开关的门禁', () => {
  const originalElectron = Object.getOwnPropertyDescriptor(process.versions, 'electron')
  const originalDefaultApp = Object.getOwnPropertyDescriptor(process, 'defaultApp')

  function pretend(electron: string | undefined, defaultApp: boolean | undefined): void {
    Object.defineProperty(process.versions, 'electron', {
      value: electron,
      configurable: true,
      enumerable: true
    })
    Object.defineProperty(process, 'defaultApp', { value: defaultApp, configurable: true })
  }

  afterEach(() => {
    if (originalElectron) Object.defineProperty(process.versions, 'electron', originalElectron)
    else delete (process.versions as Record<string, unknown>).electron
    if (originalDefaultApp) Object.defineProperty(process, 'defaultApp', originalDefaultApp)
    else Reflect.deleteProperty(process, 'defaultApp')
  })

  it('纯 Node（vitest）不算正式安装包', () => {
    expect(detectPackaged(undefined, undefined)).toBe(false)
  })

  it('「electron .」启动时 defaultApp 为 true，不算正式安装包', () => {
    expect(detectPackaged('41.7.1', true)).toBe(false)
  })

  it('正式安装包、以及以 Node 模式运行的 Electron 子进程，都按正式安装包对待', () => {
    expect(detectPackaged('41.7.1', undefined)).toBe(true)
    expect(detectPackaged('41.7.1', false)).toBe(true)
  })

  it('正式安装包里，环境变量即使设了也读不到', () => {
    process.env['ALGO_SMOKE'] = '1'
    try {
      pretend('41.7.1', undefined)
      expect(isPackagedBuild()).toBe(true)
      expect(testEnv('ALGO_SMOKE')).toBeUndefined()
      pretend('41.7.1', true)
      expect(isPackagedBuild()).toBe(false)
      expect(testEnv('ALGO_SMOKE')).toBe('1')
    } finally {
      delete process.env['ALGO_SMOKE']
    }
  })
})
