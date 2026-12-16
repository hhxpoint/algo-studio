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
    { token: 'comment', foreground: '948476', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'e0a3b5' },
    { token: 'string', foreground: 'b4cd98' },
    { token: 'number', foreground: 'eba174' },
    { token: 'type', foreground: 'cfb6d9' },
    { token: 'function', foreground: 'ecc08a' }
  ],
  colors: {
    'editor.background': '#1c1714',
    'editor.foreground': '#e9dfd2',
    'editorLineNumber.foreground': '#75685c',
    'editorLineNumber.activeForeground': '#b5a695',
    'editor.lineHighlightBackground': '#241e19',
    'editor.selectionBackground': '#5a4530',
    'editorIndentGuide.background1': '#33291f',
    'editorIndentGuide.activeBackground1': '#6b5847',
    'editorCursor.foreground': '#e7b27c',
    'editorWidget.background': '#241e19',
    'editorWidget.border': '#3a2f25',
    'editorGutter.background': '#1c1714',
    // 不显式给 minimap 底色时，它会画出一块惨白的方块
    'minimap.background': '#1c1714',
    'minimapSlider.background': '#4d3f3366',
    'minimapSlider.hoverBackground': '#5a4a3d66',
    // vs-dark 默认匹配括号是墨绿底，在这个主题里显得脏
    'editorBracketMatch.background': '#e7b27c1f',
    'editorBracketMatch.border': '#e7b27c66',
    'scrollbarSlider.background': '#3a302880',
    'scrollbarSlider.hoverBackground': '#4d3f3380'
  }
})

registerSnippetProvider(monaco)
setupLanguageService()

export default monaco
