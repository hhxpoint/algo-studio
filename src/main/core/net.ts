/**
 * 对外站响应的小工具。
 *
 * 题库页面来自第三方站点。读多少进内存不该由对方决定：
 * 一个没完没了的响应，或者一个异常巨大的页面，不该把应用拖垮。
 */

/** 响应正文超过了允许的大小 */
export class BodyTooLargeError extends Error {
  constructor(readonly bytes: number) {
    super(`响应太大（超过 ${bytes} 字节）`)
    this.name = 'BodyTooLargeError'
  }
}

/**
 * 读取响应正文，超过 maxBytes 就中止。
 * 按 UTF-8 解码：力扣与洛谷的页面都是 UTF-8，和 response.text() 的默认行为一致。
 */
export async function readBodyCapped(response: Response, maxBytes: number): Promise<string> {
  // 对方声明了长度就先看声明，省得白读一遍
  const declared = Number(response.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > maxBytes) throw new BodyTooLargeError(declared)

  // 没有流可读（或者是个替身）：退回普通读法
  if (!response.body) return response.text()

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let received = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    received += value.byteLength
    if (received > maxBytes) {
      // 停止下载，不让剩下的数据继续占着连接
      await reader.cancel().catch(() => {})
      throw new BodyTooLargeError(received)
    }
    chunks.push(value)
  }

  const joined = new Uint8Array(received)
  let offset = 0
  for (const chunk of chunks) {
    joined.set(chunk, offset)
    offset += chunk.byteLength
  }
  return new TextDecoder().decode(joined)
}
