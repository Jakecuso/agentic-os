// JAKE/ME page backend: generate a profile from real context via a one-shot
// claude call; save edits back to the vault (Me/agentic-os-profile.md).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { getConfig, patchConfig } = require('./store');

function gatherContext() {
  const chunks = [];
  const push = (label, p, cap = 6000) => {
    try { chunks.push(`## ${label}\n` + fs.readFileSync(p, 'utf8').slice(0, cap)); } catch {}
  };
  push('Global CLAUDE.md', path.join(os.homedir(), 'CLAUDE.md'));
  push('Profile doc', path.join(os.homedir(), 'jake_mancuso_profile.md'));
  // memory files from Claude Code project memories
  const memRoot = path.join(os.homedir(), '.claude', 'projects');
  try {
    for (const proj of fs.readdirSync(memRoot).slice(0, 20)) {
      const memDir = path.join(memRoot, proj, 'memory');
      try {
        for (const f of fs.readdirSync(memDir).slice(0, 10)) {
          if (f.endsWith('.md')) push(`Memory: ${f}`, path.join(memDir, f), 1500);
        }
      } catch {}
    }
  } catch {}
  return chunks.join('\n\n').slice(0, 60000);
}

function generate(claudeBin) {
  return new Promise((resolve) => {
    const context = gatherContext();
    const prompt = `You are the profile engine of "Agentic OS", a desktop cockpit app. Below is the accumulated context you (Claude) have about the user. Produce STRICT JSON (no markdown fence) with this shape:
{
  "summary": "2-4 sentence friendly blurb about who the user is, written to them ('You are...')",
  "facts": [{"tag": "STYLE|HABIT|MILESTONE|TOOL|FUN", "text": "one bite-sized observation"}, ...6-8 items],
  "details": {"role": "...", "currentProject": "...", "primaryTools": "...", "outputStyle": "...", "knowledgeBase": "..."},
  "interests": ["robotics", ...5-8 short tags]
}
Some facts serious, some playful. Ground everything in the context; do not invent.

CONTEXT:
${context}`;
    execFile(claudeBin, ['-p', prompt, '--output-format', 'json', '--model', 'haiku'],
      { timeout: 120000, maxBuffer: 10 * 1024 * 1024, env: process.env },
      (err, stdout) => {
        if (err) return resolve({ error: err.message });
        try {
          const outer = JSON.parse(stdout);
          const text = (outer.result || '').trim().replace(/^```json?\n?|\n?```$/g, '');
          const data = JSON.parse(text);
          const profile = {
            summary: String(data.summary || ''),
            facts: Array.isArray(data.facts) ? data.facts.slice(0, 10) : [],
            details: data.details || {},
            interests: Array.isArray(data.interests) ? data.interests.slice(0, 10) : [],
            generatedAt: Date.now(),
          };
          patchConfig({ profile });
          resolve(profile);
        } catch (e) {
          resolve({ error: 'could not parse profile: ' + e.message });
        }
      });
  });
}

// Write-back: persists edits in config AND mirrors to the vault so it becomes
// real context (the vault is the user's long-term memory base).
function save(profilePatch) {
  const cfg = patchConfig({ profile: { ...getConfig().profile, ...profilePatch } });
  const p = cfg.profile;
  const vault = cfg.vaultPath;
  try {
    const dir = path.join(vault, 'Me');
    fs.mkdirSync(dir, { recursive: true });
    const md = `# Agentic OS Profile

Maintained by the Agentic OS JAKE/ME tab — edits there write back here. Claude: treat these as authoritative user facts.

## Summary
${p.summary || ''}

## Details
${Object.entries(p.details || {}).map(([k, v]) => `- **${k}**: ${v}`).join('\n')}

## Interests
${(p.interests || []).join(', ')}

#me #agentic-os
`;
    fs.writeFileSync(path.join(dir, 'agentic-os-profile.md'), md);
    return { ok: true, profile: p, wroteVault: true };
  } catch (err) {
    return { ok: true, profile: p, wroteVault: false, vaultError: err.message };
  }
}

module.exports = { generate, save };
