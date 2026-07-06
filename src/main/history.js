// Usage/cost history: JSONL of session turns + task runs; summaries for Visibility.
const fs = require('fs');
const { filePath } = require('./store');

const FILE = () => filePath('agentic-history.jsonl');

function append(entry) {
  try {
    fs.appendFileSync(FILE(), JSON.stringify({ ts: Date.now(), ...entry }) + '\n');
  } catch { /* history is best-effort */ }
}

function readAll(sinceMs = 0) {
  let lines = [];
  try { lines = fs.readFileSync(FILE(), 'utf8').split('\n'); } catch { return []; }
  const out = [];
  for (const line of lines) {
    if (!line) continue;
    try {
      const e = JSON.parse(line);
      if (e.ts >= sinceMs) out.push(e);
    } catch {}
  }
  return out;
}

function startOfDay(d = new Date()) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); }

function summary() {
  const now = Date.now();
  const day = startOfDay();
  const week = now - 7 * 864e5;
  const month = now - 30 * 864e5;
  const all = readAll(month);
  const sum = { today: 0, week: 0, month: 0, byModel: {}, turns: 0 };
  for (const e of all) {
    if (e.kind !== 'turn' && e.kind !== 'task-run') continue;
    const cost = e.costUsd || 0;
    sum.month += cost;
    if (e.ts >= week) sum.week += cost;
    if (e.ts >= day) sum.today += cost;
    if (e.model) {
      if (!sum.byModel[e.model]) sum.byModel[e.model] = { costUsd: 0, tokens: 0 };
      sum.byModel[e.model].costUsd += cost;
      sum.byModel[e.model].tokens += e.tokens || 0;
    }
    sum.turns++;
  }
  const daysIn = Math.max(1, (now - month) / 864e5);
  sum.projectedMonth = (sum.month / daysIn) * 30;
  return sum;
}

function sessions(limit = 30) {
  const all = readAll(Date.now() - 30 * 864e5);
  const byId = new Map();
  for (const e of all) {
    if (e.kind === 'turn' && e.sessionId) {
      if (!byId.has(e.sessionId)) {
        byId.set(e.sessionId, { sessionId: e.sessionId, startedAt: e.ts, tokens: 0, costUsd: 0, turns: 0, model: e.model, cwd: e.cwd, kind: 'session' });
      }
      const s = byId.get(e.sessionId);
      s.tokens += e.tokens || 0;
      s.costUsd += e.costUsd || 0;
      s.turns++;
      s.endedAt = e.ts;
    } else if (e.kind === 'task-run') {
      byId.set('task' + e.ts, { kind: 'task', title: e.title, startedAt: e.ts, tokens: e.tokens || 0, costUsd: e.costUsd || 0, ok: e.ok });
    }
  }
  return [...byId.values()].sort((a, b) => b.startedAt - a.startedAt).slice(0, limit);
}

function recentEvents(limit = 200) {
  const all = readAll(Date.now() - 2 * 864e5);
  return all.filter((e) => e.kind === 'tool' || e.kind === 'turn' || e.kind === 'task-run' || e.kind === 'error').slice(-limit);
}

module.exports = { append, summary, sessions, recentEvents };
