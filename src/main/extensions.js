// Extensions hub: scan real Claude Code skills / commands / MCP servers on disk.
// Toggle off = move the skill/command into a "-disabled" sibling folder, so it
// disables everywhere (terminal Claude Code too) and is fully reversible.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const CLAUDE_DIR = path.join(os.homedir(), '.claude');
const SKILLS_DIR = path.join(CLAUDE_DIR, 'skills');
const SKILLS_OFF = path.join(CLAUDE_DIR, 'skills-disabled');
const CMDS_DIR = path.join(CLAUDE_DIR, 'commands');
const CMDS_OFF = path.join(CLAUDE_DIR, 'commands-disabled');
const PLUGIN_CACHE = path.join(CLAUDE_DIR, 'plugins', 'cache');

function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---/);
  const out = {};
  if (m) {
    for (const line of m[1].split('\n')) {
      const kv = line.match(/^(\w[\w-]*):\s*(.+)$/);
      if (kv) out[kv[1]] = kv[2].trim();
    }
  }
  return out;
}

function scanSkillDir(dir, enabled, source) {
  const out = [];
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    const skillMd = path.join(dir, e.name, 'SKILL.md');
    let desc = '', name = e.name;
    try {
      const text = fs.readFileSync(skillMd, 'utf8');
      const fm = frontmatter(text);
      name = fm.name || e.name;
      desc = (fm.description || '').slice(0, 160);
    } catch { continue; }
    out.push({ type: 'skill', id: e.name, name, description: desc, enabled, source, path: path.join(dir, e.name) });
  }
  return out;
}

function scanPluginSkills() {
  const out = [];
  let plugins;
  try { plugins = fs.readdirSync(PLUGIN_CACHE, { withFileTypes: true }); } catch { return out; }
  for (const marketplace of plugins) {
    if (!marketplace.isDirectory()) continue;
    const mdir = path.join(PLUGIN_CACHE, marketplace.name);
    let pls;
    try { pls = fs.readdirSync(mdir, { withFileTypes: true }); } catch { continue; }
    for (const pl of pls) {
      if (!pl.isDirectory()) continue;
      // plugin layout: <plugin>/<version>/skills/<skill>/SKILL.md
      let versions;
      try { versions = fs.readdirSync(path.join(mdir, pl.name), { withFileTypes: true }); } catch { continue; }
      for (const v of versions) {
        const skillsDir = path.join(mdir, pl.name, v.name, 'skills');
        for (const s of scanSkillDir(skillsDir, true, `plugin:${pl.name}`)) {
          s.readonly = true;
          out.push(s);
        }
      }
    }
  }
  return out;
}

function scanCommands(dir, enabled) {
  const out = [];
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (!e.isFile() || !e.name.endsWith('.md')) continue;
    let desc = '';
    try {
      const text = fs.readFileSync(path.join(dir, e.name), 'utf8');
      desc = (frontmatter(text).description || text.replace(/^---[\s\S]*?---/, '').trim().split('\n')[0] || '').slice(0, 160);
    } catch {}
    out.push({
      type: 'command',
      id: e.name.replace(/\.md$/, ''),
      name: '/' + e.name.replace(/\.md$/, ''),
      description: desc,
      enabled,
      source: 'user',
      path: path.join(dir, e.name),
    });
  }
  return out;
}

function listMcps(claudeBin) {
  return new Promise((resolve) => {
    execFile(claudeBin, ['mcp', 'list'], { timeout: 20000 }, (err, stdout) => {
      const out = [];
      if (!err && stdout) {
        for (const line of stdout.split('\n')) {
          // "name: url/command - ✓ Connected" or similar
          const m = line.match(/^([\w.-]+(?:\s[\w.-]+)*):\s*(.+?)(?:\s+-\s+(.*))?$/);
          if (m && !/^Checking/i.test(line)) {
            out.push({
              type: 'mcp',
              id: m[1],
              name: m[1],
              description: (m[2] || '').slice(0, 120),
              status: /✓|connected/i.test(m[3] || '') ? 'connected' : (/✗|fail|error/i.test(m[3] || '') ? 'error' : 'unknown'),
              enabled: true,
            });
          }
        }
      }
      resolve(out);
    });
  });
}

async function listAll(claudeBin) {
  const skills = [
    ...scanSkillDir(SKILLS_DIR, true, 'user'),
    ...scanSkillDir(SKILLS_OFF, false, 'user'),
    ...scanPluginSkills(),
  ];
  const commands = [...scanCommands(CMDS_DIR, true), ...scanCommands(CMDS_OFF, false)];
  const mcps = await listMcps(claudeBin);
  return { skills, commands, mcps, scannedAt: Date.now() };
}

function toggle(item) {
  const pairs = {
    skill: [SKILLS_DIR, SKILLS_OFF],
    command: [CMDS_DIR, CMDS_OFF],
  };
  const pair = pairs[item.type];
  if (!pair) return { error: 'mcp toggling not supported yet' };
  const [onDir, offDir] = pair;
  const fromDir = item.enabled ? onDir : offDir;
  const toDir = item.enabled ? offDir : onDir;
  const base = item.type === 'command' ? item.id + '.md' : item.id;
  try {
    fs.mkdirSync(toDir, { recursive: true });
    fs.renameSync(path.join(fromDir, base), path.join(toDir, base));
    return { ok: true };
  } catch (err) {
    return { error: err.message };
  }
}

function createItem({ type, name, description, body }) {
  const safe = String(name).toLowerCase().replace(/^\//, '').replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
  if (!safe) return { error: 'invalid name' };
  try {
    if (type === 'skill') {
      const dir = path.join(SKILLS_DIR, safe);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'SKILL.md'),
        `---\nname: ${safe}\ndescription: ${description || ''}\n---\n\n${body || ''}\n`);
      return { ok: true, path: dir };
    }
    if (type === 'command') {
      fs.mkdirSync(CMDS_DIR, { recursive: true });
      const file = path.join(CMDS_DIR, safe + '.md');
      fs.writeFileSync(file, `---\ndescription: ${description || ''}\n---\n\n${body || ''}\n`);
      return { ok: true, path: file };
    }
  } catch (err) {
    return { error: err.message };
  }
  return { error: 'unknown type' };
}

function readItem(p) {
  try {
    const target = p.endsWith('.md') ? p : path.join(p, 'SKILL.md');
    return { content: fs.readFileSync(target, 'utf8').slice(0, 6000) };
  } catch (err) {
    return { error: err.message };
  }
}

module.exports = { listAll, toggle, createItem, readItem };
