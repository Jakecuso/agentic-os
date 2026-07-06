// Vault onboarding: pick a vault, scaffold memory folders, and "teach Claude"
// by writing a managed block into ~/CLAUDE.md (and optionally Hermes SOUL.md)
// so every future session files what it learns into the vault.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { dialog } = require('electron');
const { getConfig, patchConfig } = require('./store');

const MEMORY_FOLDERS = ['Me', 'Projects', 'Research', 'Learning', 'Daily', 'Ideas', 'Inbox'];
const START = '<!-- AGENTIC-OS:VAULT-MEMORY:START -->';
const END = '<!-- AGENTIC-OS:VAULT-MEMORY:END -->';

const CLAUDE_MD = path.join(os.homedir(), 'CLAUDE.md');
const HERMES_SOUL = path.join(os.homedir(), '.hermes', 'SOUL.md');

function soulBlock(vaultPath) {
  return `${START}
## Vault memory (managed by Agentic OS — re-run setup from the RAG tab to change)

My long-term memory vault is an Obsidian vault at \`${vaultPath}\`. Whenever I finish a significant task, learn something new, or discover a fact about the user, I file it there:

| What | Where |
|---|---|
| Research findings, tool evaluations | \`Research/\` |
| Project progress and decisions | \`Projects/<project-name>/\` |
| Concepts learned, how-tos | \`Learning/\` |
| New ideas and future directions | \`Ideas/\` |
| Facts about the user (preferences, background) | \`Me/\` |
| Session logs and misc | \`Daily/\` |
| Anything I can't place yet | \`Inbox/\` |

Rules: Markdown notes, kebab-case.md file names, \`[[wikilinks]]\` to related notes, tags like #research #project #learning. Before writing, check for an existing note on the topic and update it in place instead of duplicating. Periodically tidy the vault: move \`Inbox/\` items to their proper folder, link orphan notes, and keep folder MOC notes up to date — the vault should get better organized over time, not messier.
${END}`;
}

async function pickFolder(win) {
  const res = await dialog.showOpenDialog(win, {
    title: 'Choose your Obsidian vault (or an empty folder to start one)',
    properties: ['openDirectory', 'createDirectory'],
    defaultPath: getConfig().vaultPath || os.homedir(),
  });
  return res.canceled ? null : res.filePaths[0];
}

function countNotes(dir, depth = 0) {
  if (depth > 4) return 0;
  let n = 0;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return 0; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    if (e.isDirectory()) n += countNotes(path.join(dir, e.name), depth + 1);
    else if (e.name.endsWith('.md')) n++;
    if (n > 2000) break;
  }
  return n;
}

function hasBlock(file) {
  try { return fs.readFileSync(file, 'utf8').includes(START); } catch { return false; }
}

function inspect(vaultPath) {
  const p = vaultPath || getConfig().vaultPath;
  let exists = false;
  try { exists = fs.statSync(p).isDirectory(); } catch {}
  return {
    path: p,
    exists,
    noteCount: exists ? countNotes(p) : 0,
    isObsidian: exists && fs.existsSync(path.join(p, '.obsidian')),
    folders: MEMORY_FOLDERS.map((name) => ({
      name,
      exists: exists && fs.existsSync(path.join(p, name)),
    })),
    claudeMd: { path: CLAUDE_MD, exists: fs.existsSync(CLAUDE_MD), hasBlock: hasBlock(CLAUDE_MD) },
    hermesSoul: { path: HERMES_SOUL, exists: fs.existsSync(HERMES_SOUL), hasBlock: hasBlock(HERMES_SOUL) },
    soulPreview: soulBlock(p),
    setup: getConfig().vaultSetup || null,
  };
}

function scaffold(vaultPath) {
  const created = [];
  const errors = [];
  for (const name of MEMORY_FOLDERS) {
    const dir = path.join(vaultPath, name);
    try {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
        created.push(name);
      }
    } catch (err) {
      errors.push(`${name}: ${err.message}`);
    }
  }
  // Seed Inbox with a note explaining itself, once.
  const seed = path.join(vaultPath, 'Inbox', 'how-this-vault-works.md');
  try {
    if (!fs.existsSync(seed)) {
      fs.writeFileSync(seed, `# How this vault works

Claude files what it learns here (set up by Agentic OS). Inbox catches anything unsorted — Claude periodically moves notes to their proper folders and links them up.

#agentic-os
`);
    }
  } catch {}
  return { created, errors, ok: errors.length === 0 };
}

function upsertBlock(file, block) {
  let text = '';
  try { text = fs.readFileSync(file, 'utf8'); } catch {}
  // one-time backup per write
  if (text) {
    try { fs.writeFileSync(file + '.agentic-backup', text); } catch {}
  }
  let next;
  if (text.includes(START) && text.includes(END)) {
    next = text.slice(0, text.indexOf(START)) + block + text.slice(text.indexOf(END) + END.length);
  } else {
    next = text ? text.replace(/\s*$/, '\n\n') + block + '\n' : block + '\n';
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, next);
}

function writeSoul(vaultPath, { claudeMd = true, hermesSoul = false } = {}) {
  const block = soulBlock(vaultPath);
  const wrote = [];
  const errors = [];
  if (claudeMd) {
    try { upsertBlock(CLAUDE_MD, block); wrote.push(CLAUDE_MD); }
    catch (err) { errors.push(`CLAUDE.md: ${err.message}`); }
  }
  if (hermesSoul) {
    try { upsertBlock(HERMES_SOUL, block); wrote.push(HERMES_SOUL); }
    catch (err) { errors.push(`SOUL.md: ${err.message}`); }
  }
  if (wrote.length) {
    patchConfig({
      vaultPath,
      vaultSetup: { completed: true, soulWrittenAt: Date.now(), soulTargets: wrote },
    });
  }
  return { ok: errors.length === 0, wrote, errors };
}

module.exports = { pickFolder, inspect, scaffold, writeSoul, MEMORY_FOLDERS };
