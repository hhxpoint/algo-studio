import { describe, expect, it } from 'vitest'
import { errorText } from './errors'

describe('errorText', () => {
  it('去掉 Electron 给 IPC 错误套的那层包装，包括紧跟着的「Error:」', () => {
    expect(
      errorText(
        new Error(
          "Error invoking remote method 'workspace:write': Error: EPERM: operation not permitted, open 'C:/x/main.cpp'"
        )
      )
    ).toBe("EPERM: operation not permitted, open 'C:/x/main.cpp'")
  })

  it('主进程自己抛的中文错误也只剩正文', () => {
    expect(errorText(new Error("Error invoking remote method 'oj:fetch': Error: 不允许的调用来源"))).toBe(
      '不允许的调用来源'
    )
  })

  it('不是 IPC 包装的错误原样保留', () => {
    expect(errorText(new Error('文档已经关闭'))).toBe('文档已经关闭')
    expect(errorText(new TypeError('Failed to fetch'))).toBe('Failed to fetch')
  })

  it('不是 Error 的值转成字符串', () => {
    expect(errorText('磁盘已满')).toBe('磁盘已满')
    expect(errorText(42)).toBe('42')
  })
})
