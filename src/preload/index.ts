import { contextBridge, ipcRenderer } from 'electron'

// 渲染进程能碰到的全部系统能力，就这一张白名单。新增能力必须先加到 shared/api.d.ts。
const api = {
  openFolder: () => ipcRenderer.invoke('workspace:open'),
  loadTree: () => ipcRenderer.invoke('workspace:tree'),
  readFile: (target: string) => ipcRenderer.invoke('workspace:read', target),
  writeFile: (target: string, content: string) =>
    ipcRenderer.invoke('workspace:write', target, content),
  getRoot: () => ipcRenderer.invoke('workspace:root')
}

contextBridge.exposeInMainWorld('api', api)

export type RendererApi = typeof api
