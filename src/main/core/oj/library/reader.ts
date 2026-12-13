/**
 * 标准答案模型读输入用的工具。
 *
 * 模型拿到的是输入的各行。题目大多按「空格分隔的 token」读入，所以这里把所有行
 * 拼成一段文本，再在上面顺序扫描。
 *
 * 扫描直接在原文本上按字符进行，不为每个 token 生成中间字符串：最大的几组输入有
 * 几十万个数，这里是一道题生成数据时的热点。（正则 /\s+/ 切分更慢：实测 200 万个
 * token 要 819 毫秒。）生成器保证行内只有空格分隔、没有行尾空白，结构校验会检查。
 */
import type { Rng } from './rng'

export class Reader {
  private readonly text: string
  private pos = 0

  constructor(lines: readonly string[]) {
    this.text = lines.join(' ')
  }

  private skipBlanks(): void {
    while (this.pos < this.text.length && this.text.charCodeAt(this.pos) === 32) this.pos++
  }

  /** 读一段不含空白的字符 */
  next(): string {
    this.skipBlanks()
    const start = this.pos
    while (this.pos < this.text.length && this.text.charCodeAt(this.pos) !== 32) this.pos++
    if (this.pos === start) throw new Error('输入不够读：模型比题面多要了数据')
    return this.text.slice(start, this.pos)
  }

  /** 读一个十进制整数（可以有负号）。超出安全整数范围视为模型写错了 */
  int(): number {
    this.skipBlanks()
    const start = this.pos
    let negative = false
    if (this.text.charCodeAt(this.pos) === 45) {
      negative = true
      this.pos++
    }
    let value = 0
    let digits = 0
    while (this.pos < this.text.length) {
      const code = this.text.charCodeAt(this.pos)
      if (code < 48 || code > 57) break
      value = value * 10 + (code - 48)
      this.pos++
      digits++
    }
    if (digits === 0) {
      const shown = this.text.slice(start, start + 20)
      throw new Error(shown ? `模型读到的不是整数：${shown}` : '输入不够读：模型比题面多要了数据')
    }
    if (!Number.isSafeInteger(value)) {
      throw new Error(`模型读到的整数超出了安全范围：${this.text.slice(start, this.pos)}`)
    }
    return negative ? -value : value
  }

  /** 读 n 个整数 */
  ints(n: number): number[] {
    const values: number[] = new Array(n)
    for (let i = 0; i < n; i++) values[i] = this.int()
    return values
  }

  /** 还有多少个字符没读。模型读完了题面声明的全部输入之后，这里应该是 0 */
  get leftover(): number {
    this.skipBlanks()
    return this.text.length - this.pos
  }
}


/** 生成一组「递增的正整数」：很多题目要的是互不相同的有序数据 */
export function sortedDistinct(rng: Rng, n: number, max: number): number[] {
  const chosen = new Set<number>()
  while (chosen.size < n) chosen.add(rng.int(1, max))
  return [...chosen].sort((a, b) => a - b)
}
