// Visibility — read-only observability dashboard: live session stream + cost/context/history.
(function () {
  const state = {
    // session-run accumulators (live for the lifetime of this app process)
    totalTokens: 0,
    tokensPerTurn: [],
    sessionCost: 0,
    costPerTurn: [],
    lastCtxUsage: null,
    ctxPctHistory: [],
    contextWindows: {},
    activeModel: null,
    toolsUsed: new Set(),
    lastTools: [],
    toolCallsThisTurn: 0,
    toolCallsPerTurn: [],
    filesTouched: [],   // [{path, action, ts}] newest first, cap 12
    rateLimit: null,
    lastSummary: null,
    lastSessions: null,
    sessionStartedAt: Date.now(),
    lastRefreshTs: Date.now(),
    mode: 'live',       // 'live' | 'history'
    pageActive: false,
    feedAutoScroll: true,
    seeded: false,
  };

  let inited = false;
  const els = {};

  // ---------- formatting helpers ----------
  function fmtK(n) {
    n = n || 0;
    if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
    if (n >= 1_000) return Math.round(n / 1_000) + 'k';
    return String(Math.round(n));
  }
  function fmtUsd(n) { return '$' + (n || 0).toFixed(2); }
  function basename(p) { return (p || '').split('/').filter(Boolean).pop() || p || ''; }
  function dirname(p) {
    const parts = (p || '').split('/');
    parts.pop();
    return parts.join('/').replace(/^\/Users\/[^/]+/, '~') || '/';
  }
  function isPath(s) { return typeof s === 'string' && s.startsWith('/'); }
  function fmtClock(ts) {
    const d = new Date(ts);
    return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, '0')).join(':');
  }
  function relTime(ts) {
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    }
    const yest = new Date(now);
    yest.setDate(now.getDate() - 1);
    if (d.toDateString() === yest.toDateString()) return 'yest';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  }
  function durationStr(startedAt, endedAt) {
    if (!endedAt || !startedAt) return '—';
    const mins = Math.round((endedAt - startedAt) / 60000);
    if (mins < 1) return '<1m';
    if (mins < 60) return mins + 'm';
    return Math.round(mins / 60) + 'h';
  }
  function prettyModel(id) {
    if (!id) return 'model';
    let s = id.replace(/^claude-/, '').replace(/-\d{8}$/, '');
    const parts = s.split('-');
    const name = parts[0] || s;
    const rest = parts.slice(1);
    const capName = name.charAt(0).toUpperCase() + name.slice(1);
    return rest.length ? capName + ' ' + rest.join('.') : capName;
  }
  function modelColorClass(id) {
    const n = (id || '').toLowerCase();
    if (n.includes('opus')) return 'vis-bar--opus';
    if (n.includes('sonnet')) return 'vis-bar--sonnet';
    if (n.includes('haiku')) return 'vis-bar--haiku';
    return 'vis-bar--other';
  }
  const TOOL_VERBS = {
    Read: 'read', Write: 'write', Edit: 'edit', Bash: 'bash',
    Glob: 'glob', Grep: 'grep', WebFetch: 'fetch', WebSearch: 'search', NotebookEdit: 'notebook',
  };
  function verbForTool(name) { return TOOL_VERBS[name] || (name || 'tool').toLowerCase(); }
  function tagForTool(name, detail) {
    if (name === 'Edit' || name === 'Write') return { cls: 'edit', label: 'EDIT' };
    if (typeof detail === 'string' && detail.toLowerCase().includes('vault')) return { cls: 'rag', label: 'RAG' };
    return { cls: 'tool', label: 'TOOL' };
  }
  function pushCap(arr, v, cap) {
    arr.push(v);
    if (arr.length > (cap || 12)) arr.shift();
  }

  // ---------- markup ----------
  function buildMarkup() {
    return `
      <div class="vis-root">
        <div class="vis-topbar">
          <div class="subtabs vis-modetoggle">
            <button class="subtab subtab--active" type="button" data-mode="live">Live</button>
            <button class="subtab" type="button" data-mode="history">History</button>
          </div>
          <span class="vis-updated" id="visUpdated">updated just now</span>
        </div>

        <div class="vis-stats">
          <div class="card vis-stat">
            <div class="vis-stat__head"><span class="mono-label">SESSION TOKENS</span><span class="vis-dot vis-dot--blue"></span></div>
            <div class="vis-stat__big" id="visTokensBig">0</div>
            <div class="vis-stat__caption">in + out</div>
            <div class="vis-spark vis-spark--blue" id="visTokensSpark"></div>
          </div>
          <div class="card vis-stat">
            <div class="vis-stat__head"><span class="mono-label">CONTEXT</span><span class="vis-dot vis-dot--orange"></span></div>
            <div class="vis-stat__big" id="visContextBig">--%</div>
            <div class="vis-stat__caption" id="visContextCaption">/ 200k window</div>
            <div class="vis-spark vis-spark--orange" id="visContextSpark"></div>
          </div>
          <div class="card vis-stat">
            <div class="vis-stat__head"><span class="mono-label">SESSION COST</span><span class="vis-dot vis-dot--green"></span></div>
            <div class="vis-stat__big" id="visCostBig">$0.00</div>
            <div class="vis-stat__caption" id="visCostCaption">today $0.00</div>
            <div class="vis-spark vis-spark--green" id="visCostSpark"></div>
          </div>
          <div class="card vis-stat">
            <div class="vis-stat__head"><span class="mono-label">ACTIVE TOOLS</span><span class="vis-dot vis-dot--purple"></span></div>
            <div class="vis-stat__big" id="visToolsBig">0</div>
            <div class="vis-stat__caption" id="visToolsCaption">no tools yet</div>
            <div class="vis-spark vis-spark--purple" id="visToolsSpark"></div>
          </div>
        </div>

        <div class="vis-main">
          <div class="vis-left">
            <div class="vis-liveview" id="visLiveView">
              <div class="card vis-feedcard">
                <div class="vis-feedcard__head">
                  <span class="vis-feedcard__title"><span class="live-dot"></span>Live activity</span>
                  <span class="vis-feedcard__hint">watch it think · this session</span>
                </div>
                <div class="vis-feed" id="visFeed"></div>
              </div>
              <div class="card vis-runscard">
                <div class="vis-runscard__head">
                  <span class="mono-label">RECENT RUNS</span>
                  <span class="vis-feedcard__hint">click to replay (soon)</span>
                </div>
                <div class="vis-runs" id="visRuns"></div>
              </div>
            </div>
            <div class="vis-historyview vis-hidden" id="visHistoryView">
              <div class="card vis-historycard">
                <div class="vis-historycard__head">
                  <span class="vis-feedcard__title">Session &amp; run history</span>
                  <span class="vis-feedcard__hint">every session and scheduled run</span>
                </div>
                <div class="vis-historytable" id="visHistoryTable"></div>
              </div>
            </div>
          </div>

          <div class="vis-right">
            <div class="card vis-ctxcard">
              <div class="vis-ctxcard__head">
                <span class="mono-label">WHAT'S FILLING CONTEXT</span>
                <span class="vis-ctxcard__big" id="visCtxBig2">0%</span>
              </div>
              <div class="vis-ctxbar" id="visCtxBar">
                <div class="vis-ctxbar__seg vis-ctxbar__seg--fresh" id="visCtxFresh"></div>
                <div class="vis-ctxbar__seg vis-ctxbar__seg--read" id="visCtxRead"></div>
                <div class="vis-ctxbar__seg vis-ctxbar__seg--write" id="visCtxWrite"></div>
                <div class="vis-ctxbar__seg vis-ctxbar__seg--rest" id="visCtxRest"></div>
              </div>
              <div class="vis-legend" id="visCtxLegend"></div>
            </div>

            <div class="card vis-spendcard">
              <div class="mono-label">SPEND</div>
              <div class="vis-spendgrid">
                <div class="vis-spendbox">
                  <span class="mono-label">SESSION</span>
                  <span class="vis-spendbox__val" id="visSpendSession">$0.00</span>
                </div>
                <div class="vis-spendbox">
                  <span class="mono-label">TODAY</span>
                  <span class="vis-spendbox__val" id="visSpendToday">$0.00</span>
                </div>
                <div class="vis-spendbox">
                  <span class="mono-label">WEEK</span>
                  <span class="vis-spendbox__val" id="visSpendWeek">$0.00</span>
                </div>
                <div class="vis-spendbox">
                  <span class="mono-label">MONTH</span>
                  <span class="vis-spendbox__val" id="visSpendMonth">$0.00</span>
                </div>
              </div>
              <div class="vis-spendmodels">
                <div class="mono-label">BY MODEL · THIS MONTH</div>
                <div id="visModelBars"></div>
              </div>
              <div class="vis-projected" id="visProjected">Projected month ~$0.00</div>
            </div>

            <div class="card vis-filescard">
              <div class="vis-filescard__head">
                <span class="mono-label">FILES TOUCHED</span>
                <span class="vis-feedcard__hint" id="visFilesToday">0 today</span>
              </div>
              <div class="vis-files" id="visFiles"></div>
            </div>

            <div class="card vis-ratecard vis-hidden" id="visRateCard"></div>
          </div>
        </div>
      </div>
    `;
  }

  // ---------- sparkline ----------
  function renderSpark(container, arr) {
    if (!container) return;
    container.innerHTML = '';
    const vals = arr.slice(-12);
    const pad = 12 - vals.length;
    const max = Math.max(1, ...vals);
    for (let i = 0; i < pad; i++) {
      const b = document.createElement('div');
      b.className = 'vis-spark__bar vis-spark__bar--empty';
      b.style.height = '8%';
      container.appendChild(b);
    }
    for (const v of vals) {
      const b = document.createElement('div');
      b.className = 'vis-spark__bar';
      b.style.height = Math.max(8, Math.round((v / max) * 100)) + '%';
      container.appendChild(b);
    }
  }

  // ---------- live feed ----------
  function clearFeedEmpty() {
    const e = els.feed.querySelector('.vis-empty');
    if (e) e.remove();
  }
  function addFeedRow({ ts, tagCls, tagLabel, text, meta }) {
    if (!inited) return;
    clearFeedEmpty();
    const row = document.createElement('div');
    row.className = 'vis-row';
    const t = document.createElement('span');
    t.className = 'vis-row__time';
    t.textContent = fmtClock(ts);
    const tag = document.createElement('span');
    tag.className = 'tag-chip vis-tag vis-tag--' + tagCls;
    tag.textContent = tagLabel;
    const txt = document.createElement('span');
    txt.className = 'vis-row__text';
    txt.textContent = text;
    const m = document.createElement('span');
    m.className = 'vis-row__meta';
    m.textContent = meta || '';
    row.append(t, tag, txt, m);
    els.feed.appendChild(row);
    while (els.feed.children.length > 300) els.feed.removeChild(els.feed.firstChild);
    if (state.feedAutoScroll) els.feed.scrollTop = els.feed.scrollHeight;
  }
  function renderFeedEmpty() {
    if (els.feed.children.length) return;
    const p = document.createElement('div');
    p.className = 'vis-empty';
    p.textContent = 'Nothing yet — run something on the Main tab and this fills up.';
    els.feed.appendChild(p);
  }
  async function seedFeed() {
    if (state.seeded) return;
    state.seeded = true;
    try {
      const events = await window.agentic.historyEvents();
      for (const e of events || []) {
        if (e.kind === 'tool') {
          const t = tagForTool(e.name, e.detail);
          const label = isPath(e.detail) ? basename(e.detail) : (e.detail || '');
          addFeedRow({ ts: e.ts, tagCls: t.cls, tagLabel: t.label, text: verbForTool(e.name) + (label ? ' · ' + label : ''), meta: '' });
        } else if (e.kind === 'turn') {
          addFeedRow({ ts: e.ts, tagCls: 'model', tagLabel: 'MODEL', text: prettyModel(e.model) + ' turn done', meta: e.tokens ? fmtK(e.tokens) + ' tok' : '' });
        } else if (e.kind === 'task-run') {
          addFeedRow({ ts: e.ts, tagCls: 'agent', tagLabel: 'TASK', text: (e.name || 'scheduled task') + (e.ok === false ? ' failed' : ' done'), meta: e.tokens ? fmtK(e.tokens) + ' tok' : '' });
        } else if (e.kind === 'error') {
          addFeedRow({ ts: e.ts, tagCls: 'error', tagLabel: 'ERROR', text: e.message || 'error', meta: '' });
        }
      }
    } catch { /* best effort */ }
    renderFeedEmpty();
  }

  // ---------- stat tiles ----------
  function ctxWindow() { return state.contextWindows[state.activeModel] || 200000; }
  function currentCtxPct() {
    if (!state.lastCtxUsage) return null;
    const used = (state.lastCtxUsage.input_tokens || 0)
      + (state.lastCtxUsage.cache_read_input_tokens || 0)
      + (state.lastCtxUsage.cache_creation_input_tokens || 0);
    return Math.min(100, (used / ctxWindow()) * 100);
  }
  function updateTokensTile() {
    if (!inited) return;
    els.tokensBig.textContent = state.totalTokens.toLocaleString();
    renderSpark(els.tokensSpark, state.tokensPerTurn);
  }
  function updateContextTile() {
    if (!inited) return;
    const pct = currentCtxPct();
    els.contextBig.textContent = (pct == null ? '--' : Math.round(pct)) + '%';
    els.contextCaption.textContent = '/ ' + fmtK(ctxWindow()) + ' window';
    renderSpark(els.contextSpark, state.ctxPctHistory);
    updateCtxCard();
  }
  function updateCostTile() {
    if (!inited) return;
    els.costBig.textContent = fmtUsd(state.sessionCost);
    els.costCaption.textContent = 'today ' + fmtUsd(state.lastSummary ? state.lastSummary.today : 0);
    renderSpark(els.costSpark, state.costPerTurn);
  }
  function updateToolsTile() {
    if (!inited) return;
    els.toolsBig.textContent = String(state.toolsUsed.size);
    els.toolsCaption.textContent = state.lastTools.slice(-3).join(' · ') || 'no tools yet';
    renderSpark(els.toolsSpark, state.toolCallsPerTurn);
  }

  // ---------- context breakdown card ----------
  function updateCtxCard() {
    if (!inited) return;
    const u = state.lastCtxUsage;
    const win = ctxWindow();
    const fresh = u ? (u.input_tokens || 0) : 0;
    const cread = u ? (u.cache_read_input_tokens || 0) : 0;
    const cwrite = u ? (u.cache_creation_input_tokens || 0) : 0;
    const used = fresh + cread + cwrite;
    const remainder = Math.max(0, win - used);
    const total = Math.max(1, win);
    const pctOf = (v) => Math.max(0, Math.min(100, (v / total) * 100));
    els.ctxFresh.style.width = pctOf(fresh) + '%';
    els.ctxRead.style.width = pctOf(cread) + '%';
    els.ctxWrite.style.width = pctOf(cwrite) + '%';
    els.ctxRest.style.width = pctOf(remainder) + '%';
    els.ctxBig2.textContent = (u ? Math.round((used / total) * 100) : 0) + '%';
    els.ctxLegend.innerHTML = '';
    const rows = [
      ['fresh', 'Fresh input', fresh],
      ['read', 'Cache read', cread],
      ['write', 'Cache write', cwrite],
      ['rest', 'Remaining', remainder],
    ];
    for (const [cls, label, v] of rows) {
      const row = document.createElement('div');
      row.className = 'vis-legend-row';
      const sw = document.createElement('span');
      sw.className = 'vis-swatch vis-swatch--' + cls;
      const lab = document.createElement('span');
      lab.className = 'vis-legend-label';
      lab.textContent = label;
      const val = document.createElement('span');
      val.className = 'vis-legend-val';
      val.textContent = Math.round(pctOf(v)) + '%';
      row.append(sw, lab, val);
      els.ctxLegend.appendChild(row);
    }
  }

  // ---------- spend card ----------
  function renderSpend(summary) {
    if (!inited) return;
    state.lastSummary = summary || null;
    els.spendSession.textContent = fmtUsd(state.sessionCost);
    els.spendToday.textContent = fmtUsd(summary && summary.today);
    els.spendWeek.textContent = fmtUsd(summary && summary.week);
    els.spendMonth.textContent = fmtUsd(summary && summary.month);
    els.modelBars.innerHTML = '';
    const byModel = (summary && summary.byModel) || {};
    const entries = Object.entries(byModel).sort((a, b) => b[1].costUsd - a[1].costUsd);
    if (!entries.length) {
      const p = document.createElement('div');
      p.className = 'vis-empty vis-empty--small';
      p.textContent = 'No spend recorded yet.';
      els.modelBars.appendChild(p);
    } else {
      const max = Math.max(...entries.map((e) => e[1].costUsd), 0.01);
      for (const [model, mu] of entries) {
        const row = document.createElement('div');
        row.className = 'vis-modelrow';
        const name = document.createElement('span');
        name.className = 'vis-modelrow__name';
        name.textContent = prettyModel(model);
        const track = document.createElement('div');
        track.className = 'vis-modelrow__track';
        const fill = document.createElement('div');
        fill.className = 'vis-modelrow__fill ' + modelColorClass(model);
        fill.style.width = Math.max(3, Math.round((mu.costUsd / max) * 100)) + '%';
        track.appendChild(fill);
        const val = document.createElement('span');
        val.className = 'vis-modelrow__val';
        val.textContent = fmtUsd(mu.costUsd);
        row.append(name, track, val);
        els.modelBars.appendChild(row);
      }
    }
    els.projected.textContent = 'Projected month ~' + fmtUsd(summary && summary.projectedMonth);
  }

  // ---------- recent runs (live) ----------
  function renderRuns(sessions) {
    if (!inited) return;
    els.runs.innerHTML = '';
    const items = [{
      dot: 'blue',
      title: 'Current session',
      when: 'now',
      duration: durationStr(state.sessionStartedAt, Date.now()),
      tokens: state.totalTokens,
      cost: state.sessionCost,
    }];
    for (const s of (sessions || []).slice(0, 4)) {
      if (s.kind === 'task') {
        items.push({
          dot: s.ok === false ? 'red' : 'green',
          title: s.title || 'Scheduled task',
          when: relTime(s.startedAt),
          duration: '—',
          tokens: s.tokens || 0,
          cost: s.costUsd || 0,
        });
      } else {
        items.push({
          dot: 'green',
          title: s.cwd ? basename(s.cwd) : 'Session',
          when: relTime(s.startedAt),
          duration: durationStr(s.startedAt, s.endedAt),
          tokens: s.tokens || 0,
          cost: s.costUsd || 0,
        });
      }
    }
    for (const it of items) {
      const card = document.createElement('div');
      card.className = 'vis-runcard';
      card.title = 'replay coming soon';
      const head = document.createElement('div');
      head.className = 'vis-runcard__head';
      const dot = document.createElement('span');
      dot.className = 'vis-rundot vis-rundot--' + it.dot;
      const title = document.createElement('span');
      title.className = 'vis-runcard__title';
      title.textContent = it.title;
      head.append(dot, title);
      const meta = document.createElement('div');
      meta.className = 'vis-runcard__meta';
      meta.textContent = it.when + (it.duration !== '—' ? ' · ' + it.duration : '');
      const foot = document.createElement('div');
      foot.className = 'vis-runcard__foot';
      const tok = document.createElement('span');
      tok.textContent = fmtK(it.tokens);
      const cost = document.createElement('span');
      cost.textContent = fmtUsd(it.cost);
      foot.append(tok, cost);
      card.append(head, meta, foot);
      els.runs.appendChild(card);
    }
  }

  // ---------- history table ----------
  function renderHistoryTable(sessions) {
    if (!inited) return;
    els.historyTable.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'vis-histrow vis-histrow--head';
    ['WHEN', 'TYPE', 'TITLE', 'TURNS', 'TOKENS', 'COST', 'STATUS'].forEach((h) => {
      const c = document.createElement('span');
      c.className = 'mono-label';
      c.textContent = h;
      head.appendChild(c);
    });
    els.historyTable.appendChild(head);
    if (!sessions || !sessions.length) {
      const p = document.createElement('div');
      p.className = 'vis-empty';
      p.textContent = 'No history yet — run something on the Main tab or a scheduled task.';
      els.historyTable.appendChild(p);
      return;
    }
    for (const s of sessions) {
      const row = document.createElement('div');
      row.className = 'vis-histrow';
      const when = document.createElement('span');
      when.className = 'vis-histrow__cell';
      when.textContent = relTime(s.startedAt);
      const type = document.createElement('span');
      type.className = 'tag-chip vis-tag vis-tag--' + (s.kind === 'task' ? 'agent' : 'model');
      type.textContent = (s.kind || 'session').toUpperCase();
      const title = document.createElement('span');
      title.className = 'vis-histrow__cell vis-histrow__title';
      title.textContent = s.kind === 'task' ? (s.title || 'task') : (s.cwd ? basename(s.cwd) : 'session');
      const turns = document.createElement('span');
      turns.className = 'vis-histrow__cell vis-histrow__num';
      turns.textContent = s.turns != null ? String(s.turns) : '—';
      const tokens = document.createElement('span');
      tokens.className = 'vis-histrow__cell vis-histrow__num';
      tokens.textContent = fmtK(s.tokens || 0);
      const cost = document.createElement('span');
      cost.className = 'vis-histrow__cell vis-histrow__num';
      cost.textContent = fmtUsd(s.costUsd || 0);
      const ok = s.kind === 'task' ? s.ok !== false : true;
      const status = document.createElement('span');
      status.className = 'vis-histrow__status ' + (ok ? 'vis-histrow__status--ok' : 'vis-histrow__status--fail');
      status.textContent = ok ? 'ok' : 'fail';
      row.append(when, type, title, turns, tokens, cost, status);
      els.historyTable.appendChild(row);
    }
  }

  // ---------- files touched ----------
  function recordFile(action, detail) {
    if (!isPath(detail)) return;
    state.filesTouched = state.filesTouched.filter((f) => f.path !== detail);
    state.filesTouched.unshift({ path: detail, action, ts: Date.now() });
    if (state.filesTouched.length > 12) state.filesTouched.length = 12;
    renderFiles();
  }
  function renderFiles() {
    if (!inited) return;
    els.files.innerHTML = '';
    els.filesToday.textContent = state.filesTouched.length + ' today';
    if (!state.filesTouched.length) {
      const p = document.createElement('div');
      p.className = 'vis-empty vis-empty--small';
      p.textContent = 'No files touched yet.';
      els.files.appendChild(p);
      return;
    }
    for (const f of state.filesTouched) {
      const row = document.createElement('div');
      row.className = 'vis-filerow';
      const badge = document.createElement('span');
      badge.className = 'tag-chip vis-tag vis-tag--' + (f.action === 'Edit' || f.action === 'Write' ? 'edit' : 'tool');
      badge.textContent = f.action.toUpperCase();
      const path = document.createElement('span');
      path.className = 'vis-filerow__path';
      const base = document.createElement('span');
      base.className = 'vis-filerow__base';
      base.textContent = basename(f.path);
      const dir = document.createElement('span');
      dir.className = 'vis-filerow__dir';
      dir.textContent = dirname(f.path);
      path.append(base, dir);
      const time = document.createElement('span');
      time.className = 'vis-filerow__time';
      time.textContent = fmtClock(f.ts).slice(0, 5);
      row.append(badge, path, time);
      els.files.appendChild(row);
    }
  }

  // ---------- rate limit ----------
  function renderRateLimit(info) {
    if (!inited) return;
    if (!info) { els.rateCard.classList.add('vis-hidden'); return; }
    els.rateCard.classList.remove('vis-hidden');
    els.rateCard.innerHTML = '';
    const label = document.createElement('div');
    label.className = 'mono-label';
    label.textContent = 'RATE LIMIT · ' + (info.rateLimitType || 'five_hour') + ' window';
    const val = document.createElement('div');
    val.className = 'vis-ratecard__val';
    const resets = new Date((info.resetsAt || 0) * 1000);
    val.textContent = 'resets ' + String(resets.getHours()).padStart(2, '0') + ':' + String(resets.getMinutes()).padStart(2, '0');
    els.rateCard.append(label, val);
  }

  // ---------- mode toggle ----------
  function setMode(mode) {
    state.mode = mode;
    els.modeButtons.forEach((b) => b.classList.toggle('subtab--active', b.dataset.mode === mode));
    els.liveView.classList.toggle('vis-hidden', mode !== 'live');
    els.historyView.classList.toggle('vis-hidden', mode !== 'history');
    if (mode === 'history') renderHistoryTable(state.lastSessions);
  }

  // ---------- refresh ----------
  async function refresh() {
    try {
      const [summary, sessions] = await Promise.all([
        window.agentic.historySummary(),
        window.agentic.historySessions(),
      ]);
      renderSpend(summary);
      state.lastSessions = sessions;
      renderRuns(sessions);
      if (state.mode === 'history') renderHistoryTable(sessions);
      updateCostTile();
    } catch { /* best effort — leave previous render in place */ }
    state.lastRefreshTs = Date.now();
    updateUpdatedLabel();
  }
  function updateUpdatedLabel() {
    if (!inited) return;
    const secs = Math.round((Date.now() - state.lastRefreshTs) / 1000);
    els.updated.textContent = secs < 3 ? 'updated just now'
      : secs < 60 ? 'updated ' + secs + 's ago'
      : 'updated ' + Math.round(secs / 60) + 'm ago';
  }

  // ---------- live bus wiring (registered once, independent of page visits) ----------
  window.bus.on('page', (name) => { state.pageActive = (name === 'visibility'); });

  window.bus.on('claude', (ev) => {
    switch (ev.kind) {
      case 'init':
        state.activeModel = ev.model;
        break;
      case 'context': {
        state.lastCtxUsage = ev.usage;
        const pct = currentCtxPct();
        if (pct != null) pushCap(state.ctxPctHistory, Math.round(pct));
        updateContextTile();
        addFeedRow({
          ts: Date.now(), tagCls: 'model', tagLabel: 'MODEL',
          text: prettyModel(ev.model) + ' tool selection',
          meta: fmtK(ev.usage && ev.usage.input_tokens) + ' tok',
        });
        break;
      }
      case 'tool-use': {
        const t = tagForTool(ev.name, ev.detail);
        const label = isPath(ev.detail) ? basename(ev.detail) : (ev.detail || '');
        addFeedRow({ ts: Date.now(), tagCls: t.cls, tagLabel: t.label, text: verbForTool(ev.name) + (label ? ' · ' + label : ''), meta: '' });
        state.toolsUsed.add(ev.name);
        state.lastTools.push(ev.name);
        if (state.lastTools.length > 3) state.lastTools.shift();
        state.toolCallsThisTurn++;
        recordFile(ev.name, ev.detail);
        updateToolsTile();
        break;
      }
      case 'subagent-start':
        addFeedRow({ ts: Date.now(), tagCls: 'agent', tagLabel: 'AGENT', text: 'subagent: ' + ev.label, meta: '' });
        break;
      case 'result': {
        const turnTok = (ev.usage && ev.usage.input_tokens || 0) + (ev.usage && ev.usage.output_tokens || 0);
        state.totalTokens += turnTok;
        pushCap(state.tokensPerTurn, turnTok);
        state.sessionCost += ev.costUsd || 0;
        pushCap(state.costPerTurn, ev.costUsd || 0);
        pushCap(state.toolCallsPerTurn, state.toolCallsThisTurn);
        state.toolCallsThisTurn = 0;
        if (ev.modelUsage) {
          for (const [model, mu] of Object.entries(ev.modelUsage)) {
            if (mu && mu.contextWindow) state.contextWindows[model] = mu.contextWindow;
          }
        }
        addFeedRow({ ts: Date.now(), tagCls: 'model', tagLabel: 'MODEL', text: prettyModel(state.activeModel) + ' turn done', meta: fmtK(turnTok) + ' tok' });
        updateTokensTile();
        updateContextTile();
        updateCostTile();
        updateToolsTile();
        break;
      }
      case 'error':
        addFeedRow({ ts: Date.now(), tagCls: 'error', tagLabel: 'ERROR', text: ev.message || 'error', meta: '' });
        break;
      case 'rate-limit':
        state.rateLimit = ev.info;
        renderRateLimit(ev.info);
        break;
      default:
        break; // 'busy' / 'done' / 'text' / 'tool-result' / 'session-reset' — no feed row (too noisy / no signal)
    }
  });

  window.bus.on('tasks', () => { if (state.pageActive) refresh(); });

  setInterval(() => { if (state.pageActive) updateUpdatedLabel(); }, 1000);
  setInterval(() => { if (state.pageActive) refresh(); }, 60000);

  // ---------- page module ----------
  window.registerPage('visibility', {
    init(el) {
      el.innerHTML = buildMarkup();
      const $ = (id) => el.querySelector('#' + id);
      els.updated = $('visUpdated');
      els.modeButtons = Array.from(el.querySelectorAll('.vis-modetoggle .subtab'));
      els.liveView = $('visLiveView');
      els.historyView = $('visHistoryView');
      els.feed = $('visFeed');
      els.runs = $('visRuns');
      els.historyTable = $('visHistoryTable');
      els.tokensBig = $('visTokensBig');
      els.tokensSpark = $('visTokensSpark');
      els.contextBig = $('visContextBig');
      els.contextCaption = $('visContextCaption');
      els.contextSpark = $('visContextSpark');
      els.costBig = $('visCostBig');
      els.costCaption = $('visCostCaption');
      els.costSpark = $('visCostSpark');
      els.toolsBig = $('visToolsBig');
      els.toolsCaption = $('visToolsCaption');
      els.toolsSpark = $('visToolsSpark');
      els.ctxBig2 = $('visCtxBig2');
      els.ctxFresh = $('visCtxFresh');
      els.ctxRead = $('visCtxRead');
      els.ctxWrite = $('visCtxWrite');
      els.ctxRest = $('visCtxRest');
      els.ctxLegend = $('visCtxLegend');
      els.spendSession = $('visSpendSession');
      els.spendToday = $('visSpendToday');
      els.spendWeek = $('visSpendWeek');
      els.spendMonth = $('visSpendMonth');
      els.modelBars = $('visModelBars');
      els.projected = $('visProjected');
      els.files = $('visFiles');
      els.filesToday = $('visFilesToday');
      els.rateCard = $('visRateCard');

      els.modeButtons.forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
      els.feed.addEventListener('scroll', () => {
        const atBottom = els.feed.scrollTop + els.feed.clientHeight >= els.feed.scrollHeight - 24;
        state.feedAutoScroll = atBottom;
      });

      inited = true;

      // paint whatever accumulated in state before this page was first opened
      updateTokensTile();
      updateContextTile();
      updateCostTile();
      updateToolsTile();
      renderFiles();
      renderRateLimit(state.rateLimit);
      seedFeed();
      refresh();
    },
    show() {
      state.pageActive = true;
      refresh();
    },
  });
})();
