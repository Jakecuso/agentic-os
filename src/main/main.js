const { app, BrowserWindow, ipcMain, shell, screen, Menu } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');

app.setName('Agentic OS');
if (!app.requestSingleInstanceLock()) {
  app.quit();
}
app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
});
const { execFile } = require('child_process');
const { ClaudeSession } = require('./claude');
const { fetchNews } = require('./news');
const { listFolders, watchFolder } = require('./folders');
const { getConfig, patchConfig, filePath } = require('./store');
const vault = require('./vault');
const extensions = require('./extensions');
const history = require('./history');
const profile = require('./profile');
const vaultsetup = require('./vaultsetup');
const { TaskService } = require('./tasks');

let win = null;
const session = new ClaudeSession();
let tasksSvc = null;
let lastRateLimit = null;

function sendUI(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function applyConfigToSession() {
  const cfg = getConfig();
  session.permissionMode = cfg.defaults.permissionMode || 'acceptEdits';
  if (cfg.defaults.model !== undefined && session.model === null && cfg.defaults.model) {
    session.model = cfg.defaults.model;
  }
  session.cwd = cfg.defaults.cwd || path.join(os.homedir(), 'Desktop');
}

function createWindow() {
  const workArea = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1360, workArea.width - 24),
    height: Math.min(880, workArea.height - 24),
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
    sendUI('claude:event', ev);
    // history capture
    if (ev.kind === 'result') {
      const model = Object.keys(ev.modelUsage || {})[0] || session.model || 'default';
      history.append({
        kind: 'turn',
        sessionId: session.sessionId,
        model,
        cwd: session.cwd,
        tokens: (ev.usage?.input_tokens || 0) + (ev.usage?.output_tokens || 0),
        costUsd: ev.costUsd || 0,
      });
    } else if (ev.kind === 'tool-use') {
      history.append({ kind: 'tool', name: ev.name, detail: ev.detail, sessionId: session.sessionId });
    } else if (ev.kind === 'error') {
      history.append({ kind: 'error', message: (ev.message || '').slice(0, 300) });
    } else if (ev.kind === 'rate-limit') {
      lastRateLimit = ev.info;
    }
  });

  tasksSvc = new TaskService(session.bin);
  tasksSvc.on('changed', (tasks) => sendUI('tasks:changed', tasks));
  tasksSvc.on('run-finished', ({ task, run }) => {
    history.append({
      kind: 'task-run', title: task.title, model: task.model || 'default',
      tokens: run.tokens, costUsd: run.costUsd, ok: run.ok,
    });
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
  permissionMode: session.permissionMode,
  busy: session.busy,
}));

// --- News / folders (main page) ---
ipcMain.handle('news:fetch', () => fetchNews());
ipcMain.handle('open-external', (_e, url) => {
  if (typeof url === 'string' && /^https:\/\//.test(url)) shell.openExternal(url);
});
ipcMain.handle('open-path', (_e, p) => { if (typeof p === 'string') shell.openPath(p); });
ipcMain.handle('folders:list', (_e, dirPath) => {
  const result = listFolders(dirPath);
  watchFolder(result.path, () => sendUI('folders:changed', result.path));
  return result;
});

// --- Config ---
ipcMain.handle('config:get', () => getConfig());
ipcMain.handle('config:set', (_e, patch) => {
  const cfg = patchConfig(patch);
  applyConfigToSession();
  sendUI('config:changed', cfg);
  return cfg;
});

// --- Vault (RAG) ---
ipcMain.handle('vault:graph', (_e, force) => vault.getGraph(getConfig().vaultPath, !!force));
ipcMain.handle('vault:note', (_e, rel) => vault.readNote(getConfig().vaultPath, rel));
ipcMain.handle('vault:search', (_e, { query, topK }) => vault.search(getConfig().vaultPath, query, topK || 8));

// --- Vault setup wizard ---
ipcMain.handle('vaultsetup:pick', () => vaultsetup.pickFolder(win));
ipcMain.handle('vaultsetup:inspect', (_e, p) => vaultsetup.inspect(p));
ipcMain.handle('vaultsetup:scaffold', (_e, p) => vaultsetup.scaffold(p));
ipcMain.handle('vaultsetup:write-soul', (_e, { vaultPath }) => {
  const res = vaultsetup.writeSoul(vaultPath);
  if (res.ok) sendUI('config:changed', getConfig());
  return res;
});

// --- Tasks ---
ipcMain.handle('tasks:list', () => tasksSvc.list());
ipcMain.handle('tasks:create', (_e, data) => tasksSvc.create(data));
ipcMain.handle('tasks:update', (_e, { id, patch }) => tasksSvc.update(id, patch));
ipcMain.handle('tasks:delete', (_e, id) => tasksSvc.remove(id));
ipcMain.handle('tasks:run-now', (_e, id) => tasksSvc.runNow(id));
ipcMain.handle('tasks:cancel', (_e, id) => tasksSvc.cancel(id));
ipcMain.handle('tasks:up-next', () => tasksSvc.upNext());

// --- Extensions (Skills page) ---
ipcMain.handle('ext:list', () => extensions.listAll(session.bin));
ipcMain.handle('ext:toggle', (_e, item) => extensions.toggle(item));
ipcMain.handle('ext:create', (_e, data) => extensions.createItem(data));
ipcMain.handle('ext:read', (_e, p) => extensions.readItem(p));

// --- History (Visibility) ---
ipcMain.handle('history:summary', () => history.summary());
ipcMain.handle('history:sessions', () => history.sessions());
ipcMain.handle('history:events', () => history.recentEvents());

// --- Profile (JAKE) ---
ipcMain.handle('profile:generate', () => profile.generate(session.bin));
ipcMain.handle('profile:save', (_e, patch) => profile.save(patch));

// --- App info (Settings) ---
ipcMain.handle('app:info', () => new Promise((resolve) => {
  execFile(session.bin, ['--version'], { timeout: 15000 }, (err, stdout) => {
    resolve({
      appVersion: app.getVersion(),
      electron: process.versions.electron,
      node: process.versions.node,
      claudeBin: session.bin,
      claudeVersion: err ? null : stdout.trim(),
      configPath: filePath('agentic-config.json'),
      userData: app.getPath('userData'),
      rateLimit: lastRateLimit,
    });
  });
}));

app.whenReady().then(() => {
  // Explicit menu so ⌘Q / ⌘W always quit/close, plus standard edit/copy-paste roles.
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ]));
  const dockIcon = path.join(__dirname, '..', '..', 'build', 'icon.png');
  if (process.platform === 'darwin' && fs.existsSync(dockIcon)) {
    try { app.dock.setIcon(dockIcon); } catch {}
  }
  applyConfigToSession();
  createWindow();
});
app.on('window-all-closed', () => {
  session.cancel();
  app.quit();
});
