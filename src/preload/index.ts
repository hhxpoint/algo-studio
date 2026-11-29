import { contextBridge, ipcRenderer } from 'electron'

const api = {
  openFolder: () => ipcRenderer.invoke('workspace:open'),
  readFile: (target: string) => ipcRenderer.invoke('workspace:read', target),
  writeFile: (target: string, content: string) =>
    ipcRenderer.invoke('workspace:write', target, content),
  getRoot: () => ipcRenderer.invoke('workspace:root')
}

contextBridge.exposeInMainWorld('api', api)

export type RendererApi = typeof api
