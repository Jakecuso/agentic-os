const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('agentic', {
  send: (prompt) => ipcRenderer.invoke('claude:send', prompt),
  cancel: () => ipcRenderer.invoke('claude:cancel'),
  configure: (opts) => ipcRenderer.invoke('claude:configure', opts),
  getState: () => ipcRenderer.invoke('claude:state'),
  fetchNews: () => ipcRenderer.invoke('news:fetch'),
  listFolders: (dirPath) => ipcRenderer.invoke('folders:list', dirPath),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onClaudeEvent: (cb) => ipcRenderer.on('claude:event', (_e, ev) => cb(ev)),
  onFoldersChanged: (cb) => ipcRenderer.on('folders:changed', (_e, p) => cb(p)),
});
