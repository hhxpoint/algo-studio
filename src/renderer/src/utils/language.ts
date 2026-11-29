const LANGUAGE_BY_EXT: Record<string, string> = {
  '.cpp': 'cpp',
  '.cc': 'cpp',
  '.cxx': 'cpp',
  '.c': 'c',
  '.h': 'cpp',
  '.hpp': 'cpp',
  '.py': 'python',
  '.js': 'javascript',
  '.mjs': 'javascript',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.json': 'json',
  '.md': 'markdown',
  '.html': 'html',
  '.css': 'css',
  '.java': 'java',
  '.rs': 'rust',
  '.go': 'go',
  '.sh': 'shell',
  '.txt': 'plaintext',
  '.yml': 'yaml',
  '.yaml': 'yaml'
}

export function detectLanguage(filePath: string): string {
  const dot = filePath.lastIndexOf('.')
  if (dot < 0) return 'plaintext'
  return LANGUAGE_BY_EXT[filePath.slice(dot).toLowerCase()] ?? 'plaintext'
}

export const LANGUAGE_LABEL: Record<string, string> = {
  cpp: 'C++',
  c: 'C',
  python: 'Python',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  json: 'JSON',
  markdown: 'Markdown',
  html: 'HTML',
  css: 'CSS',
  java: 'Java',
  rust: 'Rust',
  go: 'Go',
  shell: 'Shell',
  plaintext: '纯文本'
}

/** 编辑器语言 -> 运行器语言。没有对应编译器的返回 null，UI 会禁用运行按钮 */
export function toRunnerLang(monacoLang: string): 'cpp' | 'python' | 'java' | 'rust' | null {
  if (monacoLang === 'cpp' || monacoLang === 'c') return 'cpp'
  if (monacoLang === 'python') return 'python'
  if (monacoLang === 'java') return 'java'
  if (monacoLang === 'rust') return 'rust'
  return null
}