/**
 * GDB/MI 输出的最小解析器。
 *
 * MI 的 payload 是「c-string / tuple / list」的嵌套结构，例如：
 *   *stopped,reason="breakpoint-hit",frame={addr="0x...",func="add",args=[{name="a",value="3"}],line="5"}
 * 这里不追求完整规范，只把用得到的 result / async 记录解析成普通对象。
 */

export type MiValue = string | MiValue[] | { [key: string]: MiValue }

function unescape(raw: string): string {
  let out = ''
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (ch !== '\\') {
      out += ch
      continue
    }
    i++
    const next = raw[i]
    if (next === undefined) break
    switch (next) {
      case 'n':
        out += '\n'
        break
      case 't':
        out += '\t'
        break
      case 'r':
        out += '\r'
        break
      case 'b':
        out += '\b'
        break
      case 'f':
        out += '\f'
        break
      case 'v':
        out += '\v'
        break
      case 'a':
        out += '\x07'
        break
      case 'e':
        out += '\x1b'
        break
      case '\\':
        out += '\\'
        break
      case '"':
        out += '"'
        break
      case "'":
        out += "'"
        break
      case 'x': {
        const hex = raw.slice(i + 1, i + 3)
        if (/^[0-9a-fA-F]{1,2}$/.test(hex)) {
          out += String.fromCharCode(parseInt(hex, 16))
          i += hex.length
        } else {
          out += 'x'
        }
        break
      }
      default:
        if (next >= '0' && next <= '7') {
          const oct = raw.slice(i, i + 3).match(/^[0-7]{1,3}/)?.[0] ?? next
          out += String.fromCharCode(parseInt(oct, 8))
          i += oct.length - 1
        } else {
          out += next
        }
    }
  }
  return out
}

function skipSpace(text: string, pos: number): number {
  while (pos < text.length && (text[pos] === ' ' || text[pos] === '\n' || text[pos] === '\r')) pos++
  return pos
}

function parseString(text: string, pos: number): [string, number] {
  // pos 指向开头的引号
  let i = pos + 1
  let raw = ''
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\\') {
      raw += ch + (text[i + 1] ?? '')
      i += 2
      continue
    }
    if (ch === '"') {
      i++
      break
    }
    raw += ch
    i++
  }
  return [unescape(raw), i]
}

function parseValue(text: string, pos: number): [MiValue, number] {
  pos = skipSpace(text, pos)
  const ch = text[pos]
  if (ch === '"') return parseString(text, pos)
  if (ch === '{') return parseTuple(text, pos)
  if (ch === '[') return parseList(text, pos)
  let end = pos
  while (end < text.length && !',}]'.includes(text[end])) end++
  return [text.slice(pos, end).trim(), end]
}

function parseTuple(text: string, pos: number): [Record<string, MiValue>, number] {
  const result: Record<string, MiValue> = {}
  let i = pos + 1 // 跳过 '{'
  while (i < text.length) {
    i = skipSpace(text, i)
    if (text[i] === '}') return [result, i + 1]
    if (text[i] === ',') {
      i++
      continue
    }
    // 读取 key = value
    let keyEnd = i
    while (keyEnd < text.length && text[keyEnd] !== '=' && text[keyEnd] !== '}' && text[keyEnd] !== ',') {
      keyEnd++
    }
    if (text[keyEnd] !== '=') {
      // 不认识的结构，跳到下一个逗号或结束
      i = keyEnd
      continue
    }
    const key = text.slice(i, keyEnd).trim()
    const [value, next] = parseValue(text, keyEnd + 1)
    if (key) result[key] = value
    i = skipSpace(text, next)
    if (text[i] === ',') i++
  }
  return [result, i]
}

function parseList(text: string, pos: number): [MiValue[], number] {
  const result: MiValue[] = []
  let i = pos + 1 // 跳过 '['
  while (i < text.length) {
    i = skipSpace(text, i)
    if (text[i] === ']') return [result, i + 1]
    if (text[i] === ',') {
      i++
      continue
    }
    const [value, next] = parseValue(text, i)
    result.push(value)
    i = skipSpace(text, next)
    if (text[i] === ',') i++
  }
  return [result, i]
}

/** 解析逗号分隔的字段串（不含外层大括号），返回对象 */
export function parseMiFields(rest: string): Record<string, MiValue> {
  if (!rest.trim()) return {}
  const [tuple] = parseTuple(`{${rest}}`, 0)
  return tuple
}

export interface MiResultRecord {
  kind: 'result'
  class: string
  fields: Record<string, MiValue>
}

export interface MiAsyncRecord {
  kind: 'async'
  class: string
  fields: Record<string, MiValue>
}

export interface MiStreamRecord {
  kind: 'stream' | 'log' | 'target'
  text: string
}

export type MiLine =
  | MiResultRecord
  | MiAsyncRecord
  | MiStreamRecord
  | { kind: 'raw'; text: string }

/** 解析 MI 输出的一行。非 MI 记录（用户程序的 stdout）原样归为 raw */
export function parseMiLine(line: string): MiLine {
  const trimmed = line.replace(/\r$/, '')
  if (!trimmed || trimmed.startsWith('(gdb)')) return { kind: 'raw', text: '' }
  const lead = trimmed[0]
  if (lead === '^' || lead === '*' || lead === '+' || lead === '=') {
    let i = 1
    while (i < trimmed.length && /[a-z-]/i.test(trimmed[i])) i++
    // result 记录可能带数字 token 前缀（这里没用 token，但兼容一下）
    const className = trimmed.slice(1, i)
    const rest = trimmed[i] === ',' ? trimmed.slice(i + 1) : ''
    let fields: Record<string, MiValue>
    try {
      fields = parseMiFields(rest)
    } catch {
      fields = {}
    }
    if (lead === '^') return { kind: 'result', class: className, fields }
    return { kind: 'async', class: `${lead}${className}`, fields }
  }
  if ((lead === '~' || lead === '&' || lead === '@') && trimmed[1] === '"') {
    const [text] = parseString(trimmed, 1)
    return {
      kind: lead === '~' ? 'stream' : lead === '&' ? 'log' : 'target',
      text
    }
  }
  return { kind: 'raw', text: trimmed }
}

export function asString(value: MiValue | undefined): string | undefined {
  return typeof value === 'string' ? value : undefined
}

export function asRecord(value: MiValue | undefined): Record<string, MiValue> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}

export function asArray(value: MiValue | undefined): MiValue[] | undefined {
  return Array.isArray(value) ? value : undefined
}
