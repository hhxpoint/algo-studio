import TurndownService from 'turndown'

let service: TurndownService | null = null

function getService(): TurndownService {
  if (service) return service
  const td = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    emDelimiter: '*',
    bulletListMarker: '-'
  })

  // LeetCode 的题面里 <pre> 内套了 <strong>，默认会被转成 **加粗** 混进代码块。
  // 这里直接把 pre 的纯文本抠出来，保持它原本的样子。
  td.addRule('pre', {
    filter: 'pre',
    replacement: (content, node) => {
      const text = (node.textContent ?? '').replace(/\u00a0/g, ' ').trimEnd()
      return `\n\n\`\`\`\n${text}\n\`\`\`\n\n`
    }
  })

  // 题面里的 <sup>/<sub> 直接退化成普通文本，别在 Markdown 里留 HTML 标签
  td.addRule('sup', {
    filter: ['sup', 'sub'],
    replacement: (content) => content
  })

  service = td
  return td
}

export function htmlToMarkdown(html: string): string {
  if (!html) return ''
  const md = getService().turndown(html)
  return md
    .replace(/\u00a0/g, ' ')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()
}
