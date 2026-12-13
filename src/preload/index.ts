import { contextBridge, ipcRenderer } from 'electron'

// 渲染进程能碰到的全部系统能力，就这一张白名单。新增能力必须先加到 shared/api.d.ts。
const api = {
  openFolder: () => ipcRenderer.invoke('workspace:open'),
  loadTree: () => ipcRenderer.invoke('workspace:tree'),
  readFile: (target: string) => ipcRenderer.invoke('workspace:read', target),
  writeFile: (target: string, content: string) =>
    ipcRenderer.invoke('workspace:write', target, content),
  getRoot: () => ipcRenderer.invoke('workspace:root'),
  onTreeChanged: (handler: () => void) => {
    const listener = (): void => handler()
    ipcRenderer.on('workspace:tree-changed', listener)
    return () => ipcRenderer.removeListener('workspace:tree-changed', listener)
  },
  loadSession: () => ipcRenderer.invoke('session:load'),
  saveSession: (data: unknown) => ipcRenderer.invoke('session:save', data),
  setWindowChrome: (chrome: unknown) => ipcRenderer.invoke('ui:window-chrome', chrome),
  detectToolchains: () => ipcRenderer.invoke('runner:toolchains'),
  runProgram: (req: unknown) => ipcRenderer.invoke('runner:run', req),
  ojSearch: (oj: string, keyword: string) => ipcRenderer.invoke('oj:search', oj, keyword),
  ojFetch: (oj: string, id: string) => ipcRenderer.invoke('oj:fetch', oj, id),
  ojCreate: (oj: string, id: string) => ipcRenderer.invoke('oj:create', oj, id),
  syncSettings: () => ipcRenderer.invoke('sync:settings'),
  syncStatus: () => ipcRenderer.invoke('sync:status'),
  syncSave: (patch: unknown) => ipcRenderer.invoke('sync:save', patch),
  syncNow: () => ipcRenderer.invoke('sync:now'),
  syncTest: (patch: unknown) => ipcRenderer.invoke('sync:test', patch),
  lspStatus: (force?: boolean) => ipcRenderer.invoke('lsp:status', force),
  lspSync: (req: unknown) => ipcRenderer.invoke('lsp:sync', req),
  lspComplete: (req: unknown) => ipcRenderer.invoke('lsp:complete', req),
  lspHover: (req: unknown) => ipcRenderer.invoke('lsp:hover', req),
  lspDefinition: (req: unknown) => ipcRenderer.invoke('lsp:definition', req),
  lspSettings: () => ipcRenderer.invoke('lsp:settings'),
  lspSave: (patch: unknown) => ipcRenderer.invoke('lsp:save', patch),
  lspRestart: (language?: string) => ipcRenderer.invoke('lsp:restart', language),
  lspPick: () => ipcRenderer.invoke('lsp:pick'),
  updateStatus: () => ipcRenderer.invoke('update:status'),
  updateCheck: () => ipcRenderer.invoke('update:check'),
  updateDownload: () => ipcRenderer.invoke('update:download'),
  updateInstall: () => ipcRenderer.invoke('update:install'),
  onUpdateStatus: (handler: (status: unknown) => void) => {
    const listener = (_event: unknown, status: unknown): void => handler(status)
    ipcRenderer.on('update:status', listener)
    return () => ipcRenderer.removeListener('update:status', listener)
  },
  onLspStatus: (handler: (statuses: unknown) => void) => {
    const listener = (_event: unknown, statuses: unknown): void => handler(statuses)
    ipcRenderer.on('lsp:status', listener)
    return () => ipcRenderer.removeListener('lsp:status', listener)
  },
  onLspDiagnostics: (handler: (payload: unknown) => void) => {
    const listener = (_event: unknown, payload: unknown): void => handler(payload)
    ipcRenderer.on('lsp:diagnostics', listener)
    return () => ipcRenderer.removeListener('lsp:diagnostics', listener)
  },
  smokeMode: process.env['ALGO_SMOKE'] === '1',
  // 关窗口之前，主进程会来问「有几个没保存的」，或者让渲染进程把没保存的都写盘
  onCloseRequest: (handler: (action: 'check' | 'save') => Promise<{ dirty: number; error?: string | null }>) => {
    const listener = (_event: unknown, request: unknown): void => {
      const { id, action } = (request ?? {}) as { id?: unknown; action?: unknown }
      if (typeof id !== 'number' || (action !== 'check' && action !== 'save')) return
      // 保存过程抛了错也要回话：主进程等不到回复会按「没有响应」处理
      void handler(action).then(
        (result) => ipcRenderer.send('ui:close-reply', id, result),
        (err: unknown) => ipcRenderer.send('ui:close-reply', id, { dirty: 1, error: String(err) })
      )
    }
    ipcRenderer.on('ui:close-request', listener)
    return () => ipcRenderer.removeListener('ui:close-request', listener)
  },
  onSyncStatus: (handler: (status: unknown) => void) => {
    const listener = (_event: unknown, status: unknown): void => handler(status)
    ipcRenderer.on('sync:status', listener)
    return () => ipcRenderer.removeListener('sync:status', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)

export type RendererApi = typeof api
