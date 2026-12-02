// 假 LSP 服务器：只实现测试需要的四个能力，用来验证传输、文档同步、补全/悬停/跳转/诊断。
// 协议必须是真的 Content-Length 帧，不能用 console 或换行分隔来模拟。
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'

let buffer = Buffer.alloc(0)
let nextId = 1
let completionCalls = 0
const pending = new Map()
const docs = new Map()

function send(message) {
  const json = JSON.stringify({ jsonrpc: '2.0', ...message })
  const body = Buffer.from(json, 'utf8')
  process.stdout.write(Buffer.concat([Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, 'ascii'), body]))
}

function sendDiagnostics(uri) {
  const text = docs.get(uri) ?? ''
  const firstLine = text.split('\n')[0] ?? ''
  send({
    method: 'textDocument/publishDiagnostics',
    params: {
      uri,
      diagnostics: [
        {
          range: {
            start: { line: 0, character: 0 },
            end: { line: 0, character: Math.min(3, firstLine.length) }
          },
          severity: 2,
          message: 'fake-lsp: this is a warning',
          source: 'fake-lsp'
        }
      ]
    }
  })
}

function handle(message) {
  if (!message.method) return

  if (message.id !== undefined && message.method === 'initialize') {
    send({
      id: message.id,
      result: {
        capabilities: {
          textDocumentSync: 1,
          completionProvider: { triggerCharacters: ['.', '>'] },
          hoverProvider: true,
          definitionProvider: true
        }
      }
    })
    return
  }

  if (message.id !== undefined && message.method === 'shutdown') {
    send({ id: message.id, result: null })
    return
  }

  switch (message.method) {
    case 'initialized':
    case '$/cancelRequest':
      return
    case 'textDocument/didOpen': {
      const doc = message.params?.textDocument
      if (!doc?.uri) return
      docs.set(doc.uri, doc.text ?? '')
      setTimeout(() => sendDiagnostics(doc.uri), 20)
      return
    }
    case 'textDocument/didChange': {
      const doc = message.params?.textDocument
      const changes = message.params?.contentChanges
      if (!doc?.uri || !Array.isArray(changes)) return
      const last = changes[changes.length - 1]
      if (typeof last?.text === 'string') docs.set(doc.uri, last.text)
      setTimeout(() => sendDiagnostics(doc.uri), 20)
      return
    }
    case 'textDocument/completion': {
      const uri = message.params?.textDocument?.uri
      const line = message.params?.position?.line ?? 0
      const character = message.params?.position?.character ?? 0
      if (!uri) return
      completionCalls += 1
      // 第一次故意返回空，验证 manager 的“索引未就绪”重试
      if (completionCalls === 1) {
        send({ id: message.id, result: { isIncomplete: false, items: [] } })
        return
      }
      send({
        id: message.id,
        result: {
          isIncomplete: false,
          items: [
            {
              label: 'push_back',
              kind: 2,
              detail: 'void vector::push_back()',
              documentation: { kind: 'markdown', value: '向末尾追加元素' },
              insertTextFormat: 2,
              textEdit: {
                newText: 'push_back(${1:value})',
                range: {
                  start: { line, character: Math.max(0, character - 2) },
                  end: { line, character }
                }
              },
              sortText: '0001'
            },
            {
              label: 'pop_back',
              kind: 2,
              detail: 'void vector::pop_back()',
              insertText: 'pop_back()'
            }
          ]
        }
      })
      return
    }
    case 'textDocument/hover': {
      const uri = message.params?.textDocument?.uri
      if (!uri) return
      send({
        id: message.id,
        result: {
          contents: { kind: 'markdown', value: '### fake hover\n\n`vector<int>`' },
          range: {
            start: { line: 3, character: 4 },
            end: { line: 3, character: 15 }
          }
        }
      })
      return
    }
    case 'textDocument/definition': {
      const target = pathToFileURL(join(process.cwd(), 'other.cpp')).href
      send({
        id: message.id,
        result: [
          {
            uri: target,
            range: {
              start: { line: 0, character: 2 },
              end: { line: 0, character: 6 }
            }
          }
        ]
      })
      return
    }
    default:
      if (message.id !== undefined) send({ id: message.id, result: null })
      return
  }
}

process.stdin.on('data', (chunk) => {
  buffer = Buffer.concat([buffer, chunk])
  for (;;) {
    const headerEnd = buffer.indexOf('\r\n\r\n')
    if (headerEnd < 0) return
    const header = buffer.subarray(0, headerEnd).toString('ascii')
    const match = /Content-Length:\s*(\d+)/i.exec(header)
    if (!match) {
      buffer = buffer.subarray(headerEnd + 4)
      continue
    }
    const length = Number(match[1])
    const start = headerEnd + 4
    if (buffer.length < start + length) return
    const body = buffer.subarray(start, start + length).toString('utf8')
    buffer = buffer.subarray(start + length)
    let message
    try {
      message = JSON.parse(body)
    } catch {
      continue
    }
    handle(message)
    if (message.method === 'exit') process.exit(0)
  }
})

process.stdin.on('end', () => process.exit(0))

// 让 pending / nextId 被使用，避免 lint 党挑刺（这里不是产品代码）
void pending
void nextId
