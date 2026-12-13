import { promises as fs } from 'node:fs'

/**
 * 文本文件的读取与解码。不依赖 electron，单测直接跑。
 *
 * 判题工作区里不只有源码：编译产物、图片、从别处拷来的旧代码都在同一个目录里。
 * 把二进制或 GBK 文件当 UTF-8 硬读，界面上是一屏乱码，用户随手一保存，
 * 原文件就被写坏了——而且是静默的。所以这里宁可拒绝打开。
 */

/** 只嗅探开头这一段：足够认出 PE 文件、图片、UTF-16 文本 */
const SNIFF_BYTES = 8192

export class UnsupportedTextFileError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'UnsupportedTextFileError'
  }
}

/** 不带 BOM 的 UTF-16：ASCII 范围的字符每隔一个字节就是 0，纯二进制很少这样规整 */
function looksLikeUtf16(probe: Buffer): boolean {
  const sample = probe.subarray(0, 64)
  if (sample.length < 8) return false
  let zeroAtOdd = 0
  let zeroAtEven = 0
  for (let i = 0; i < sample.length; i++) {
    if (sample[i] !== 0) continue
    if (i % 2) zeroAtOdd++
    else zeroAtEven++
  }
  const pairs = Math.floor(sample.length / 2)
  return (
    (zeroAtOdd >= pairs * 0.9 && zeroAtEven === 0) || (zeroAtEven >= pairs * 0.9 && zeroAtOdd === 0)
  )
}

/** 把文件字节解码成编辑器文本；解不了就明确拒绝 */
export function decodeText(data: Buffer): string {
  const hasBom = (data[0] === 0xff && data[1] === 0xfe) || (data[0] === 0xfe && data[1] === 0xff)
  const probe = data.subarray(0, SNIFF_BYTES)
  if (hasBom || looksLikeUtf16(probe)) {
    throw new UnsupportedTextFileError('文件是 UTF-16 编码，暂不支持编辑，没有打开')
  }
  if (probe.includes(0)) {
    throw new UnsupportedTextFileError('这是二进制文件，没有打开（避免保存时把原文件写坏）')
  }
  try {
    // ignoreBOM 的意思是「不要吞掉 BOM」：带 BOM 的文件要原样读出来，保存时才不会把它弄丢
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data)
  } catch {
    throw new UnsupportedTextFileError(
      '文件不是 UTF-8 编码（可能是 GBK 等），暂不支持编辑；没有打开，避免保存时把原文件写坏'
    )
  }
}

/** 读一个文本文件；超过上限、不是普通文件、解不了码都会抛错 */
export async function readTextFile(file: string, maxBytes: number): Promise<string> {
  const stat = await fs.stat(file)
  if (!stat.isFile()) throw new UnsupportedTextFileError('这不是一个文件，不能在编辑器里打开')
  if (stat.size > maxBytes) {
    throw new Error(`文件超过 ${maxBytes / 1024 / 1024}MB，暂不支持打开`)
  }
  return decodeText(await fs.readFile(file))
}
