// ============ RAG page — vault graph + live retrieval layer ============
// Force-directed canvas graph of the Obsidian vault, search-driven retrieval
// highlighting, live tool-use pulses, folder/tag filtering, node inspector.
(function () {
  'use strict';

  var MAX_NODES = 400;
  var SETTLE_FRAMES = 600;
  var PULSE_MS = 2000;
  var STATIC_PALETTE = ['#4f83b8', '#3f9e4d', '#8461c5', '#2e9e8f', '#c14434', '#b0813a'];

  // ---------- state ----------
  var ui = {};
  var graphData = null;
  var vaultPath = '';
  var nodes = [];              // capped working nodes
  var nodeById = new Map();
  var nodeByRel = new Map();
  var edges = [];              // { s, t, type }
  var folderOrder = [];
  var folderIdx = new Map();   // folder -> palette index
  var hiddenFolders = new Set();
  var activeTag = null;
  var mode = 'semantic';       // 'semantic' | 'explicit'
  var topK = 8;

  var visNodes = [];
  var visSet = new Set();
  var visEdges = [];

  var selected = null;
  var hovered = null;
  var lastQuery = '';
  var resultByNodeId = new Map();   // node.id -> { score, rank }
  var queryActive = false;
  var pulses = [];                  // { node, start }
  var recentTouches = [];

  // canvas / camera
  var canvas = null, ctx = null;
  var cw = 0, ch = 0, dpr = 1;
  var cam = { x: 0, y: 0, scale: 1 };
  var camInit = false;

  // loop
  var rafId = 0;
  var loopRunning = false;
  var frames = 0;
  var settled = false;
  var needsDraw = true;
  var frameTick = 0;

  // interaction
  var drag = null;             // { kind:'pan'|'node', ... }
  var toastTimer = 0;

  var colors = {
    accent: '#d9743a', live: '#4f83b8', green: '#61c554', ink: '#2b2723',
    muted: '#8b8377', faint: '#a49b8d', dark: '#2b2723', bg: '#f4f2ec'
  };
  var palette = [colors.accent].concat(STATIC_PALETTE);

  var noteCache = new Map();

  // ---------- helpers ----------
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function make(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function refreshColors() {
    var cs = getComputedStyle(document.documentElement);
    function v(name, fb) { var x = cs.getPropertyValue(name).trim(); return x || fb; }
    colors.accent = v('--accent', colors.accent);
    colors.live = v('--live', colors.live);
    colors.green = v('--green', colors.green);
    colors.ink = v('--ink', colors.ink);
    colors.muted = v('--muted', colors.muted);
    colors.faint = v('--faint', colors.faint);
    colors.dark = v('--dark', colors.dark);
    colors.bg = v('--bg', colors.bg);
    palette = [colors.accent].concat(STATIC_PALETTE);
  }
  function folderColor(folder) {
    var i = folderIdx.has(folder) ? folderIdx.get(folder) : 1;
    return palette[i % palette.length];
  }
  function hexAlpha(hex, a) {
    var h = String(hex).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b)) return 'rgba(217,116,58,' + a + ')';
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  // ---------- graph build ----------
  function buildGraph(data) {
    nodes = [];
    nodeById = new Map();
    nodeByRel = new Map();
    edges = [];

    var folders = data.folders || {};
    folderOrder = Object.keys(folders).sort(function (a, b) { return (folders[b] || 0) - (folders[a] || 0); });
    folderIdx = new Map();
    folderOrder.forEach(function (f, i) { folderIdx.set(f, i % palette.length); });

    var raw = (data.nodes || []).slice().sort(function (a, b) { return (b.degree || 0) - (a.degree || 0); });
    raw = raw.slice(0, MAX_NODES);

    var maxDeg = 1;
    raw.forEach(function (n) { if ((n.degree || 0) > maxDeg) maxDeg = n.degree; });

    var nFolders = Math.max(1, folderOrder.length);
    raw.forEach(function (n, i) {
      var fpos = folderOrder.indexOf(n.folder);
      var baseAngle = (fpos < 0 ? 0 : fpos) / nFolders * Math.PI * 2;
      var ang = baseAngle + (Math.random() - 0.5) * 1.1;
      var rad = 60 + Math.random() * 230;
      var node = {
        id: n.id, name: n.name, rel: n.rel, folder: n.folder,
        degree: n.degree || 0, tags: n.tags || [],
        x: Math.cos(ang) * rad, y: Math.sin(ang) * rad,
        vx: 0, vy: 0, fixed: false,
        r: 4 + 10 * Math.sqrt((n.degree || 0) / maxDeg),
        labeled: i < 12 && (n.degree || 0) >= 2
      };
      nodes.push(node);
      nodeById.set(node.id, node);
      nodeByRel.set(node.rel, node);
    });

    (data.edges || []).forEach(function (e) {
      var s = nodeById.get(e.a), t = nodeById.get(e.b);
      if (s && t && s !== t) edges.push({ s: s, t: t, type: e.type === 'tag' ? 'tag' : 'link' });
    });
  }

  function rebuildVisible() {
    visNodes = nodes.filter(function (n) {
      if (hiddenFolders.has(n.folder)) return false;
      if (activeTag && n.tags.indexOf(activeTag) < 0) return false;
      return true;
    });
    visSet = new Set(visNodes);
    visEdges = edges.filter(function (e) {
      if (mode === 'explicit' && e.type !== 'link') return false;
      return visSet.has(e.s) && visSet.has(e.t);
    });
    if (hovered && !visSet.has(hovered)) hovered = null;
    reheat();
  }

  function reheat() {
    frames = 0;
    settled = false;
    needsDraw = true;
  }

  // ---------- physics ----------
  function stepPhysics() {
    var n = visNodes.length;
    if (!n) { settled = true; return; }
    var REP = 2200, G = 0.0035, DAMP = 0.86;
    var i, j, a, b, dx, dy, d2, d, f;

    // pairwise repulsion (with distance cutoff)
    for (i = 0; i < n; i++) {
      a = visNodes[i];
      for (j = i + 1; j < n; j++) {
        b = visNodes[j];
        dx = a.x - b.x; dy = a.y - b.y;
        d2 = dx * dx + dy * dy;
        if (d2 > 90000) continue;      // ignore beyond 300 world px
        if (d2 < 0.01) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 0.25; }
        f = REP / d2 * 0.01;
        var fx = dx * f, fy = dy * f;
        a.vx += fx; a.vy += fy;
        b.vx -= fx; b.vy -= fy;
      }
    }
    // springs along edges (tag edges longer + softer)
    for (i = 0; i < visEdges.length; i++) {
      var e = visEdges[i];
      var rest = e.type === 'tag' ? 115 : 70;
      var k = e.type === 'tag' ? 0.006 : 0.018;
      dx = e.t.x - e.s.x; dy = e.t.y - e.s.y;
      d = Math.sqrt(dx * dx + dy * dy) || 0.1;
      f = (d - rest) / d * k;
      var sx = dx * f, sy = dy * f;
      e.s.vx += sx; e.s.vy += sy;
      e.t.vx -= sx; e.t.vy -= sy;
    }
    // mild centering gravity + damped integration
    var energy = 0;
    for (i = 0; i < n; i++) {
      a = visNodes[i];
      a.vx += -a.x * G; a.vy += -a.y * G;
      a.vx *= DAMP; a.vy *= DAMP;
      var sp = Math.sqrt(a.vx * a.vx + a.vy * a.vy);
      if (sp > 7) { a.vx = a.vx / sp * 7; a.vy = a.vy / sp * 7; }
      if (!a.fixed) { a.x += a.vx; a.y += a.vy; }
      energy += Math.abs(a.vx) + Math.abs(a.vy);
    }
    frames++;
    if (frames > SETTLE_FRAMES || (frames > 40 && energy / n < 0.04)) settled = true;
  }

  // ---------- canvas / camera ----------
  function resize() {
    if (!ui.stage || !canvas) return;
    var rect = ui.stage.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;
    cw = rect.width; ch = rect.height;
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    if (!camInit) {
      camInit = true;
      cam.scale = clamp(Math.min(cw, ch) / 680, 0.45, 1.15);
    }
    needsDraw = true;
  }
  function toWorld(mx, my) {
    return { x: (mx - cw / 2) / cam.scale + cam.x, y: (my - ch / 2) / cam.scale + cam.y };
  }
  function zoomAt(mx, my, factor) {
    var ns = clamp(cam.scale * factor, 0.2, 4);
    var w = toWorld(mx, my);
    cam.scale = ns;
    cam.x = w.x - (mx - cw / 2) / ns;
    cam.y = w.y - (my - ch / 2) / ns;
    needsDraw = true;
  }
  function hitTest(mx, my) {
    var w = toWorld(mx, my), best = null, bestD = Infinity;
    for (var i = 0; i < visNodes.length; i++) {
      var n = visNodes[i];
      var dx = n.x - w.x, dy = n.y - w.y;
      var d = Math.sqrt(dx * dx + dy * dy);
      var hitR = n.r + 4 / cam.scale;
      if (d <= hitR && d < bestD) { best = n; bestD = d; }
    }
    return best;
  }

  // ---------- drawing ----------
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    var s = cam.scale;
    var ox = cw / 2 - cam.x * s, oy = ch / 2 - cam.y * s;
    var now = performance.now();
    var i, n, sx, sy;

    // edges
    ctx.lineWidth = 1;
    for (i = 0; i < visEdges.length; i++) {
      var e = visEdges[i];
      ctx.strokeStyle = e.type === 'tag' ? 'rgba(164,155,141,0.16)' : 'rgba(139,131,119,0.3)';
      ctx.beginPath();
      ctx.moveTo(e.s.x * s + ox, e.s.y * s + oy);
      ctx.lineTo(e.t.x * s + ox, e.t.y * s + oy);
      ctx.stroke();
    }

    // retrieval layer: dashed lines from virtual query point
    if (queryActive && resultByNodeId.size) {
      var qx = cw / 2, qy = 26;
      ctx.save();
      ctx.strokeStyle = colors.live;
      ctx.lineWidth = 1.4;
      ctx.globalAlpha = 0.7;
      ctx.setLineDash([5, 6]);
      ctx.lineDashOffset = -(now / 40) % 11;
      resultByNodeId.forEach(function (r, id) {
        var node = nodeById.get(id);
        if (!node || !visSet.has(node)) return;
        ctx.beginPath();
        ctx.moveTo(qx, qy);
        ctx.lineTo(node.x * s + ox, node.y * s + oy);
        ctx.stroke();
      });
      ctx.restore();
      ctx.fillStyle = colors.live;
      ctx.beginPath();
      ctx.arc(qx, qy, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = hexAlpha(colors.live, 0.35);
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(qx, qy, 7.5, 0, Math.PI * 2);
      ctx.stroke();
      ctx.font = '600 9px "JetBrains Mono", monospace';
      ctx.fillStyle = colors.live;
      ctx.textAlign = 'left';
      ctx.fillText('QUERY', qx + 13, qy + 3);
    }

    // pulses (expanding glow rings, ~2s)
    pulses = pulses.filter(function (p) { return now - p.start < PULSE_MS && visSet.has(p.node); });
    for (i = 0; i < pulses.length; i++) {
      var p = pulses[i];
      var t = (now - p.start) / PULSE_MS;
      if (t < 0) continue;
      sx = p.node.x * s + ox; sy = p.node.y * s + oy;
      var pr = p.node.r * s + 4 + t * 26;
      ctx.strokeStyle = hexAlpha(colors.accent, (1 - t) * 0.75);
      ctx.lineWidth = 2.5 * (1 - t) + 0.5;
      ctx.beginPath();
      ctx.arc(sx, sy, pr, 0, Math.PI * 2);
      ctx.stroke();
    }

    // nodes
    for (i = 0; i < visNodes.length; i++) {
      n = visNodes[i];
      sx = n.x * s + ox; sy = n.y * s + oy;
      if (sx < -40 || sx > cw + 40 || sy < -40 || sy > ch + 40) continue;
      var r = Math.max(2.5, n.r * s);
      var res = queryActive ? resultByNodeId.get(n.id) : null;
      var col = res ? colors.accent : folderColor(n.folder);

      if (res) {
        ctx.save();
        ctx.shadowColor = colors.accent;
        ctx.shadowBlur = 16;
        ctx.fillStyle = colors.accent;
        ctx.beginPath();
        ctx.arc(sx, sy, r + 1, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(sx, sy, r + 1, 0, Math.PI * 2);
        ctx.stroke();
      } else if (n.degree >= 3) {
        // more links -> filled
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // small -> hollow ring
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(sx, sy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = Math.max(1.2, 1.8 * s);
        ctx.stroke();
      }

      if (n === selected) {
        ctx.strokeStyle = colors.live;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(sx, sy, r + 4.5, 0, Math.PI * 2);
        ctx.stroke();
      } else if (n === hovered) {
        ctx.strokeStyle = hexAlpha(colors.ink, 0.3);
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(sx, sy, r + 3.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // labels + rank badges
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    for (i = 0; i < visNodes.length; i++) {
      n = visNodes[i];
      var res2 = queryActive ? resultByNodeId.get(n.id) : null;
      if (!(n.labeled || n === hovered || n === selected || res2)) continue;
      sx = n.x * s + ox; sy = n.y * s + oy;
      if (sx < -60 || sx > cw + 60 || sy < -40 || sy > ch + 40) continue;
      var r2 = Math.max(2.5, n.r * s);
      var label = n.name.length > 24 ? n.name.slice(0, 23) + '…' : n.name;
      ctx.lineWidth = 3;
      ctx.strokeStyle = hexAlpha(colors.bg, 0.85);
      ctx.strokeText(label, sx, sy + r2 + 12);
      ctx.fillStyle = (res2 || n === selected) ? colors.ink : colors.muted;
      ctx.fillText(label, sx, sy + r2 + 12);
      if (res2) {
        var bx = sx + r2 + 5, by = sy - r2 - 5;
        ctx.fillStyle = colors.dark;
        ctx.beginPath();
        ctx.arc(bx, by, 7.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#fff';
        ctx.font = '700 8px "JetBrains Mono", monospace';
        ctx.fillText(String(res2.rank), bx, by + 2.8);
        ctx.font = '500 10px "JetBrains Mono", monospace';
      }
    }
  }

  // ---------- loop ----------
  function tick() {
    rafId = requestAnimationFrame(tick);
    frameTick++;
    if (frameTick % 90 === 0) refreshColors();
    if (!settled) stepPhysics();
    var animating = pulses.length > 0 || queryActive;
    if (!settled || animating || needsDraw || drag) {
      draw();
      needsDraw = false;
    }
  }
  function startLoop() {
    if (loopRunning) return;
    loopRunning = true;
    rafId = requestAnimationFrame(tick);
  }
  function stopLoop() {
    loopRunning = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
  }

  // ---------- toast ----------
  function showToast(strong, dim) {
    if (!ui.toast) return;
    ui.toastStrong.textContent = strong;
    ui.toastDim.textContent = dim ? ' · ' + dim : '';
    ui.toast.classList.add('rag-toast--show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      ui.toast.classList.remove('rag-toast--show');
    }, 3500);
  }

  // ---------- search ----------
  function clearResults() {
    resultByNodeId = new Map();
    queryActive = false;
    lastQuery = '';
    needsDraw = true;
    if (selected) renderInspector();
  }
  function runSearch() {
    var q = ui.searchInput.value.trim();
    if (!q) { clearResults(); return; }
    if (!window.agentic || !window.agentic.vaultSearch) return;
    ui.retrieving.classList.remove('rag-hidden');
    window.agentic.vaultSearch(q, topK).then(function (res) {
      ui.retrieving.classList.add('rag-hidden');
      res = Array.isArray(res) ? res : [];
      lastQuery = q;
      resultByNodeId = new Map();
      var now = performance.now();
      res.forEach(function (r, i) {
        var node = nodeById.get(r.id) || nodeByRel.get(r.rel);
        if (!node) return;
        resultByNodeId.set(node.id, { score: r.score, rank: r.rank || (i + 1) });
        pulses.push({ node: node, start: now + i * 120 });
      });
      queryActive = resultByNodeId.size > 0;
      if (queryActive) {
        showToast(resultByNodeId.size + ' note' + (resultByNodeId.size === 1 ? '' : 's') + ' retrieved', 'lighting up now');
      } else {
        showToast('no notes matched', 'try different terms');
      }
      needsDraw = true;
      if (selected) renderInspector();
    }).catch(function () {
      ui.retrieving.classList.add('rag-hidden');
      showToast('retrieval failed', 'is the vault online?');
    });
  }

  // ---------- inspector ----------
  function selectNode(n, center) {
    selected = n;
    if (center && n) { cam.x = n.x; cam.y = n.y; }
    needsDraw = true;
    renderInspector();
  }

  function buildChunks(content, query, baseScore) {
    // split by markdown headings; fall back to ~400-char windows
    var sections = [];
    var lines = content.split('\n');
    var cur = { title: 'Intro', text: '' };
    lines.forEach(function (ln) {
      var m = /^#{1,6}\s+(.*)/.exec(ln);
      if (m) {
        if (cur.text.trim()) sections.push(cur);
        cur = { title: m[1].trim() || 'Section', text: '' };
      } else {
        cur.text += ln + '\n';
      }
    });
    if (cur.text.trim()) sections.push(cur);

    var candidates;
    if (sections.length >= 2) {
      candidates = sections;
    } else {
      candidates = [];
      for (var off = 0, ci = 1; off < content.length && candidates.length < 5; off += 350, ci++) {
        var win = content.slice(off, off + 400);
        if (win.trim()) candidates.push({ title: 'window ' + ci, text: win });
      }
      if (!candidates.length) candidates = [{ title: 'Intro', text: content }];
    }

    var terms = (query || '').toLowerCase().split(/\W+/).filter(function (t) { return t.length > 2; });
    candidates.forEach(function (c, i) {
      var lower = c.text.toLowerCase();
      var hits = 0;
      terms.forEach(function (t) {
        var at = -1;
        while ((at = lower.indexOf(t, at + 1)) >= 0) hits++;
      });
      c._hits = hits;
      c._order = i;
    });
    var picked = candidates.slice().sort(function (a, b) {
      return (b._hits - a._hits) || (a._order - b._order);
    }).slice(0, 3);
    picked.sort(function (a, b) { return a._order - b._order; });

    return {
      total: candidates.length,
      chunks: picked.map(function (c, i) {
        var snippet = c.text.replace(/\s+/g, ' ').trim();
        if (snippet.length > 150) snippet = snippet.slice(0, 149) + '…';
        return {
          index: c._order + 1,
          title: c.title.length > 26 ? c.title.slice(0, 25) + '…' : c.title,
          text: snippet,
          score: Math.max(0.05, (baseScore || 0.8) - i * 0.07)
        };
      })
    };
  }

  function renderInspector() {
    var body = ui.inspBody;
    body.innerHTML = '';
    if (!selected) {
      var empty = make('div', 'rag-insp-empty');
      empty.appendChild(make('div', 'rag-insp-empty__glyph', '◎'));
      empty.appendChild(make('div', null, 'click a node to inspect it'));
      body.appendChild(empty);
      return;
    }
    var n = selected;
    var col = folderColor(n.folder);

    // header: name + folder chip
    var head = make('div', 'rag-insp-note');
    var icon = make('span', 'rag-insp-note__icon');
    var iconDot = make('span', 'rag-insp-note__dot');
    iconDot.style.background = col;
    icon.appendChild(iconDot);
    var meta = make('div', 'rag-insp-note__meta');
    meta.appendChild(make('div', 'rag-insp-note__name', n.name + '.md'));
    var fchip = make('div', 'rag-insp-note__folder');
    var fdot = make('span', 'rag-insp-note__fdot');
    fdot.style.background = col;
    fchip.appendChild(fdot);
    fchip.appendChild(document.createTextNode(n.folder || 'vault root'));
    meta.appendChild(fchip);
    head.appendChild(icon);
    head.appendChild(meta);
    body.appendChild(head);

    // score / rank cards when part of last retrieval
    var res = queryActive ? resultByNodeId.get(n.id) : null;
    if (res) {
      var cards = make('div', 'rag-insp-cards');
      var sc = make('div', 'rag-insp-card rag-insp-card--score');
      sc.appendChild(make('div', 'rag-insp-card__label', 'RETRIEVAL SCORE'));
      sc.appendChild(make('div', 'rag-insp-card__value', (typeof res.score === 'number' ? res.score.toFixed(2) : '—')));
      var rk = make('div', 'rag-insp-card rag-insp-card--rank');
      rk.appendChild(make('div', 'rag-insp-card__label', 'RANK'));
      rk.appendChild(make('div', 'rag-insp-card__value', '#' + res.rank + ' / ' + topK));
      cards.appendChild(sc);
      cards.appendChild(rk);
      body.appendChild(cards);
    }

    // content preview
    body.appendChild(make('div', 'mono-label rag-insp-label', 'CONTENT'));
    var contentBox = make('div', 'rag-insp-content', 'loading…');
    body.appendChild(contentBox);

    // chunks container (filled once the note loads)
    var chunksWrap = null;
    if (res) {
      chunksWrap = make('div', 'rag-insp-chunks');
      body.appendChild(chunksWrap);
    }

    // links in / out
    var linkEdges = edges.filter(function (e) { return e.type === 'link' && (e.s === n || e.t === n); });
    var outCount = linkEdges.filter(function (e) { return e.s === n; }).length;
    var inCount = linkEdges.length - outCount;
    var linkHead = make('div', 'rag-insp-links-head');
    linkHead.appendChild(make('span', 'mono-label', 'LINKS'));
    linkHead.appendChild(make('span', 'rag-insp-links-count', outCount + ' out · ' + inCount + ' in'));
    body.appendChild(linkHead);
    var chips = make('div', 'rag-linkchips');
    var seen = new Set();
    linkEdges.forEach(function (e) {
      if (chips.childNodes.length >= 12) return;
      var other = e.s === n ? e.t : e.s;
      if (seen.has(other.id)) return;
      seen.add(other.id);
      var chip = make('button', 'rag-linkchip', other.name);
      chip.addEventListener('click', function () { selectNode(other, true); });
      chips.appendChild(chip);
    });
    if (!chips.childNodes.length) chips.appendChild(make('span', 'rag-insp-links-none', 'no explicit links'));
    body.appendChild(chips);

    // open in Finder
    var openBtn = make('button', 'btn btn--small rag-insp-open', 'Open in Finder');
    openBtn.addEventListener('click', function () {
      if (window.agentic && window.agentic.openPath && vaultPath) {
        window.agentic.openPath(vaultPath + '/' + n.rel);
      }
    });
    body.appendChild(openBtn);

    // async content load
    var want = n;
    var fill = function (note) {
      if (selected !== want) return;
      if (!note || note.error) {
        contentBox.textContent = 'couldn’t read this note' + (note && note.error ? ' — ' + note.error : '');
        return;
      }
      contentBox.textContent = note.content || '(empty note)';
      if (chunksWrap && note.content) {
        chunksWrap.innerHTML = '';
        var built = buildChunks(note.content, lastQuery, res ? res.score : 0.8);
        var chHead = make('div', 'rag-insp-links-head');
        chHead.appendChild(make('span', 'mono-label', 'CHUNKS RETURNED'));
        chHead.appendChild(make('span', 'rag-insp-links-count', built.chunks.length + ' of ' + built.total));
        chunksWrap.appendChild(chHead);
        built.chunks.forEach(function (c) {
          var box = make('div', 'rag-chunk');
          var h = make('div', 'rag-chunk__head');
          h.appendChild(make('span', 'rag-chunk__name', 'chunk ' + c.index + ' · ¶ ' + c.title));
          h.appendChild(make('span', 'rag-chunk__score', c.score.toFixed(2)));
          box.appendChild(h);
          box.appendChild(make('div', 'rag-chunk__text', '“' + c.text + '”'));
          var bar = make('div', 'rag-chunk__bar');
          var fillEl = make('div', 'rag-chunk__fill');
          fillEl.style.width = Math.round(clamp(c.score, 0, 1) * 100) + '%';
          bar.appendChild(fillEl);
          box.appendChild(bar);
          chunksWrap.appendChild(box);
        });
      }
    };
    var cached = noteCache.get(n.rel);
    if (cached) {
      fill(cached);
    } else if (window.agentic && window.agentic.vaultNote) {
      window.agentic.vaultNote(n.rel).then(function (note) {
        if (note && !note.error) noteCache.set(n.rel, note);
        fill(note);
      }).catch(function () { fill({ error: 'read failed' }); });
    } else {
      fill({ error: 'api unavailable' });
    }
  }

  // ---------- left rail ----------
  function updateSync() {
    if (!ui.sync) return;
    if (!graphData || !graphData.scannedAt) { ui.sync.textContent = 'not synced yet'; return; }
    var ts = new Date(graphData.scannedAt).getTime();
    if (isNaN(ts)) { ui.sync.textContent = 'synced'; return; }
    var mins = Math.floor((Date.now() - ts) / 60000);
    if (mins < 1) ui.sync.textContent = 'synced just now';
    else if (mins < 60) ui.sync.textContent = 'synced ' + mins + 'm ago';
    else ui.sync.textContent = 'synced ' + Math.floor(mins / 60) + 'h ago';
  }

  function buildRail() {
    ui.count.textContent = (graphData.noteCount || nodes.length) + ' notes';
    updateSync();

    // folders with counts + color dots
    ui.folders.innerHTML = '';
    folderOrder.forEach(function (f, i) {
      var ci = i % palette.length;
      var row = make('label', 'rag-folder-row');
      var cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'rag-check rag-check--' + ci;
      cb.checked = !hiddenFolders.has(f);
      cb.addEventListener('change', function () {
        if (cb.checked) hiddenFolders.delete(f);
        else hiddenFolders.add(f);
        rebuildVisible();
        buildLegend();
      });
      row.appendChild(cb);
      row.appendChild(make('span', 'rag-dot rag-dot--' + ci));
      row.appendChild(make('span', 'rag-folder-row__name', f || 'root'));
      row.appendChild(make('span', 'rag-folder-row__count', String((graphData.folders || {})[f] || 0)));
      ui.folders.appendChild(row);
    });

    // top tag chips
    ui.tags.innerHTML = '';
    var tags = (graphData.tags || []).slice().sort(function (a, b) { return (b.count || 0) - (a.count || 0); }).slice(0, 8);
    tags.forEach(function (t) {
      var chip = make('button', 'tag-chip rag-tag', '#' + t.tag);
      chip.addEventListener('click', function () {
        activeTag = (activeTag === t.tag) ? null : t.tag;
        Array.prototype.forEach.call(ui.tags.children, function (c) {
          c.classList.toggle('rag-tag--active', activeTag !== null && c.textContent === '#' + activeTag);
        });
        rebuildVisible();
      });
      ui.tags.appendChild(chip);
    });
    if (!tags.length) ui.tags.appendChild(make('span', 'rag-insp-links-none', 'no tags found'));

    buildLegend();
  }

  function buildLegend() {
    ui.legendGrid.innerHTML = '';
    folderOrder.forEach(function (f, i) {
      if (hiddenFolders.has(f)) return;
      if (ui.legendGrid.children.length >= 8) return;
      var item = make('div', 'rag-legend__item');
      item.appendChild(make('span', 'rag-dot rag-dot--' + (i % palette.length)));
      item.appendChild(make('span', 'rag-legend__name', f || 'root'));
      ui.legendGrid.appendChild(item);
    });
  }

  // ---------- data load ----------
  function setOffline(msg) {
    ui.offline.classList.remove('rag-hidden');
    ui.offlineMsg.textContent = msg || 'vault offline — check the path in Settings';
    ui.count.textContent = '0 notes';
    ui.indexedChip.classList.add('rag-chip-indexed--off');
    ui.indexedText.textContent = 'offline';
  }

  function loadGraph(force) {
    ui.reindex.disabled = true;
    ui.reindex.textContent = force ? 'Reindexing…' : 'Loading…';
    var done = function () {
      ui.reindex.disabled = false;
      ui.reindex.textContent = 'Reindex';
    };
    if (!window.agentic || !window.agentic.vaultGraph) {
      setOffline('vault API unavailable — check the path in Settings');
      done();
      return;
    }
    window.agentic.vaultGraph(!!force).then(function (data) {
      done();
      if (!data || data.error || !data.nodes || !data.nodes.length) {
        graphData = data || null;
        setOffline(data && data.error
          ? 'vault offline — ' + data.error
          : 'vault offline — no notes found. check the path in Settings');
        return;
      }
      ui.offline.classList.add('rag-hidden');
      ui.indexedChip.classList.remove('rag-chip-indexed--off');
      ui.indexedText.textContent = 'indexed';
      graphData = data;
      vaultPath = data.vaultPath || '';
      selected = null;
      hovered = null;
      clearResults();
      buildGraph(data);
      buildRail();
      rebuildVisible();
      renderInspector();
    }).catch(function (err) {
      done();
      setOffline('vault offline — ' + String((err && err.message) || err));
    });
  }

  // ---------- live retrieval layer ----------
  function onClaudeEvent(ev) {
    if (!ev || !ev.kind) return;
    if (ev.kind === 'busy') { recentTouches = []; return; }
    if (ev.kind !== 'tool-use') return;
    if (typeof ev.detail !== 'string' || !vaultPath) return;
    if (ev.detail.indexOf(vaultPath) !== 0) return;
    var rel = ev.detail.slice(vaultPath.length).replace(/^\/+/, '');
    var node = nodeByRel.get(rel);
    if (!node) return;
    pulses.push({ node: node, start: performance.now() });
    var now = Date.now();
    recentTouches = recentTouches.filter(function (t) { return now - t < 6000; });
    recentTouches.push(now);
    var c = recentTouches.length;
    showToast(c + ' note' + (c === 1 ? '' : 's') + ' retrieved', 'lighting up now');
    needsDraw = true;
  }

  // ---------- interaction wiring ----------
  function wireCanvas() {
    canvas.addEventListener('mousedown', function (e) {
      var rect = canvas.getBoundingClientRect();
      var mx = e.clientX - rect.left, my = e.clientY - rect.top;
      var hit = hitTest(mx, my);
      if (hit) {
        hit.fixed = true;
        drag = { kind: 'node', node: hit, moved: 0, mx: mx, my: my };
      } else {
        drag = { kind: 'pan', moved: 0, mx: mx, my: my };
        canvas.style.cursor = 'grabbing';
      }
      e.preventDefault();
    });

    window.addEventListener('mousemove', function (e) {
      var rect = canvas.getBoundingClientRect();
      var mx = e.clientX - rect.left, my = e.clientY - rect.top;
      if (drag) {
        drag.moved += Math.abs(mx - drag.mx) + Math.abs(my - drag.my);
        if (drag.kind === 'node') {
          var w = toWorld(mx, my);
          drag.node.x = w.x; drag.node.y = w.y;
          drag.node.vx = 0; drag.node.vy = 0;
          settled = false;
          frames = Math.min(frames, SETTLE_FRAMES - 120);
        } else {
          cam.x -= (mx - drag.mx) / cam.scale;
          cam.y -= (my - drag.my) / cam.scale;
        }
        drag.mx = mx; drag.my = my;
        needsDraw = true;
        return;
      }
      if (e.target === canvas) {
        var h = hitTest(mx, my);
        if (h !== hovered) {
          hovered = h;
          canvas.style.cursor = h ? 'pointer' : 'grab';
          needsDraw = true;
        }
      } else if (hovered) {
        hovered = null;
        needsDraw = true;
      }
    });

    window.addEventListener('mouseup', function (e) {
      if (!drag) return;
      var wasDrag = drag;
      drag = null;
      canvas.style.cursor = hovered ? 'pointer' : 'grab';
      if (wasDrag.kind === 'node') {
        wasDrag.node.fixed = false;
        if (wasDrag.moved < 5) selectNode(wasDrag.node, false);
      } else if (wasDrag.moved < 5 && e.target === canvas) {
        selectNode(null, false);
      }
      needsDraw = true;
    });

    canvas.addEventListener('wheel', function (e) {
      e.preventDefault();
      var rect = canvas.getBoundingClientRect();
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, Math.exp(-e.deltaY * 0.0016));
    }, { passive: false });

    canvas.addEventListener('mouseleave', function () {
      if (hovered) { hovered = null; needsDraw = true; }
    });
  }

  // ---------- init ----------
  function init(el) {
    refreshColors();

    el.innerHTML =
      '<div class="rag-topbar">' +
        '<div class="rag-search">' +
          '<span class="rag-search__icon">⌕</span>' +
          '<input class="rag-search__input" type="text" spellcheck="false" ' +
            'placeholder="how does the retrieval layer chunk long docs?">' +
          '<span class="rag-retrieving rag-hidden"><span class="rag-retrieving__dot"></span>retrieving</span>' +
        '</div>' +
        '<div class="subtabs rag-modetabs">' +
          '<button class="subtab subtab--active" data-rag-mode="semantic">Semantic</button>' +
          '<button class="subtab" data-rag-mode="explicit">Explicit</button>' +
        '</div>' +
        '<div class="rag-topk">' +
          '<span class="rag-topk__label">top-k</span>' +
          '<span class="rag-topk__value">8</span>' +
          '<span class="rag-topk__btns">' +
            '<button class="rag-topk__btn" data-rag-step="1" aria-label="increase top-k">▴</button>' +
            '<button class="rag-topk__btn" data-rag-step="-1" aria-label="decrease top-k">▾</button>' +
          '</span>' +
        '</div>' +
      '</div>' +
      '<div class="rag-deck">' +
        '<aside class="rag-rail">' +
          '<div class="mono-label rag-rail__label">SOURCES</div>' +
          '<div class="card rag-sources">' +
            '<div class="rag-sources__head">' +
              '<span class="rag-sources__icon"></span>' +
              '<div class="rag-sources__meta">' +
                '<div class="rag-sources__name">Main Vault</div>' +
                '<div class="rag-sources__count">— notes</div>' +
              '</div>' +
              '<span class="rag-chip-indexed"><span class="rag-chip-indexed__dot"></span><span class="rag-chip-indexed__text">indexed</span></span>' +
            '</div>' +
            '<div class="rag-sources__foot">' +
              '<span class="rag-sources__sync">synced —</span>' +
              '<button class="btn btn--small rag-reindex">Reindex</button>' +
            '</div>' +
          '</div>' +
          '<div class="mono-label rag-rail__label">FILTER BY FOLDER</div>' +
          '<div class="rag-folders"></div>' +
          '<div class="mono-label rag-rail__label">TAGS</div>' +
          '<div class="rag-tags"></div>' +
        '</aside>' +
        '<div class="rag-stage">' +
          '<canvas class="rag-canvas"></canvas>' +
          '<div class="rag-modechip"><span class="rag-modechip__dot"></span><span class="rag-modechip__text">Semantic + Explicit links</span></div>' +
          '<div class="rag-toast"><span class="rag-toast__dot"></span><strong class="rag-toast__strong"></strong><span class="rag-toast__dim"></span></div>' +
          '<div class="rag-legend card">' +
            '<div class="mono-label">FOLDERS</div>' +
            '<div class="rag-legend__grid"></div>' +
            '<div class="rag-legend__size">○ small · ● more links</div>' +
          '</div>' +
          '<div class="rag-zoom">' +
            '<button class="rag-zoom__btn" data-rag-zoom="in" aria-label="zoom in">+</button>' +
            '<button class="rag-zoom__btn" data-rag-zoom="out" aria-label="zoom out">−</button>' +
          '</div>' +
          '<div class="rag-offline card rag-hidden">' +
            '<div class="rag-offline__glyph">◌</div>' +
            '<div class="rag-offline__title">vault offline</div>' +
            '<div class="rag-offline__msg">check the path in Settings</div>' +
            '<button class="btn btn--small rag-offline__retry">Retry</button>' +
          '</div>' +
        '</div>' +
        '<aside class="rag-inspector">' +
          '<div class="rag-inspector__head">' +
            '<span class="mono-label">INSPECTOR</span>' +
            '<span class="rag-inspector__hint">click a node</span>' +
          '</div>' +
          '<div class="rag-inspector__body"></div>' +
        '</aside>' +
      '</div>';

    // refs
    ui.searchInput = el.querySelector('.rag-search__input');
    ui.retrieving = el.querySelector('.rag-retrieving');
    ui.topkValue = el.querySelector('.rag-topk__value');
    ui.stage = el.querySelector('.rag-stage');
    ui.modechipText = el.querySelector('.rag-modechip__text');
    ui.toast = el.querySelector('.rag-toast');
    ui.toastStrong = el.querySelector('.rag-toast__strong');
    ui.toastDim = el.querySelector('.rag-toast__dim');
    ui.legendGrid = el.querySelector('.rag-legend__grid');
    ui.offline = el.querySelector('.rag-offline');
    ui.offlineMsg = el.querySelector('.rag-offline__msg');
    ui.count = el.querySelector('.rag-sources__count');
    ui.sync = el.querySelector('.rag-sources__sync');
    ui.reindex = el.querySelector('.rag-reindex');
    ui.indexedChip = el.querySelector('.rag-chip-indexed');
    ui.indexedText = el.querySelector('.rag-chip-indexed__text');
    ui.folders = el.querySelector('.rag-folders');
    ui.tags = el.querySelector('.rag-tags');
    ui.inspBody = el.querySelector('.rag-inspector__body');

    canvas = el.querySelector('.rag-canvas');
    ctx = canvas.getContext('2d');
    canvas.style.cursor = 'grab';

    // search
    ui.searchInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') runSearch();
      if (e.key === 'Escape') { ui.searchInput.value = ''; clearResults(); }
    });

    // semantic / explicit toggle
    Array.prototype.forEach.call(el.querySelectorAll('[data-rag-mode]'), function (btn) {
      btn.addEventListener('click', function () {
        var m = btn.getAttribute('data-rag-mode');
        if (m === mode) return;
        mode = m;
        Array.prototype.forEach.call(el.querySelectorAll('[data-rag-mode]'), function (b) {
          b.classList.toggle('subtab--active', b === btn);
        });
        ui.modechipText.textContent = mode === 'semantic' ? 'Semantic + Explicit links' : 'Explicit links only';
        rebuildVisible();
      });
    });

    // top-k stepper
    Array.prototype.forEach.call(el.querySelectorAll('[data-rag-step]'), function (btn) {
      btn.addEventListener('click', function () {
        topK = clamp(topK + parseInt(btn.getAttribute('data-rag-step'), 10), 3, 20);
        ui.topkValue.textContent = String(topK);
      });
    });

    // zoom buttons
    Array.prototype.forEach.call(el.querySelectorAll('[data-rag-zoom]'), function (btn) {
      btn.addEventListener('click', function () {
        zoomAt(cw / 2, ch / 2, btn.getAttribute('data-rag-zoom') === 'in' ? 1.28 : 1 / 1.28);
      });
    });

    // reindex / retry
    ui.reindex.addEventListener('click', function () { noteCache.clear(); loadGraph(true); });
    el.querySelector('.rag-offline__retry').addEventListener('click', function () { loadGraph(true); });

    wireCanvas();

    // resize with container, crisp at any devicePixelRatio
    var ro = new ResizeObserver(function () { resize(); });
    ro.observe(ui.stage);
    resize();

    // buses
    if (window.bus && window.bus.on) {
      window.bus.on('claude', onClaudeEvent);
      window.bus.on('page', function (name) {
        if (name === 'rag') {
          refreshColors();
          updateSync();
          needsDraw = true;
          startLoop();
        } else {
          stopLoop();
        }
      });
    }

    setInterval(updateSync, 60000);

    renderInspector();
    loadGraph(false);
    startLoop();
  }

  function show() {
    refreshColors();
    updateSync();
    needsDraw = true;
    resize();
    startLoop();
  }

  window.registerPage('rag', { init: init, show: show });
})();
