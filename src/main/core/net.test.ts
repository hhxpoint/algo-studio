import { describe, expect, it } from 'vitest'
import { BodyTooLargeError, readBodyCapped } from './net'

/** 一块一块吐数据的响应，用来模拟边下载边超限 */
function streamed(chunks: string[]): Response {
  const encoder = new TextEncoder()
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk))
        controller.close()
      }
    })
  )
}

describe('readBodyCapped', () => {
  it('没超限的响应原样读回，中文也正常', async () => {
    expect(await readBodyCapped(streamed(['两数', '之和']), 100)).toBe('两数之和')
  })

  it('响应头里声明的大小已经超限：直接拒绝，不去读正文', async () => {
    const response = new Response('x', { headers: { 'content-length': '999' } })
    await expect(readBodyCapped(response, 100)).rejects.toBeInstanceOf(BodyTooLargeError)
  })

  it('边读边超限：读到超出的那一块就停，不等整个响应结束', async () => {
    let pulled = 0
    const encoder = new TextEncoder()
    const response = new Response(
      new ReadableStream<Uint8Array>({
        pull(controller) {
          pulled += 1
          if (pulled <= 50) controller.enqueue(encoder.encode('x'.repeat(1000)))
          else controller.close()
        }
      })
    )
    await expect(readBodyCapped(response, 2500)).rejects.toBeInstanceOf(BodyTooLargeError)
    // 上限是 2.5 块，多读一两块就停了；50 块全读完才报错是不对的
    expect(pulled).toBeLessThan(10)
  })

  it('没有正文流可以读：退回 response.text()', async () => {
    const response = new Response('plain')
    // 测试替身和某些环境里没有 body 流
    Object.defineProperty(response, 'body', { value: null })
    expect(await readBodyCapped(response, 100)).toBe('plain')
  })
})
