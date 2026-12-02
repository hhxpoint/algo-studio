import { describe, expect, it } from 'vitest'
import { frameMessage, MessageParser, ProtocolError } from './jsonrpc'

describe('LSP 消息帧', () => {
  it('编码后再解析，中文按字节长度而不是字符数', () => {
    const parser = new MessageParser()
    const frame = frameMessage({ id: 1, method: 'test', params: { text: '两数之和' } })
    const messages = parser.push(frame)
    expect(messages).toHaveLength(1)
    expect(messages[0]).toMatchObject({ id: 1, method: 'test', params: { text: '两数之和' } })
  })

  it('一个 chunk 里有多条消息时全部吐出', () => {
    const parser = new MessageParser()
    const frames = Buffer.concat([
      frameMessage({ id: 1, result: 'a' }),
      frameMessage({ method: 'note', params: 2 })
    ])
    const messages = parser.push(frames)
    expect(messages.map((m) => m.id ?? m.method)).toEqual([1, 'note'])
  })

  it('头部被拆成多个 chunk 也能等到完整消息再解析', () => {
    const parser = new MessageParser()
    const frame = frameMessage({ id: 7, result: { ok: true } })
    expect(parser.push(frame.subarray(0, 8))).toHaveLength(0)
    expect(parser.push(frame.subarray(8, 20))).toHaveLength(0)
    const messages = parser.push(frame.subarray(20))
    expect(messages).toHaveLength(1)
    expect(messages[0].result).toEqual({ ok: true })
  })

  it('Content-Length 大小写不敏感', () => {
    const body = Buffer.from(JSON.stringify({ jsonrpc: '2.0', id: 2, result: null }), 'utf8')
    const frame = Buffer.concat([
      Buffer.from(`content-length: ${body.length}\r\n\r\n`, 'ascii'),
      body
    ])
    const parser = new MessageParser()
    expect(parser.push(frame)).toHaveLength(1)
  })

  it('缺少 Content-Length 直接报协议错误，不靠猜', () => {
    const parser = new MessageParser()
    expect(() => parser.push(Buffer.from('X-Test: 1\r\n\r\n{}', 'ascii'))).toThrow(ProtocolError)
  })
})
