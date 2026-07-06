const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('agentic', {
  // main-page session
  send: (prompt) => ipcRenderer.invoke('claude:send', prompt),
  cancel: () => ipcRenderer.invoke('claude:cancel'),
  configure: (opts) => ipcRenderer.invoke('claude:configure', opts),
  getState: () => ipcRenderer.invoke('claude:state'),
  fetchNews: () => ipcRenderer.invoke('news:fetch'),
  listFolders: (dirPath) => ipcRenderer.invoke('folders:list', dirPath),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openPath: (p) => ipcRenderer.invoke('open-path', p),
  pathForFile: (file) => webUtils.getPathForFile(file),
  onClaudeEvent: (cb) => ipcRenderer.on('claude:event', (_e, ev) => cb(ev)),
  onFoldersChanged: (cb) => ipcRenderer.on('folders:changed', (_e, p) => cb(p)),

  // config
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (patch) => ipcRenderer.invoke('config:set', patch),
  onConfigChanged: (cb) => ipcRenderer.on('config:changed', (_e, cfg) => cb(cfg)),

  // vault / RAG
  vaultGraph: (force) => ipcRenderer.invoke('vault:graph', force),
  vaultNote: (rel) => ipcRenderer.invoke('vault:note', rel),
  vaultSearch: (query, topK) => ipcRenderer.invoke('vault:search', { query, topK }),

  // tasks
  tasksList: () => ipcRenderer.invoke('tasks:list'),
  tasksCreate: (data) => ipcRenderer.invoke('tasks:create', data),
  tasksUpdate: (id, patch) => ipcRenderer.invoke('tasks:update', { id, patch }),
  tasksDelete: (id) => ipcRenderer.invoke('tasks:delete', id),
  tasksRunNow: (id) => ipcRenderer.invoke('tasks:run-now', id),
  tasksCancel: (id) => ipcRenderer.invoke('tasks:cancel', id),
  tasksUpNext: () => ipcRenderer.invoke('tasks:up-next'),
  onTasksChanged: (cb) => ipcRenderer.on('tasks:changed', (_e, tasks) => cb(tasks)),

  // extensions
  extList: () => ipcRenderer.invoke('ext:list'),
  extToggle: (item) => ipcRenderer.invoke('ext:toggle', item),
  extCreate: (data) => ipcRenderer.invoke('ext:create', data),
  extRead: (p) => ipcRenderer.invoke('ext:read', p),

  // history
  historySummary: () => ipcRenderer.invoke('history:summary'),
  historySessions: () => ipcRenderer.invoke('history:sessions'),
  historyEvents: () => ipcRenderer.invoke('history:events'),

  // vault setup wizard
  vaultSetupPick: () => ipcRenderer.invoke('vaultsetup:pick'),
  vaultSetupInspect: (p) => ipcRenderer.invoke('vaultsetup:inspect', p),
  vaultSetupScaffold: (p) => ipcRenderer.invoke('vaultsetup:scaffold', p),
  vaultSetupWriteSoul: (vaultPath, targets) => ipcRenderer.invoke('vaultsetup:write-soul', { vaultPath, targets }),

  // profile
  profileGenerate: () => ipcRenderer.invoke('profile:generate'),
  profileSave: (patch) => ipcRenderer.invoke('profile:save', patch),

  // app info
  appInfo: () => ipcRenderer.invoke('app:info'),
});
