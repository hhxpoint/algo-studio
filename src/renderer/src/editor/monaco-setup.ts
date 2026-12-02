import * as monaco from './monaco-core'
import { registerSnippetProvider } from './snippets'
import { setupLanguageService } from './language-service'
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker'

// Monaco 的 worker 全部本地打包，禁止走 CDN。
// 只留通用 worker：当前语言白名单里没有 JSON/TS/CSS/HTML，用不到它们的语言服务。
declare global {
  interface Window {
    MonacoEnvironment?: { getWorker: (workerId: string, label: string) => Worker }
  }
}

window.MonacoEnvironment = {
  getWorker() {
    return new editorWorker()
  }
}

monaco.editor.defineTheme('algo-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '6b7280', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'c792ea' },
    { token: 'string', foreground: 'c3e88d' },
    { token: 'number', foreground: 'f78c6c' },
    { token: 'type', foreground: '82aaff' },
    { token: 'function', foreground: '82aaff' }
  ],
  colors: {
    'editor.background': '#16181d',
    'editor.foreground': '#d5d9e0',
    'editorLineNumber.foreground': '#4a505c',
    'editorLineNumber.activeForeground': '#9aa2b1',
    'editor.lineHighlightBackground': '#1d2027',
    'editor.selectionBackground': '#2f3a52',
    'editorIndentGuide.background1': '#23262e',
    'editorIndentGuide.activeBackground1': '#3a3f4b',
    'editorCursor.foreground': '#7aa2f7',
    'editorWidget.background': '#1b1e25',
    'editorWidget.border': '#2b303a',
    'editorGutter.background': '#16181d',
    // 不显式给 minimap 底色时，它会画出一块惨白的方块
    'minimap.background': '#16181d',
    'minimapSlider.background': '#2c313b66',
    'minimapSlider.hoverBackground': '#3a415066',
    // vs-dark 默认匹配括号是墨绿底，在这个主题里显得脏
    'editorBracketMatch.background': '#7aa2f71f',
    'editorBracketMatch.border': '#7aa2f766',
    'scrollbarSlider.background': '#2c313b80',
    'scrollbarSlider.hoverBackground': '#3a415080'
  }
})

registerSnippetProvider(monaco)
setupLanguageService()

export default monaco
