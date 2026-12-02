import * as monaco from './monaco-core'
import type { LspCompletionItem, LspDiagnostic, LspDiagnosticsPayload } from '../../../shared/lsp'

/**
 * 把主进程的 LSP 结果接到 Monaco 的补全 / 悬停 / 跳转 / 诊断上。
 * 这里不引第三方 languageclient：Monaco 0.58 的 API 足够，自己映射字段反而少一层版本风险。
 */
const LSP_LANGUAGES = ['cpp', 'c', 'python']
const COMPLETION_TRIGGERS = ['.', '>', ':', '<', '"', '/', '*', '(', ',']
let registered = false

function isLspLanguage(languageId: string): boolean {
  return LSP_LANGUAGES.includes(languageId)
}

function modelFile(model: monaco.editor.ITextModel): string | null {
  const fsPath = model.uri.fsPath
  return fsPath || null
}

function completionKind(kind: number): monaco.languages.CompletionItemKind {
  // LSP CompletionItemKind 是 1..25，Monaco 的枚举值不完全一样，按语义对齐
  switch (kind) {
    case 2:
      return monaco.languages.CompletionItemKind.Method
    case 3:
      return monaco.languages.CompletionItemKind.Function
    case 4:
      return monaco.languages.CompletionItemKind.Constructor
    case 5:
      return monaco.languages.CompletionItemKind.Field
    case 6:
      return monaco.languages.CompletionItemKind.Variable
    case 7:
      return monaco.languages.CompletionItemKind.Class
    case 8:
      return monaco.languages.CompletionItemKind.Interface
    case 9:
      return monaco.languages.CompletionItemKind.Module
    case 10:
      return monaco.languages.CompletionItemKind.Property
    case 11:
      return monaco.languages.CompletionItemKind.Unit
    case 12:
      return monaco.languages.CompletionItemKind.Value
    case 13:
      return monaco.languages.CompletionItemKind.Enum
    case 14:
      return monaco.languages.CompletionItemKind.Keyword
    case 15:
      return monaco.languages.CompletionItemKind.Snippet
    case 16:
      return monaco.languages.CompletionItemKind.Color
    case 17:
      return monaco.languages.CompletionItemKind.File
    case 18:
      return monaco.languages.CompletionItemKind.Reference
    case 19:
      return monaco.languages.CompletionItemKind.Folder
    case 20:
      return monaco.languages.CompletionItemKind.EnumMember
    case 21:
      return monaco.languages.CompletionItemKind.Constant
    case 22:
      return monaco.languages.CompletionItemKind.Struct
    case 23:
      return monaco.languages.CompletionItemKind.Event
    case 24:
      return monaco.languages.CompletionItemKind.Operator
    case 25:
      return monaco.languages.CompletionItemKind.TypeParameter
    default:
      return monaco.languages.CompletionItemKind.Text
  }
}

function toMonacoRange(range: {
  startLine: number
  startColumn: number
  endLine: number
  endColumn: number
}): monaco.Range {
  return new monaco.Range(range.startLine, range.startColumn, range.endLine, range.endColumn)
}

function toSuggestion(
  item: LspCompletionItem,
  fallbackRange: monaco.Range
): monaco.languages.CompletionItem {
  return {
    label: item.label,
    kind: completionKind(item.kind),
    detail: item.detail,
    documentation: item.documentation ? { value: item.documentation } : undefined,
    insertText: item.insertText,
    insertTextRules:
      item.insertTextFormat === 2
        ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet
        : undefined,
    filterText: item.filterText,
    sortText: item.sortText,
    range: item.range ? toMonacoRange(item.range) : fallbackRange
  }
}

async function provideCompletion(
  model: monaco.editor.ITextModel,
  position: monaco.Position
): Promise<monaco.languages.CompletionList> {
  const file = modelFile(model)
  if (!file) return { suggestions: [] }
  const word = model.getWordUntilPosition(position)
  const fallbackRange = new monaco.Range(
    position.lineNumber,
    word.startColumn,
    position.lineNumber,
    word.endColumn
  )
  try {
    const items = await window.api.lspComplete({
      file,
      content: model.getValue(),
      line: position.lineNumber,
      column: position.column
    })
    return { suggestions: items.map((item) => toSuggestion(item, fallbackRange)) }
  } catch {
    return { suggestions: [] }
  }
}

async function provideHover(
  model: monaco.editor.ITextModel,
  position: monaco.Position
): Promise<monaco.languages.Hover | null> {
  const file = modelFile(model)
  if (!file) return null
  try {
    const result = await window.api.lspHover({
      file,
      content: model.getValue(),
      line: position.lineNumber,
      column: position.column
    })
    if (!result) return null
    return {
      contents: [{ value: result.contents }],
      range: result.range ? toMonacoRange(result.range) : undefined
    }
  } catch {
    return null
  }
}

async function provideDefinition(
  model: monaco.editor.ITextModel,
  position: monaco.Position
): Promise<monaco.languages.Location[] | null> {
  const file = modelFile(model)
  if (!file) return null
  try {
    const locations = await window.api.lspDefinition({
      file,
      content: model.getValue(),
      line: position.lineNumber,
      column: position.column
    })
    if (locations.length === 0) return null
    return locations.map((location) => ({
      uri: monaco.Uri.file(location.file),
      range: new monaco.Range(location.line, location.column, location.line, location.column)
    }))
  } catch {
    return null
  }
}

function applyDiagnostics(payload: LspDiagnosticsPayload): void {
  const target = payload.file.toLowerCase()
  const model = monaco.editor
    .getModels()
    .find((candidate) => candidate.uri.fsPath.toLowerCase() === target)
  if (!model) return

  const markers: monaco.editor.IMarkerData[] = payload.diagnostics.map((item: LspDiagnostic) => ({
    severity:
      item.severity === 1
        ? monaco.MarkerSeverity.Error
        : item.severity === 2
          ? monaco.MarkerSeverity.Warning
          : item.severity === 3
            ? monaco.MarkerSeverity.Info
            : monaco.MarkerSeverity.Hint,
    message: item.source ? `[${item.source}] ${item.message}` : item.message,
    startLineNumber: item.line,
    startColumn: item.column,
    endLineNumber: item.endLine,
    endColumn: item.endColumn
  }))
  monaco.editor.setModelMarkers(model, 'lsp', markers)
}

/** 只注册一次；在 monaco-setup 里调用 */
export function setupLanguageService(): void {
  if (registered) return
  registered = true

  monaco.languages.registerCompletionItemProvider(LSP_LANGUAGES, {
    triggerCharacters: COMPLETION_TRIGGERS,
    provideCompletionItems: (model, position) => {
      if (!isLspLanguage(model.getLanguageId())) return { suggestions: [] }
      return provideCompletion(model, position)
    }
  })

  monaco.languages.registerHoverProvider(LSP_LANGUAGES, {
    provideHover: (model, position) => {
      if (!isLspLanguage(model.getLanguageId())) return null
      return provideHover(model, position)
    }
  })

  monaco.languages.registerDefinitionProvider(LSP_LANGUAGES, {
    provideDefinition: (model, position) => {
      if (!isLspLanguage(model.getLanguageId())) return null
      return provideDefinition(model, position)
    }
  })

  window.api.onLspDiagnostics(applyDiagnostics)
}
