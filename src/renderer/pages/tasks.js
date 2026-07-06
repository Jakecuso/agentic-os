// Tasks page — automation cockpit: board/list of scheduled Claude Code runs.
(function () {
  'use strict';

  const api = window.agentic || {};
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const LANES = [
    { key: 'scheduled', name: 'Scheduled', dot: 'blue' },
    { key: 'queued', name: 'Queued', dot: 'gray' },
    { key: 'running', name: 'Running', dot: 'accent' },
    { key: 'done', name: 'Done', dot: 'green' },
    { key: 'failed', name: 'Needs attention', dot: 'red' },
  ];
  const CHIP_BY_STATUS = { scheduled: 'sched', queued: 'muted', running: 'run', done: 'ok', failed: 'fail', new: 'muted' };

  // ---------- state ----------
  let root = null, mainEl = null, detailEl = null, upnextEl = null;
  let tasks = [];
  let view = 'board';                 // 'board' | 'list'
  let sel = null;                     // null | {mode:'new'} | {mode:'edit', id}
  let draftSched = null;              // schedule editor working copy
  let defaultCwd = '';
  let upNext = null;
  let timer = null;
  let debounceT = null;
  let pageActive = false;
  let dirtyWhileHidden = false;
  let confirmDelete = false;
  let saving = false;

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = (n) => String(n).padStart(2, '0');
  const clock = (ts) => { const d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const fmtDate = (ts) => { const d = new Date(ts); return MON[d.getMonth()] + ' ' + d.getDate() + ' ' + clock(ts); };
  const basename = (p) => { const parts = String(p || '').replace(/\/+$/, '').split('/'); return parts[parts.length - 1] || '/'; };
  const oneLine = (s, max) => {
    const t = String(s || '').replace(/\s+/g, ' ').trim();
    return max && t.length > max ? t.slice(0, max - 1) + '…' : t;
  };
  const fmtTok = (n) => { n = Number(n) || 0; return n >= 1000 ? (n / 1000).toFixed(1) + 'k' : String(n); };
  const fmtCost = (c) => '$' + (Number(c) || 0).toFixed(2);

  function rel(ts) {
    if (!ts) return '—';
    const diff = ts - Date.now();
    const past = diff < 0;
    const a = Math.abs(diff);
    if (a < 60000) return past ? 'just now' : 'in <1m';
    const m = Math.floor(a / 60000), h = Math.floor(m / 60), d = Math.floor(h / 24);
    let s;
    if (h < 1) s = m + 'm';
    else if (d < 1) s = h + 'h ' + (m % 60) + 'm';
    else s = d + 'd ' + (h % 24) + 'h';
    return past ? s + ' ago' : 'in ' + s;
  }

  const lastRun = (t) => (t.runs && t.runs.length ? t.runs[0] : null);
  const lastTs = (t) => { const r = lastRun(t); return r ? (r.endedAt || r.startedAt || 0) : (t.createdAt || 0); };

  function schedText(s) {
    s = s || { type: 'now' };
    if (s.type === 'recurring') {
      if (s.preset === 'hourly') return 'Hourly';
      if (s.preset === 'weekly') return DOW[s.dow == null ? 1 : s.dow] + ' ' + (s.time || '07:00');
      if (s.preset === 'custom') return 'Every ' + (s.everyMinutes || '?') + 'm';
      return 'Daily ' + (s.time || '07:00');
    }
    if (s.type === 'at') return s.when ? fmtDate(s.when) : 'At time';
    return 'Run now';
  }

  // schedule chip for a card: {cls, txt}
  function schedChip(t) {
    if (t.status === 'running') return { cls: 'run', txt: '▸ Running' };
    if (t.status === 'done') {
      const r = lastRun(t);
      return { cls: 'ok', txt: '✓ Ran' + (r && (r.endedAt || r.startedAt) ? ' ' + clock(r.endedAt || r.startedAt) : '') };
    }
    if (t.status === 'failed') return { cls: 'fail', txt: '✗ failed' };
    const s = t.schedule || { type: 'now' };
    if (s.type === 'recurring') return { cls: 'sched', txt: '↻ ' + schedText(s) };
    if (s.type === 'at') return { cls: 'sched', txt: '◷ ' + (s.when ? fmtDate(s.when) : 'at time') };
    return { cls: 'now', txt: '▸ Run now' };
  }

  function cronFor(s) {
    const parts = String(s.time || '07:00').split(':');
    const h = Number(parts[0]) || 0, m = Number(parts[1]) || 0;
    if (s.preset === 'hourly') return '0 * * * *';
    if (s.preset === 'weekly') return m + ' ' + h + ' * * ' + (s.dow == null ? 1 : s.dow);
    if (s.preset === 'custom') return '*/' + (s.everyMinutes || 30) + ' * * * *';
    return m + ' ' + h + ' * * *';
  }

  function toLocalDT(ts) {
    const d = new Date(ts);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function normalizeSched(s) {
    s = s || { type: 'now' };
    return {
      type: s.type || 'now',
      when: (s.type === 'at' && s.when) ? s.when : Date.now() + 3600000,
      preset: s.preset || 'daily',
      time: s.time || '07:00',
      dow: s.dow == null ? 1 : s.dow,
      everyMinutes: s.everyMinutes || 30,
    };
  }

  function buildSchedule() {
    const d = draftSched;
    if (d.type === 'at') return { type: 'at', when: d.when };
    if (d.type === 'recurring') {
      const out = { type: 'recurring', preset: d.preset, time: d.time };
      if (d.preset === 'weekly') out.dow = d.dow;
      if (d.preset === 'custom') out.everyMinutes = d.everyMinutes;
      return out;
    }
    return { type: 'now' };
  }

  const autogrow = (ta) => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight + 2, 260) + 'px'; };
  const q = (s) => detailEl.querySelector(s);

  // ---------- data ----------
  async function reload() {
    try { const list = await api.tasksList(); if (Array.isArray(list)) tasks = list; } catch (e) { console.error('tasksList failed', e); }
    afterTasksChanged();
  }

  function afterTasksChanged() {
    if (!pageActive) { dirtyWhileHidden = true; return; }
    renderMain();
    refreshUpNext();
    if (sel && sel.mode === 'edit') {
      const t = tasks.find((x) => x.id === sel.id);
      if (t) updateDetailLive(t);
      else closeDetail();
    }
  }

  async function refreshUpNext() {
    try { upNext = await api.tasksUpNext(); } catch (e) { upNext = null; }
    renderUpNext();
  }

  // ---------- render: up next ----------
  function renderUpNext() {
    if (!upnextEl) return;
    if (!upNext) { upnextEl.hidden = true; return; }
    upnextEl.hidden = false;
    upnextEl.querySelector('.tasks-upnext__title').textContent = oneLine(upNext.title || 'Untitled task', 44);
    upnextEl.querySelector('.tasks-upnext__eta').textContent = upNext.nextRunAt ? rel(upNext.nextRunAt) : '';
  }

  // ---------- render: main ----------
  function renderMain() {
    if (!mainEl) return;
    mainEl.className = 'tasks-main tasks-main--' + view;
    if (!tasks.length) { renderEmpty(); return; }
    if (view === 'list') renderList();
    else renderBoard();
  }

  function renderEmpty() {
    mainEl.innerHTML =
      '<div class="tasks-empty">' +
      '<div class="card tasks-empty__card">' +
      '<div class="tasks-empty__glyph">◷</div>' +
      '<div class="tasks-empty__title">No tasks yet</div>' +
      '<div class="tasks-empty__sub">Schedule work once and let it run.</div>' +
      '<button class="btn btn--primary" data-action="new">+ New task</button>' +
      '</div></div>';
  }

  function cardHTML(t) {
    const chip = schedChip(t);
    const selCls = (sel && sel.mode === 'edit' && sel.id === t.id) ? ' tasks-card--selected' : '';
    const failCls = t.status === 'failed' ? ' tasks-card--failed' : '';
    const meta = [
      '<span class="tag-chip">/' + esc(basename(t.cwd)) + '</span>',
      '<span class="tag-chip">' + esc(t.model || 'auto') + '</span>',
    ];
    if (t.subagents) meta.push('<span class="tag-chip tasks-chip-agents">+agents</span>');

    let extra = '';
    const r = lastRun(t);
    if (t.status === 'running') {
      extra = '<div class="tasks-progress"></div>' +
        '<div class="tasks-card__tok">' + (r ? fmtTok(r.tokens) + ' tok' : 'starting…') + '</div>';
    } else if (t.status === 'done' && r) {
      extra = '<div class="tasks-card__sum">+' + fmtTok(r.tokens) + ' tok · ' + fmtCost(r.costUsd) + '</div>';
    } else if (t.status === 'failed') {
      extra = '<div class="tasks-card__err">' + esc(oneLine(t.lastError, 90) || 'run failed') + '</div>' +
        '<div class="tasks-card__actions"><button class="btn btn--small tasks-retry" data-action="retry" data-id="' + esc(t.id) + '">↻ Retry</button></div>';
    }

    return '<article class="tasks-card' + failCls + selCls + '" data-id="' + esc(t.id) + '">' +
      '<div class="tasks-card__top"><span class="tasks-chip tasks-chip--' + chip.cls + '">' + esc(chip.txt) + '</span></div>' +
      '<div class="tasks-card__title">' + esc(t.title || 'Untitled task') + '</div>' +
      '<div class="tasks-card__preview">' + esc(oneLine(t.prompt, 120) || '—') + '</div>' +
      '<div class="tasks-card__meta">' + meta.join('') + '</div>' +
      extra +
      '</article>';
  }

  function laneSort(key, arr) {
    const a = arr.slice();
    if (key === 'scheduled') return a.sort((x, y) => (x.nextRunAt || 9e15) - (y.nextRunAt || 9e15));
    if (key === 'done' || key === 'failed') return a.sort((x, y) => lastTs(y) - lastTs(x));
    return a.sort((x, y) => (x.createdAt || 0) - (y.createdAt || 0));
  }

  function renderBoard() {
    // preserve scroll positions across re-renders
    const scrolls = {};
    mainEl.querySelectorAll('.tasks-lane').forEach((l) => {
      const c = l.querySelector('.tasks-lane__cards');
      if (c) scrolls[l.dataset.lane] = c.scrollTop;
    });
    const wrap = mainEl.querySelector('.tasks-boardwrap');
    const sl = wrap ? wrap.scrollLeft : 0;

    mainEl.innerHTML = '<div class="tasks-boardwrap"><div class="tasks-board">' +
      LANES.map((l) => {
        const items = laneSort(l.key, tasks.filter((t) => t.status === l.key));
        return '<div class="tasks-lane" data-lane="' + l.key + '">' +
          '<div class="tasks-lane__head">' +
          '<span class="tasks-lane__dot tasks-lane__dot--' + l.dot + '"></span>' +
          '<span class="tasks-lane__name">' + l.name + '</span>' +
          '<span class="tasks-lane__count">' + items.length + '</span>' +
          '</div>' +
          '<div class="tasks-lane__cards">' + (items.map(cardHTML).join('') || '<div class="tasks-lane__empty">—</div>') + '</div>' +
          '</div>';
      }).join('') +
      '</div></div>';

    const nwrap = mainEl.querySelector('.tasks-boardwrap');
    if (nwrap) nwrap.scrollLeft = sl;
    mainEl.querySelectorAll('.tasks-lane').forEach((l) => {
      const c = l.querySelector('.tasks-lane__cards');
      if (c && scrolls[l.dataset.lane]) c.scrollTop = scrolls[l.dataset.lane];
    });
  }

  function renderList() {
    const old = mainEl.querySelector('.tasks-listwrap');
    const st = old ? old.scrollTop : 0;
    const order = ['running', 'queued', 'scheduled', 'failed', 'done'];
    const sorted = tasks.slice().sort((a, b) => {
      const d = order.indexOf(a.status) - order.indexOf(b.status);
      return d !== 0 ? d : (a.nextRunAt || lastTs(a)) - (b.nextRunAt || lastTs(b));
    });
    const rows = sorted.map((t) => {
      const r = lastRun(t);
      const lastRes = r
        ? (r.ok
          ? '<span class="tasks-run__res--ok">ok ' + fmtTok(r.tokens) + '</span>'
          : '<span class="tasks-run__res--fail">failed</span>')
        : '<span class="tasks-dim">—</span>';
      return '<tr data-id="' + esc(t.id) + '">' +
        '<td class="tasks-td-title">' + esc(t.title || 'Untitled task') + '</td>' +
        '<td class="tasks-td-mono">' + esc(schedText(t.schedule)) + '</td>' +
        '<td><span class="tasks-chip tasks-chip--' + (CHIP_BY_STATUS[t.status] || 'muted') + '">' + esc(t.status) + '</span></td>' +
        '<td class="tasks-td-mono">' + (t.nextRunAt ? esc(rel(t.nextRunAt)) : '—') + '</td>' +
        '<td class="tasks-td-mono">' + lastRes + '</td>' +
        '<td class="tasks-td-mono">' + (r ? fmtTok(r.tokens) : '—') + '</td>' +
        '</tr>';
    }).join('');
    mainEl.innerHTML = '<div class="tasks-listwrap"><table class="tasks-table">' +
      '<thead><tr><th>Task</th><th>Schedule</th><th>Status</th><th>Next run</th><th>Last run</th><th>Tokens</th></tr></thead>' +
      '<tbody>' + rows + '</tbody></table></div>';
    const nw = mainEl.querySelector('.tasks-listwrap');
    if (nw) nw.scrollTop = st;
  }

  // ---------- detail panel ----------
  function openNew() {
    sel = { mode: 'new' };
    confirmDelete = false;
    draftSched = normalizeSched({ type: 'now' });
    renderDetail({ title: '', prompt: '', cwd: defaultCwd, model: null, subagents: false, schedule: { type: 'now' }, status: 'new', runs: [] });
    renderMain();
    const ti = q('.tasks-d-title');
    if (ti) ti.focus();
  }

  function openDetail(id) {
    const t = tasks.find((x) => x.id === id);
    if (!t) return;
    sel = { mode: 'edit', id: id };
    confirmDelete = false;
    draftSched = normalizeSched(t.schedule);
    renderDetail(t);
    renderMain();
  }

  function closeDetail() {
    sel = null;
    confirmDelete = false;
    detailEl.hidden = true;
    detailEl.innerHTML = '';
    if (pageActive) renderMain();
  }

  function renderDetail(t) {
    const isNew = !t.id;
    detailEl.hidden = false;
    detailEl.innerHTML =
      '<div class="tasks-detail__head">' +
      '<span class="mono-label">TASK DETAIL</span>' +
      '<span class="tasks-chip tasks-detail__status"></span>' +
      '<button class="tasks-detail__x" data-action="close" aria-label="Close" title="Close">×</button>' +
      '</div>' +
      '<div class="tasks-detail__body">' +
      '<input class="input tasks-d-title" placeholder="Task title">' +
      '<div class="mono-label tasks-field-label">PROMPT</div>' +
      '<textarea class="input tasks-d-prompt" placeholder="What should Claude do?" spellcheck="false"></textarea>' +
      '<div class="mono-label tasks-field-label">WORK DIR</div>' +
      '<input class="input tasks-d-cwd" placeholder="/absolute/path" spellcheck="false">' +
      '<div class="tasks-field-row">' +
      '<div class="tasks-field-col">' +
      '<div class="mono-label tasks-field-label">MODEL</div>' +
      '<select class="select tasks-d-model">' +
      '<option value="">Auto</option><option value="opus">Opus</option><option value="sonnet">Sonnet</option><option value="haiku">Haiku</option>' +
      '</select></div>' +
      '<div class="tasks-field-col tasks-field-col--switch">' +
      '<div class="mono-label tasks-field-label">SUBAGENTS</div>' +
      '<label class="switch"><input type="checkbox" class="tasks-d-sub"><span class="switch__track"></span></label>' +
      '</div></div>' +
      '<div class="mono-label tasks-field-label">SCHEDULE</div>' +
      '<div class="tasks-seg">' +
      '<button type="button" data-sched="now">Now</button>' +
      '<button type="button" data-sched="at">At time</button>' +
      '<button type="button" data-sched="recurring">Recurring</button>' +
      '<button type="button" disabled title="coming soon">Triggered</button>' +
      '</div>' +
      '<div class="tasks-sched-wrap"></div>' +
      '<div class="tasks-hist-sec"' + (isNew ? ' hidden' : '') + '>' +
      '<div class="tasks-hist-head"><span class="mono-label">RUN HISTORY</span><span class="tasks-hist-sub">last 5 runs</span></div>' +
      '<div class="tasks-runhist"></div>' +
      '</div>' +
      '</div>' +
      '<div class="tasks-detail__foot">' +
      '<button class="btn btn--primary" data-action="save">' + (isNew ? 'Create task' : 'Save') + '</button>' +
      (isNew ? '' :
        '<button class="btn" data-action="run">Run now</button>' +
        '<button class="btn" data-action="cancelrun" hidden>Cancel run</button>' +
        '<button class="btn btn--danger" data-action="delete">Delete</button>') +
      '<button class="btn" data-action="close">Close</button>' +
      '</div>';

    q('.tasks-d-title').value = t.title || '';
    q('.tasks-d-prompt').value = t.prompt || '';
    q('.tasks-d-cwd').value = t.cwd || defaultCwd || '';
    q('.tasks-d-model').value = t.model || '';
    q('.tasks-d-sub').checked = !!t.subagents;
    autogrow(q('.tasks-d-prompt'));
    renderSchedEditor();
    updateDetailLive(t);
  }

  // read-only bits that live-update while the panel is open (never touches form fields)
  function updateDetailLive(t) {
    const chip = detailEl.querySelector('.tasks-detail__status');
    if (chip) {
      const st = t.id ? t.status : 'new';
      chip.textContent = st;
      chip.className = 'tasks-chip tasks-detail__status tasks-chip--' + (CHIP_BY_STATUS[st] || 'muted');
    }
    const hist = detailEl.querySelector('.tasks-runhist');
    if (hist) {
      const runs = (t.runs || []).slice(0, 5);
      hist.innerHTML = runs.length
        ? runs.map((r) => {
          const d = new Date(r.startedAt || 0);
          return '<div class="tasks-run">' +
            '<span class="tasks-run__dot tasks-run__dot--' + (r.ok ? 'ok' : 'fail') + '"></span>' +
            '<span class="tasks-run__when">' + MON[d.getMonth()] + ' ' + d.getDate() + ' · ' + clock(r.startedAt || 0) + '</span>' +
            '<span class="tasks-run__res ' + (r.ok ? 'tasks-run__res--ok' : 'tasks-run__res--fail') + '">' +
            (r.ok ? 'ok ' + fmtTok(r.tokens) : 'failed') + '</span>' +
            '</div>';
        }).join('')
        : '<div class="tasks-run tasks-run--none">no runs yet</div>';
    }
    const cancelBtn = detailEl.querySelector('[data-action="cancelrun"]');
    if (cancelBtn) cancelBtn.hidden = !(t.status === 'running' || t.status === 'queued');
    const runBtn = detailEl.querySelector('[data-action="run"]');
    if (runBtn) runBtn.disabled = t.status === 'running';
  }

  function renderSchedEditor() {
    detailEl.querySelectorAll('.tasks-seg [data-sched]').forEach((b) => {
      b.classList.toggle('tasks-seg--active', b.dataset.sched === draftSched.type);
    });
    const wrap = detailEl.querySelector('.tasks-sched-wrap');
    if (!wrap) return;
    const d = draftSched;
    let html = '';
    if (d.type === 'now') {
      html = '<div class="tasks-sched-note">Queues immediately on save.</div>';
    } else if (d.type === 'at') {
      html = '<input type="datetime-local" class="input tasks-sched-input" data-field="when">';
    } else {
      const presets = ['hourly', 'daily', 'weekly', 'custom'];
      html = '<div class="tasks-presets">' +
        presets.map((p) => '<button type="button" data-preset="' + p + '" class="' +
          (d.preset === p ? 'tasks-preset--active' : '') + '">' + p[0].toUpperCase() + p.slice(1) + '</button>').join('') +
        '</div>';
      if (d.preset === 'daily' || d.preset === 'weekly') {
        html += '<div class="tasks-sched-row">' +
          (d.preset === 'weekly'
            ? '<span>Every</span><select class="select tasks-sched-dow" data-field="dow">' +
              DOW.map((n, i) => '<option value="' + i + '">' + n + '</option>').join('') + '</select><span>at</span>'
            : '<span>Every day at</span>') +
          '<input type="time" class="input tasks-sched-time" data-field="time">' +
          '</div>';
      } else if (d.preset === 'custom') {
        html += '<div class="tasks-sched-row"><span>Every</span>' +
          '<input type="number" min="1" step="1" class="input tasks-sched-num" data-field="every">' +
          '<span>minutes</span></div>';
      } else {
        html += '<div class="tasks-sched-note">Fires at the top of every hour.</div>';
      }
      html += '<div class="tasks-cron"><span class="tasks-cron__label">CRON</span>' +
        '<span class="tasks-cron__expr"></span><em>escape hatch (display)</em></div>';
    }
    wrap.innerHTML = html;

    const when = wrap.querySelector('[data-field="when"]');
    if (when) when.value = toLocalDT(d.when);
    const time = wrap.querySelector('[data-field="time"]');
    if (time) time.value = d.time;
    const dow = wrap.querySelector('[data-field="dow"]');
    if (dow) dow.value = String(d.dow);
    const every = wrap.querySelector('[data-field="every"]');
    if (every) every.value = String(d.everyMinutes);
    updateCron();
  }

  function updateCron() {
    const el = detailEl.querySelector('.tasks-cron__expr');
    if (el) el.textContent = cronFor(draftSched);
  }

  // ---------- actions ----------
  async function save() {
    if (!sel || saving) return;
    saving = true;
    const btn = detailEl.querySelector('[data-action="save"]');
    if (btn) btn.disabled = true;
    try {
      const data = {
        title: q('.tasks-d-title').value.trim() || 'Untitled task',
        prompt: q('.tasks-d-prompt').value,
        cwd: q('.tasks-d-cwd').value.trim() || defaultCwd,
        model: q('.tasks-d-model').value || null,
        subagents: q('.tasks-d-sub').checked,
        schedule: buildSchedule(),
      };
      const wasNew = sel.mode === 'new';
      if (wasNew) {
        const t = await api.tasksCreate(data);
        if (t && t.id) sel = { mode: 'edit', id: t.id };
      } else {
        await api.tasksUpdate(sel.id, data);
      }
      await reload();
      if (wasNew && sel && sel.mode === 'edit') {
        const t = tasks.find((x) => x.id === sel.id);
        if (t) renderDetail(t); // rebuild footer with edit-mode buttons
      }
    } catch (e) {
      console.error('save failed', e);
    } finally {
      saving = false;
      const b2 = detailEl.querySelector('[data-action="save"]');
      if (b2) b2.disabled = false;
    }
  }

  function onSchedInput(e) {
    const f = e.target.dataset && e.target.dataset.field;
    if (f === 'when') {
      const v = e.target.value;
      if (v) { const ms = new Date(v).getTime(); if (!isNaN(ms)) draftSched.when = ms; }
    } else if (f === 'time') {
      if (e.target.value) draftSched.time = e.target.value;
      updateCron();
    } else if (f === 'dow') {
      draftSched.dow = Number(e.target.value) || 0;
      updateCron();
    } else if (f === 'every') {
      draftSched.everyMinutes = Math.max(1, Math.round(Number(e.target.value) || 1));
      updateCron();
    } else if (e.target.classList && e.target.classList.contains('tasks-d-prompt')) {
      autogrow(e.target);
    }
  }

  async function onDetailClick(e) {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.sched) { draftSched.type = b.dataset.sched; renderSchedEditor(); return; }
    if (b.dataset.preset) { draftSched.preset = b.dataset.preset; renderSchedEditor(); return; }
    const a = b.dataset.action;
    if (!a) return;
    if (a === 'close') { closeDetail(); return; }
    if (a === 'save') { save(); return; }
    if (sel && sel.mode === 'edit') {
      if (a === 'run') { try { await api.tasksRunNow(sel.id); } catch (err) { console.error(err); } reload(); }
      else if (a === 'cancelrun') { try { await api.tasksCancel(sel.id); } catch (err) { console.error(err); } reload(); }
      else if (a === 'delete') {
        if (!confirmDelete) { confirmDelete = true; b.textContent = 'Confirm delete'; return; }
        const id = sel.id;
        closeDetail();
        try { await api.tasksDelete(id); } catch (err) { console.error(err); }
        reload();
      }
    }
  }

  function onMainClick(e) {
    const retry = e.target.closest('[data-action="retry"]');
    if (retry) {
      e.stopPropagation();
      Promise.resolve(api.tasksRunNow(retry.dataset.id)).catch((err) => console.error(err)).then(reload);
      return;
    }
    if (e.target.closest('[data-action="new"]')) { openNew(); return; }
    const item = e.target.closest('[data-id]');
    if (item) openDetail(item.dataset.id);
  }

  // ---------- timer / bus ----------
  function startTimer() {
    if (timer) return;
    timer = setInterval(() => { renderMain(); refreshUpNext(); }, 30000);
  }
  function stopTimer() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  // ---------- init ----------
  function init(el) {
    root = el;
    el.classList.add('tasks-page');
    el.innerHTML =
      '<div class="tasks-top">' +
      '<div class="subtabs tasks-viewtabs">' +
      '<button class="subtab subtab--active" data-view="board">Board</button>' +
      '<button class="subtab" data-view="list">List</button>' +
      '<button class="subtab tasks-subtab--off" data-view="calendar" disabled title="Coming soon">Calendar</button>' +
      '</div>' +
      '<div class="tasks-top__spacer"></div>' +
      '<div class="tasks-upnext" hidden>' +
      '<span class="tasks-upnext__label">UP NEXT</span>' +
      '<span class="tasks-upnext__title"></span>' +
      '<span class="tasks-upnext__eta"></span>' +
      '</div>' +
      '<button class="btn btn--primary tasks-newbtn">+ New task</button>' +
      '</div>' +
      '<div class="tasks-body">' +
      '<div class="tasks-main tasks-main--board"></div>' +
      '<aside class="tasks-detail" hidden></aside>' +
      '</div>';

    mainEl = el.querySelector('.tasks-main');
    detailEl = el.querySelector('.tasks-detail');
    upnextEl = el.querySelector('.tasks-upnext');

    // top bar
    el.querySelector('.tasks-newbtn').addEventListener('click', openNew);
    el.querySelector('.tasks-viewtabs').addEventListener('click', (e) => {
      const b = e.target.closest('[data-view]');
      if (!b || b.disabled || b.dataset.view === view) return;
      view = b.dataset.view;
      el.querySelectorAll('.tasks-viewtabs .subtab').forEach((t) => t.classList.toggle('subtab--active', t.dataset.view === view));
      renderMain();
    });

    // delegated main + detail listeners (survive innerHTML rebuilds)
    mainEl.addEventListener('click', onMainClick);
    detailEl.addEventListener('click', onDetailClick);
    detailEl.addEventListener('input', onSchedInput);
    detailEl.addEventListener('change', onSchedInput);

    // default cwd suggestion
    Promise.resolve()
      .then(() => api.getConfig && api.getConfig())
      .then((cfg) => {
        if (cfg && cfg.defaults && cfg.defaults.cwd) return cfg.defaults.cwd;
        return Promise.resolve(api.getState && api.getState()).then((s) => (s && s.cwd) || '');
      })
      .then((cwd) => { defaultCwd = cwd || ''; })
      .catch(() => {});

    // live updates (debounced ~200ms)
    if (window.bus) {
      window.bus.on('tasks', (payload) => {
        clearTimeout(debounceT);
        debounceT = setTimeout(() => {
          if (Array.isArray(payload)) { tasks = payload; afterTasksChanged(); }
          else reload();
        }, 200);
      });
      window.bus.on('page', (name) => {
        const active = name === 'tasks';
        if (active && !pageActive) {
          pageActive = true;
          startTimer();
          if (dirtyWhileHidden) { dirtyWhileHidden = false; afterTasksChanged(); }
          refreshUpNext();
        } else if (!active && pageActive) {
          pageActive = false;
          stopTimer();
        }
      });
    }

    pageActive = true;
    startTimer();
    reload();
    refreshUpNext();
  }

  function show() {
    if (root && pageActive) renderMain();
  }

  window.registerPage('tasks', { init: init, show: show });
})();
