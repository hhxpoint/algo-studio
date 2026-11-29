// Monaco 核心装载器。
//
// 为什么不用 `import * as monaco from 'monaco-editor'`：
// 官方 index.js 会把 200 多种语言定义全部拉进构建，模块数量翻十倍，
// 构建从 40s 涨到 2.5min，CI 上还会撞 Node 默认 2GB 堆上限。
// 这里只保留「编辑器本体 + 全部 contrib（查找/多光标/折叠/建议/悬停…）」和一张语言白名单。
//
// 升级 monaco 版本时必须回到 node_modules/monaco-editor/esm/vs/index.js，
// 把其中 `import './editor/...'` 的清单同步到下面（少一行就是少一个功能，且不会报错）。
import * as api from '@monaco/editor/editor.api.js'
import '@monaco/editor/contrib/anchorSelect/browser/anchorSelect.js';
import '@monaco/editor/contrib/bracketMatching/browser/bracketMatching.js';
import '@monaco/editor/contrib/caretOperations/browser/transpose.js';
import '@monaco/editor/contrib/clipboard/browser/clipboard.js';
import '@monaco/editor/contrib/codeAction/browser/codeActionContributions.js';
import '@monaco/editor/browser/widget/codeEditor/codeEditorWidget.js';
import '@monaco/editor/contrib/codelens/browser/codelensController.js';
import '@monaco/editor/contrib/colorPicker/browser/colorPickerContribution.js';
import '@monaco/editor/contrib/comment/browser/comment.js';
import '@monaco/editor/contrib/contextmenu/browser/contextmenu.js';
import '@monaco/editor/contrib/cursorUndo/browser/cursorUndo.js';
import '@monaco/editor/browser/widget/diffEditor/diffEditor.contribution.js';
import '@monaco/editor/contrib/diffEditorBreadcrumbs/browser/contribution.js';
import '@monaco/editor/contrib/dnd/browser/dnd.js';
import '@monaco/editor/contrib/documentSymbols/browser/documentSymbols.js';
import '@monaco/editor/contrib/dropOrPasteInto/browser/dropIntoEditorContribution.js';
import '@monaco/editor/contrib/floatingMenu/browser/floatingMenu.contribution.js';
import '@monaco/editor/contrib/folding/browser/folding.js';
import '@monaco/editor/contrib/fontZoom/browser/fontZoom.js';
import '@monaco/editor/contrib/format/browser/formatActions.js';
import '@monaco/editor/contrib/gotoError/browser/gotoError.js';
import '@monaco/editor/standalone/browser/quickAccess/standaloneGotoLineQuickAccess.js';
import '@monaco/editor/contrib/gotoSymbol/browser/link/goToDefinitionAtPosition.js';
import '@monaco/editor/contrib/gpu/browser/gpuActions.js';
import '@monaco/editor/contrib/hover/browser/hoverContribution.js';
import '@monaco/editor/contrib/indentation/browser/indentation.js';
import '@monaco/editor/contrib/inlayHints/browser/inlayHintsContribution.js';
import '@monaco/editor/contrib/inlineCompletions/browser/inlineCompletions.contribution.js';
import '@monaco/editor/contrib/inlineProgress/browser/inlineProgress.js';
import '@monaco/editor/contrib/inPlaceReplace/browser/inPlaceReplace.js';
import '@monaco/editor/contrib/insertFinalNewLine/browser/insertFinalNewLine.js';
import '@monaco/editor/standalone/browser/inspectTokens/inspectTokens.js';
import '@monaco/editor/standalone/browser/iPadShowKeyboard/iPadShowKeyboard.js';
import '@monaco/editor/contrib/lineSelection/browser/lineSelection.js';
import '@monaco/editor/contrib/linesOperations/browser/linesOperations.js';
import '@monaco/editor/contrib/linkedEditing/browser/linkedEditing.js';
import '@monaco/editor/contrib/links/browser/links.js';
import '@monaco/editor/contrib/longLinesHelper/browser/longLinesHelper.js';
import '@monaco/editor/contrib/middleScroll/browser/middleScroll.contribution.js';
import '@monaco/editor/contrib/multicursor/browser/multicursor.js';
import '@monaco/editor/contrib/parameterHints/browser/parameterHints.js';
import '@monaco/editor/contrib/placeholderText/browser/placeholderText.contribution.js';
import '@monaco/editor/standalone/browser/quickAccess/standaloneCommandsQuickAccess.js';
import '@monaco/editor/standalone/browser/quickAccess/standaloneHelpQuickAccess.js';
import '@monaco/editor/standalone/browser/quickAccess/standaloneGotoSymbolQuickAccess.js';
import '@monaco/editor/contrib/readOnlyMessage/browser/contribution.js';
import '@monaco/editor/standalone/browser/referenceSearch/standaloneReferenceSearch.js';
import '@monaco/editor/contrib/rename/browser/rename.js';
import '@monaco/editor/contrib/sectionHeaders/browser/sectionHeaders.js';
import '@monaco/editor/contrib/semanticTokens/browser/viewportSemanticTokens.js';
import '@monaco/editor/contrib/smartSelect/browser/smartSelect.js';
import '@monaco/editor/contrib/snippet/browser/snippetController2.js';
import '@monaco/editor/contrib/stickyScroll/browser/stickyScrollContribution.js';
import '@monaco/editor/contrib/suggest/browser/suggestInlineCompletions.js';
import '@monaco/editor/standalone/browser/toggleHighContrast/toggleHighContrast.js';
import '@monaco/editor/contrib/toggleTabFocusMode/browser/toggleTabFocusMode.js';
import '@monaco/editor/contrib/tokenization/browser/tokenization.js';
import '@monaco/editor/contrib/unicodeHighlighter/browser/unicodeHighlighter.js';
import '@monaco/editor/contrib/unusualLineTerminators/browser/unusualLineTerminators.js';
import '@monaco/editor/contrib/wordHighlighter/browser/wordHighlighter.js';
import '@monaco/editor/contrib/wordOperations/browser/wordOperations.js';
import '@monaco/editor/contrib/wordPartOperations/browser/wordPartOperations.js';
import '@monaco/editor/browser/coreCommands.js';
import '@monaco/editor/contrib/caretOperations/browser/caretOperations.js';
import '@monaco/editor/contrib/dropOrPasteInto/browser/copyPasteContribution.js';
import '@monaco/editor/contrib/find/browser/findController.js';
import '@monaco/editor/contrib/gotoSymbol/browser/goToCommands.js';
import '@monaco/editor/contrib/gotoError/browser/markerSelectionStatus.js';
import '@monaco/editor/contrib/semanticTokens/browser/documentSemanticTokens.js';
import '@monaco/editor/contrib/structuralDiff/common/structuralDiff.contribution.js';
import '@monaco/editor/contrib/suggest/browser/suggestController.js';
import '@monaco/editor/common/standaloneStrings.js';
import '@monaco/base/browser/ui/codicons/codicon/codicon-modifiers.css'

// 语言白名单：够用就好，其他语言按需再加
import '@monaco/languages/definitions/cpp/register.js'
import '@monaco/languages/definitions/python/register.js'
import '@monaco/languages/definitions/java/register.js'
import '@monaco/languages/definitions/rust/register.js'
import '@monaco/languages/definitions/markdown/register.js'
import '@monaco/languages/definitions/go/register.js'

export * from '@monaco/editor/editor.api.js'
export const monaco = api
