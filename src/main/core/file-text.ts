/**
 * 判断一段字节是不是能当文本读。搜索和「打开文件」必须用同一套判断，
 * 否则树里点得开的文件搜不到，搜索报出来的文件点开又是乱码。
 */

/**
 * 严格按 UTF-8 解码。二进制（含 NUL 字节）和 GBK/UTF-16 这类非 UTF-8 内容
 * 一律拒绝：与其显示一屏乱码，不如明确告诉用户「这不是文本」。
 */
export function decodeText(data: Buffer): string {
  if (data.includes(0)) throw new Error('不是文本文件')
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data)
  } catch {
    throw new Error('不是 UTF-8 文本')
  }
}
