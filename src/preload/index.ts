import { contextBridge, ipcRenderer } from 'electron'

// 渲染进程能碰到的全部系统能力，就这一张白名单。新增能力必须先加到 shared/api.d.ts。
const api = {
  openFolder: () => ipcRenderer.invoke('workspace:open'),
  loadTree: () => ipcRenderer.invoke('workspace:tree'),
  readFile: (target: string) => ipcRenderer.invoke('workspace:read', target),
  writeFile: (target: string, content: string) =>
    ipcRenderer.invoke('workspace:write', target, content),
  getRoot: () => ipcRenderer.invoke('workspace:root'),
  loadSession: () => ipcRenderer.invoke('session:load'),
  saveSession: (data: unknown) => ipcRenderer.invoke('session:save', data),
  detectToolchains: () => ipcRenderer.invoke('runner:toolchains'),
  runProgram: (req: unknown) => ipcRenderer.invoke('runner:run', req),
  ojSearch: (oj: string, keyword: string) => ipcRenderer.invoke('oj:search', oj, keyword),
  ojFetch: (oj: string, id: string) => ipcRenderer.invoke('oj:fetch', oj, id),
  ojCreate: (oj: string, id: string) => ipcRenderer.invoke('oj:create', oj, id)
}

contextBridge.exposeInMainWorld('api', api)

export type RendererApi = typeof api
