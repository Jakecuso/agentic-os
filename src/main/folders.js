// Folder listing + live watch for the cube grid.
const fs = require('fs');
const path = require('path');
const os = require('os');

let watcher = null;

function listFolders(dirPath) {
  const dir = dirPath || path.join(os.homedir(), 'Desktop');
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
      .filter((e) => {
        if (e.name.startsWith('.')) return false;
        if (e.isDirectory()) return true;
        if (e.isSymbolicLink()) {
          try { return fs.statSync(path.join(dir, e.name)).isDirectory(); } catch { return false; }
        }
        return false;
      })
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b));
  } catch (err) {
    return { path: dir, parent: path.dirname(dir), dirs: [], error: err.message };
  }
  const parent = path.dirname(dir);
  return { path: dir, parent: parent === dir ? null : parent, dirs: entries };
}

function watchFolder(dirPath, onChange) {
  if (watcher) { watcher.close(); watcher = null; }
  try {
    watcher = fs.watch(dirPath, { persistent: false }, () => onChange(dirPath));
  } catch { /* watch is best-effort */ }
}

module.exports = { listFolders, watchFolder };
