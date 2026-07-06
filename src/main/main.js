const { app, BrowserWindow, ipcMain, shell, screen } = require('electron');
const path = require('path');
const os = require('os');
const { ClaudeSession } = require('./claude');
const { fetchNews } = require('./news');
const { listFolders, watchFolder } = require('./folders');

let win = null;
const session = new ClaudeSession();
session.cwd = path.join(os.homedir(), 'Desktop');

function createWindow() {
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1320, workArea.width - 24),
    height: Math.min(860, workArea.height - 24),
    minWidth: 1080,
    minHeight: 700,
    title: 'Agentic OS',
    backgroundColor: '#f4f2ec',
    titleBarStyle: 'hiddenInset',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  session.on('event', (ev) => {
    if (win && !win.isDestroyed()) win.webContents.send('claude:event', ev);
  });
}

// --- Claude session ---
ipcMain.handle('claude:send', (_e, prompt) => session.send(String(prompt)));
ipcMain.handle('claude:cancel', () => session.cancel());
ipcMain.handle('claude:configure', (_e, opts) => session.configure(opts || {}));
ipcMain.handle('claude:state', () => ({
  model: session.model,
  cwd: session.cwd,
  subagentsEnabled: session.subagentsEnabled,
  busy: session.busy,
}));

// --- News ticker ---
ipcMain.handle('news:fetch', () => fetchNews());
ipcMain.handle('open-external', (_e, url) => {
  if (typeof url === 'string' && /^https:\/\//.test(url)) shell.openExternal(url);
});

// --- Folder grid ---
ipcMain.handle('folders:list', (_e, dirPath) => {
  const result = listFolders(dirPath);
  watchFolder(result.path, () => {
    if (win && !win.isDestroyed()) win.webContents.send('folders:changed', result.path);
  });
  return result;
});

app.whenReady().then(createWindow);
app.on('window-all-closed', () => {
  session.cancel();
  app.quit();
});
