// Obsidian vault graph: nodes = notes, edges = [[wikilinks]] + shared tags.
const fs = require('fs');
const path = require('path');

const MAX_NOTES = 800;
let cache = null;

function walk(dir, base, out, depth = 0) {
  if (depth > 6 || out.length >= MAX_NOTES) return;
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) walk(full, base, out, depth + 1);
    else if (e.isFile() && e.name.endsWith('.md') && out.length < MAX_NOTES) {
      out.push({ full, rel: path.relative(base, full) });
    }
  }
}

function scanVault(vaultPath) {
  const files = [];
  walk(vaultPath, vaultPath, files);

  const nodes = [];
  const byName = new Map(); // lowercase basename (no .md) -> node index
  const tagMap = new Map(); // tag -> [node indices]

  for (const f of files) {
    let text = '';
    try { text = fs.readFileSync(f.full, 'utf8').slice(0, 40000); } catch { continue; }
    const name = path.basename(f.rel, '.md');
    const folder = f.rel.includes(path.sep) ? f.rel.split(path.sep)[0] : '/';
    const links = [...text.matchAll(/\[\[([^\]|#]+)/g)].map((m) => m[1].trim().toLowerCase());
    const tags = [...new Set([...text.matchAll(/(?:^|\s)#([a-z0-9][\w/-]*)/gim)].map((m) => m[1].toLowerCase()))];
    const idx = nodes.length;
    nodes.push({ id: idx, name, rel: f.rel, folder, links, tags, out: 0, in: 0 });
    byName.set(name.toLowerCase(), idx);
    for (const t of tags) {
      if (!tagMap.has(t)) tagMap.set(t, []);
      tagMap.get(t).push(idx);
    }
  }

  const edges = [];
  const seen = new Set();
  for (const n of nodes) {
    for (const l of n.links) {
      const target = byName.get(l);
      if (target === undefined || target === n.id) continue;
      const key = Math.min(n.id, target) + ':' + Math.max(n.id, target);
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ a: n.id, b: target, type: 'link' });
      nodes[n.id].out++;
      nodes[target].in++;
    }
  }
  // tag edges (thought links): connect notes sharing a tag, capped per tag to avoid soup
  for (const [tag, ids] of tagMap) {
    if (ids.length < 2 || ids.length > 25) continue;
    for (let i = 0; i < ids.length - 1; i++) {
      const key = Math.min(ids[i], ids[i + 1]) + ':' + Math.max(ids[i], ids[i + 1]);
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push({ a: ids[i], b: ids[i + 1], type: 'tag', tag });
    }
  }

  const folders = {};
  for (const n of nodes) folders[n.folder] = (folders[n.folder] || 0) + 1;
  const tags = [...tagMap.entries()]
    .sort((x, y) => y[1].length - x[1].length)
    .slice(0, 12)
    .map(([t, ids]) => ({ tag: t, count: ids.length }));

  cache = {
    nodes: nodes.map((n) => ({ id: n.id, name: n.name, rel: n.rel, folder: n.folder, degree: n.out + n.in, tags: n.tags })),
    edges,
    folders,
    tags,
    noteCount: nodes.length,
    scannedAt: Date.now(),
    vaultPath,
  };
  return cache;
}

function getGraph(vaultPath, force) {
  if (!force && cache && cache.vaultPath === vaultPath && Date.now() - cache.scannedAt < 5 * 60 * 1000) {
    return cache;
  }
  try {
    return scanVault(vaultPath);
  } catch (err) {
    return { error: err.message, nodes: [], edges: [], folders: {}, tags: [], noteCount: 0, vaultPath };
  }
}

function readNote(vaultPath, rel) {
  const full = path.resolve(vaultPath, rel);
  if (!full.startsWith(path.resolve(vaultPath))) return { error: 'outside vault' };
  try {
    const text = fs.readFileSync(full, 'utf8');
    return { rel, content: text.slice(0, 4000), size: text.length };
  } catch (err) {
    return { error: err.message };
  }
}

// naive retrieval: term-frequency scoring across note contents
function search(vaultPath, query, topK = 8) {
  const g = getGraph(vaultPath, false);
  const terms = query.toLowerCase().split(/\W+/).filter((t) => t.length > 2);
  if (!terms.length) return [];
  const scores = [];
  for (const n of g.nodes) {
    let text = '';
    try { text = fs.readFileSync(path.join(vaultPath, n.rel), 'utf8').toLowerCase().slice(0, 40000); } catch { continue; }
    let score = 0;
    let snippet = '';
    for (const t of terms) {
      let i = -1, hits = 0;
      while ((i = text.indexOf(t, i + 1)) >= 0 && hits < 50) { hits++; }
      if (hits && !snippet) {
        const at = text.indexOf(t);
        snippet = text.slice(Math.max(0, at - 60), at + 120).replace(/\s+/g, ' ');
      }
      score += hits * (1 + t.length / 10);
      if (n.name.toLowerCase().includes(t)) score += 10;
    }
    if (score > 0) scores.push({ id: n.id, rel: n.rel, name: n.name, folder: n.folder, score, snippet });
  }
  scores.sort((a, b) => b.score - a.score);
  const top = scores.slice(0, topK);
  const max = top[0]?.score || 1;
  return top.map((s, i) => ({ ...s, score: +(0.55 + 0.44 * (s.score / max)).toFixed(2), rank: i + 1 }));
}

module.exports = { getGraph, readNote, search };
