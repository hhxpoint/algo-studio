import type * as MonacoCore from './monaco-core'

/**
 * M5 的「语言能力」第一版：不用外挂语言服务器，先把刷题时真正高频的东西做成片段。
 * 外挂 clangd / pyright 需要用户自己装，且要跨进程桥接，留作可选增强（见 README 路线图）。
 */
interface Snippet {
  label: string
  detail: string
  insertText: string
}

const CPP_SNIPPETS: Snippet[] = [
  {
    label: 'fastio',
    detail: '关同步 + 快读',
    insertText:
      'ios::sync_with_stdio(false);\ncin.tie(nullptr);\ncout.tie(nullptr);\n$0'
  },
  {
    label: 'fori',
    detail: '下标 for 循环',
    insertText: 'for (int ${1:i} = 0; ${1:i} < ${2:n}; ++${1:i}) {\n\t$0\n}'
  },
  {
    label: 'foreach',
    detail: '范围 for',
    insertText: 'for (auto& ${1:x} : ${2:v}) {\n\t$0\n}'
  },
  {
    label: 'umap',
    detail: 'unordered_map 声明',
    insertText: 'unordered_map<int, int> ${1:pos};'
  },
  {
    label: 'pq',
    detail: '小根堆',
    insertText:
      'priority_queue<pair<int, int>, vector<pair<int, int>>, greater<>> ${1:pq};'
  },
  {
    label: 'dsu',
    detail: '并查集（路径压缩）',
    insertText:
      'struct DSU {\n\tvector<int> p;\n\texplicit DSU(int n) : p(n) { iota(p.begin(), p.end(), 0); }\n\tint find(int x) { return p[x] == x ? x : p[x] = find(p[x]); }\n\tbool unite(int a, int b) {\n\t\ta = find(a); b = find(b);\n\t\tif (a == b) return false;\n\t\tp[a] = b;\n\t\treturn true;\n\t}\n};\n$0'
  },
  {
    label: 'lowerbound',
    detail: '二分下标',
    insertText:
      'int ${1:idx} = int(lower_bound(${2:v}.begin(), ${2:v}.end(), ${3:tar}) - ${2:v}.begin());'
  },
  {
    label: 'main',
    detail: '完整 main 骨架',
    insertText:
      '#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n\tios::sync_with_stdio(false);\n\tcin.tie(nullptr);\n\n\t$0\n\n\treturn 0;\n}'
  }
]

const PY_SNIPPETS: Snippet[] = [
  {
    label: 'readall',
    detail: '一次读入全部 token',
    insertText: 'import sys\n\ndata = sys.stdin.read().split()\n$0'
  },
  {
    label: 'readints',
    detail: '读一行整数',
    insertText: '${1:a}, ${2:b} = map(int, input().split())'
  },
  {
    label: 'main',
    detail: '完整 Python 骨架',
    insertText:
      'import sys\n\n\ndef main() -> None:\n    data = sys.stdin.read().split()\n    $0\n\n\nif __name__ == "__main__":\n    main()'
  },
  {
    label: 'graph',
    detail: '邻接表 + BFS',
    insertText:
      'graph = [[] for _ in range(n)]\nfor _ in range(m):\n    u, v = map(int, input().split())\n    graph[u].append(v)\n    graph[v].append(u)\n\ndist = [-1] * n\ndist[0] = 0\nqueue = [0]\nfor u in queue:\n    for v in graph[u]:\n        if dist[v] == -1:\n            dist[v] = dist[u] + 1\n            queue.append(v)\n$0'
  }
]

const TYPE_INFO: Record<'cpp' | 'python', { snippets: Snippet[]; trigger: RegExp }> = {
  cpp: { snippets: CPP_SNIPPETS, trigger: /[a-zA-Z_]{2,}/ },
  // Python 的类型流程一样，但触发字符窄一点，避免和自动缩进打架
  python: { snippets: PY_SNIPPETS, trigger: /[a-zA-Z_]{2,}/ }
}

let registered = false

export function registerSnippetProvider(monaco: typeof MonacoCore): void {
  if (registered) return
  registered = true

  for (const [lang, config] of Object.entries(TYPE_INFO) as Array<
    ['cpp' | 'python', (typeof TYPE_INFO)['cpp']]
  >) {
    monaco.languages.registerCompletionItemProvider(lang, {
      triggerCharacters: ['a'],
      provideCompletionItems(model, position) {
        const word = model.getWordUntilPosition(position)
        const range = {
          startLineNumber: position.lineNumber,
          endLineNumber: position.lineNumber,
          startColumn: word.startColumn,
          endColumn: word.endColumn
        }
        if (!config.trigger.test(word.word)) return { suggestions: [] }
        return {
          suggestions: config.snippets.map((s) => ({
            label: s.label,
            detail: s.detail,
            kind: monaco.languages.CompletionItemKind.Snippet,
            insertText: s.insertText,
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range
          }))
        }
      }
    })
  }
}
