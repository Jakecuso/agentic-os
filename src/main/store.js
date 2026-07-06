// Tiny JSON persistence for config + tasks, stored in Electron userData.
const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const DEFAULTS = {
  userName: 'ME',
  appearance: { accent: '#d9743a', density: 'comfortable', costume: 'auto' },
  defaults: { model: null, permissionMode: 'acceptEdits', cwd: null },
  vaultPath: null, // set via the RAG tab's vault setup wizard
  notifications: { taskDone: true, taskFailed: true, costThresholdUsd: 0 },
  profile: { summary: '', facts: [], details: {}, interests: [], generatedAt: null },
  extensionsDisabled: [],           // ["skill:name", "command:name"]
  historyRetentionDays: 90,
};

function filePath(name) {
  return path.join(app.getPath('userData'), name);
}

function readJson(name, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath(name), 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(name, data) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  const tmp = filePath(name) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, filePath(name));
}

let config = null;

function getConfig() {
  if (!config) {
    config = { ...structuredClone(DEFAULTS), ...readJson('agentic-config.json', {}) };
  }
  return config;
}

function patchConfig(patch) {
  const cfg = getConfig();
  for (const [k, v] of Object.entries(patch || {})) {
    if (v !== null && typeof v === 'object' && !Array.isArray(v) && typeof cfg[k] === 'object' && !Array.isArray(cfg[k])) {
      cfg[k] = { ...cfg[k], ...v };
    } else {
      cfg[k] = v;
    }
  }
  writeJson('agentic-config.json', cfg);
  return cfg;
}

module.exports = { getConfig, patchConfig, readJson, writeJson, filePath };
