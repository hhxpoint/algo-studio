import * as monaco from 'monaco-editor'
import editorWorker from 'monaco-editor/editor/editor.worker.js?worker'
import jsonWorker from 'monaco-editor/language/json/json.worker.js?worker'
import cssWorker from 'monaco-editor/language/css/css.worker.js?worker'
import htmlWorker from 'monaco-editor/language/html/html.worker.js?worker'
import tsWorker from 'monaco-editor/language/typescript/ts.worker.js?worker'

// Monaco 的 worker 全部本地打包，禁止走 CDN
self.MonacoEnvironment = {
  getWorker(_workerId: string, label: string) {
    if (label === 'json') return new jsonWorker()
    if (label === 'css' || label === 'scss' || label === 'less') return new cssWorker()
    if (label === 'html' || label === 'handlebars' || label === 'razor') return new htmlWorker()
    if (label === 'typescript' || label === 'javascript') return new tsWorker()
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
    'scrollbarSlider.background': '#2c313b80',
    'scrollbarSlider.hoverBackground': '#3a415080'
  }
})

export default monaco
