/* Agentic OS renderer — wires the cream-cockpit UI to the main process. */
(function () {
  const $ = (id) => document.getElementById(id);
  const els = {
    tickerTrack: $('tickerTrack'),
    output: $('output'),
    prompt: $('prompt'),
    sendBtn: $('sendBtn'),
    tokensValue: $('tokensValue'),
    tokensBar: $('tokensBar'),
    ctxRing: $('ctxRing'),
    contextValue: $('contextValue'),
    contextSub: $('contextSub'),
    modelBtn: $('modelBtn'),
    modelValue: $('modelValue'),
    crabStatus: $('crabStatus'),
    agentState: $('agentState'),
    headCwd: $('headCwd'),
    conn: $('conn'),
    subagentSlots: $('subagentSlots'),
    subagentToggle: $('subagentToggle'),
    folderGrid: $('folderGrid'),
    folderPath: $('folderPath'),
    folderUp: $('folderUp'),
    cwdStatusText: $('cwdStatusText'),
    overlay: $('overlay'),
    overlayTitle: $('overlayTitle'),
    overlayClose: $('overlayClose'),
    promptbar: document.querySelector('.promptbar'),
  };

  // ---------- state ----------
  const MODELS = [null, 'opus', 'sonnet', 'haiku']; // null = CLI default
  const state = {
    modelIdx: 0,
    activeModelName: null,
    busy: false,
    totalTokens: 0,
    contextWindows: {},   // model id -> window size
    lastCtxUsage: null,
    browsePath: null,
    cwd: null,
    slots: [],
  };

  const crab = new PixelCrab($('crab'), { scale: 7 });

  // ---------- transcript ----------
  let streamEl = null;
  let caret = null;
  function scroll() {
    const body = els.output;
    body.scrollTop = body.scrollHeight;
  }
  function addUserMsg(text) {
    const el = document.createElement('div');
    el.className = 'msg-user';
    el.textContent = text;
    els.output.appendChild(el);
    scroll();
  }
  function addSysLine(text, cls = 'sysline') {
    const el = document.createElement('div');
    el.className = cls;
    el.textContent = text;
    els.output.appendChild(el);
    scroll();
  }
  function addChip(text, accent) {
    let chips = els.output.lastElementChild;
    if (!chips || !chips.classList.contains('chips')) {
      chips = document.createElement('div');
      chips.className = 'chips';
      els.output.appendChild(chips);
    }
    const chip = document.createElement('span');
    chip.className = 'chip' + (accent ? ' chip--accent' : '');
    chip.textContent = text;
    chips.appendChild(chip);
    scroll();
  }
  function appendStream(text) {
    if (!streamEl) {
      streamEl = document.createElement('div');
      streamEl.className = 'msg-ai';
      streamEl.appendChild(document.createTextNode(''));
      caret = document.createElement('span');
      caret.className = 'caret';
      streamEl.appendChild(caret);
      els.output.appendChild(streamEl);
    }
    streamEl.firstChild.textContent += text;
    scroll();
  }
  function endStream() {
    if (caret) caret.remove();
    caret = null;
    streamEl = null;
  }

  // ---------- stats ----------
  function fmtK(n) {
    if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
    if (n >= 1_000) return Math.round(n / 1_000) + 'k';
    return String(n);
  }
  function updateTokens(liveOut = 0) {
    const total = state.totalTokens + liveOut;
    els.tokensValue.textContent = total.toLocaleString();
    els.tokensBar.style.width = Math.min(100, (total / 200000) * 100) + '%';
  }
  function ctxWindow() {
    return state.contextWindows[state.activeModelName] || 200000;
  }
  function updateContext(usage) {
    state.lastCtxUsage = usage;
    const used = (usage.input_tokens || 0)
      + (usage.cache_read_input_tokens || 0)
      + (usage.cache_creation_input_tokens || 0);
    const win = ctxWindow();
    const pct = Math.min(100, (used / win) * 100);
    els.ctxRing.style.setProperty('--pct', pct);
    els.contextValue.textContent = Math.round(pct) + '%';
    els.contextSub.textContent = `${fmtK(used)} / ${fmtK(win)} window`;
  }

  // ---------- busy / status ----------
  function setBusy(busy) {
    state.busy = busy;
    crab.setState(busy ? 'working' : 'idle');
    els.sendBtn.disabled = busy;
    els.crabStatus.innerHTML = '';
    const dot = document.createElement('span');
    dot.className = busy ? 'pulse-dot pulse-dot--amber' : 'pulse-dot pulse-dot--idle';
    els.crabStatus.appendChild(dot);
    els.crabStatus.appendChild(document.createTextNode(busy ? 'Claude is writing' : 'Claude is idle'));
    els.agentState.innerHTML = '';
    const dot2 = dot.cloneNode();
    dot2.className = busy ? 'pulse-dot pulse-dot--live' : 'pulse-dot pulse-dot--idle';
    els.agentState.appendChild(dot2);
    els.agentState.appendChild(document.createTextNode(busy ? 'agent running' : 'agent idle'));
    updateCwdStatus();
  }
  function setConn(ok) {
    els.conn.classList.toggle('conn--error', !ok);
    els.conn.lastChild.textContent = ok ? 'connected' : 'error';
  }

  // ---------- subagent cards ----------
  function initSlots() {
    for (let i = 0; i < 3; i++) {
      const el = document.createElement('div');
      el.className = 'sacard';
      const cv = document.createElement('canvas');
      cv.width = 34; cv.height = 30;
      const meta = document.createElement('div');
      meta.className = 'sacard__meta';
      const name = document.createElement('span');
      name.className = 'sacard__name';
      name.textContent = 'slot ' + (i + 1);
      const status = document.createElement('span');
      status.className = 'sacard__status';
      status.textContent = 'idle';
      meta.appendChild(name);
      meta.appendChild(status);
      el.appendChild(cv);
      el.appendChild(meta);
      els.subagentSlots.appendChild(el);
      const mini = new PixelCrab(cv, { scale: 2, mono: true, costume: null });
      state.slots.push({ id: null, el, name, status, crab: mini, idx: i });
    }
  }
  function slotStart(id, text) {
    const slot = state.slots.find((s) => !s.id) || state.slots[0];
    slot.id = id;
    slot.el.classList.add('sacard--active');
    slot.name.textContent = text;
    slot.status.textContent = 'running';
    slot.crab.setActive(true);
    slot.crab.setState('working');
  }
  function slotEnd(id) {
    const slot = state.slots.find((s) => s.id === id);
    if (!slot) return;
    slot.id = null;
    slot.el.classList.remove('sacard--active');
    slot.name.textContent = 'slot ' + (slot.idx + 1);
    slot.status.textContent = 'idle';
    slot.crab.setActive(false);
    slot.crab.setState('idle');
  }
  function slotsReset() { state.slots.forEach((s) => s.id && slotEnd(s.id)); }

  // ---------- model naming ----------
  function prettyModel(id) {
    if (!id) return 'Auto';
    const m = id.replace(/-\d{8}$/, '').match(/claude-([a-z]+)-?([\d-]*)/);
    if (!m) return id;
    const name = m[1][0].toUpperCase() + m[1].slice(1);
    const ver = m[2] ? ' ' + m[2].replace(/-/g, '.') : '';
    return 'Claude ' + name + ver;
  }

  // ---------- claude events ----------
  window.agentic.onClaudeEvent((ev) => {
    window.bus.emit('claude', ev);
    switch (ev.kind) {
      case 'busy': setBusy(true); break;
      case 'init':
        state.activeModelName = ev.model;
        setConn(true);
        if (state.modelIdx === 0) els.modelValue.textContent = prettyModel(ev.model);
        if (state.lastCtxUsage) updateContext(state.lastCtxUsage);
        break;
      case 'text': appendStream(ev.text); break;
      case 'tool-use':
        endStream();
        addChip(ev.name.toUpperCase());
        break;
      case 'subagent-start':
        endStream();
        addChip('SUBAGENT · ' + ev.label, true);
        slotStart(ev.id, ev.label);
        break;
      case 'tool-result': slotEnd(ev.id); break;
      case 'context': updateContext(ev.usage); break;
      case 'turn-usage': updateTokens(ev.usage.output_tokens || 0); break;
      case 'result':
        if (ev.usage) state.totalTokens += (ev.usage.input_tokens || 0) + (ev.usage.output_tokens || 0);
        if (ev.modelUsage) {
          for (const [model, mu] of Object.entries(ev.modelUsage)) {
            if (mu.contextWindow) state.contextWindows[model] = mu.contextWindow;
          }
          if (state.lastCtxUsage) updateContext(state.lastCtxUsage); // re-render with the real window size
        }
        updateTokens();
        break;
      case 'error':
        endStream();
        addSysLine(ev.message, 'errline');
        setConn(false);
        break;
      case 'done':
        endStream();
        if (ev.canceled) addSysLine('canceled');
        slotsReset();
        setBusy(false);
        els.prompt.focus();
        break;
      case 'session-reset': addSysLine('— new session —'); break;
    }
  });

  // ---------- prompt ----------
  function autosize() {
    els.prompt.style.height = 'auto';
    els.prompt.style.height = Math.min(96, els.prompt.scrollHeight) + 'px';
  }
  function sendPrompt() {
    const text = els.prompt.value.trim();
    if (!text || state.busy) return;
    addUserMsg(text);
    els.prompt.value = '';
    autosize();
    window.agentic.send(text);
  }
  els.sendBtn.addEventListener('click', sendPrompt);
  els.prompt.addEventListener('input', autosize);
  els.prompt.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendPrompt(); }
    if (e.key === 'Escape' && state.busy) window.agentic.cancel();
  });

  // drop a folder onto the prompt bar → set work dir
  ['dragover', 'dragenter'].forEach((t) => els.promptbar.addEventListener(t, (e) => {
    e.preventDefault();
    els.promptbar.classList.add('promptbar--drop');
  }));
  ['dragleave', 'drop'].forEach((t) => els.promptbar.addEventListener(t, (e) => {
    e.preventDefault();
    els.promptbar.classList.remove('promptbar--drop');
  }));
  els.promptbar.addEventListener('drop', async (e) => {
    const file = e.dataTransfer.files[0];
    if (!file) return;
    try {
      const p = window.agentic.pathForFile(file);
      const res = await window.agentic.listFolders(p);
      if (!res.error) {
        await selectCwd(res.path);
        loadFolders(res.path);
      } else {
        addSysLine('not a folder: ' + file.name);
      }
    } catch { /* drop unsupported */ }
  });

  // ---------- model button ----------
  els.modelBtn.addEventListener('click', async () => {
    state.modelIdx = (state.modelIdx + 1) % MODELS.length;
    const model = MODELS[state.modelIdx];
    els.modelValue.textContent = model
      ? 'Claude ' + model[0].toUpperCase() + model.slice(1)
      : (state.activeModelName ? prettyModel(state.activeModelName) : 'Auto');
    await window.agentic.configure({ model });
  });

  // ---------- subagent toggle ----------
  els.subagentToggle.addEventListener('change', () => {
    window.agentic.configure({ subagentsEnabled: els.subagentToggle.checked });
  });

  // ---------- folders ----------
  function homePath(p) { return p.replace(/^\/Users\/[^/]+/, '~'); }
  function updateCwdStatus() {
    if (!state.cwd) {
      els.cwdStatusText.textContent = 'no work dir selected — click a folder';
      return;
    }
    const name = state.cwd.split('/').pop();
    els.cwdStatusText.textContent = (state.busy ? 'agent is working in ' : 'agent will work in ') + '/' + name;
  }
  async function loadFolders(dirPath) {
    const res = await window.agentic.listFolders(dirPath);
    state.browsePath = res.path;
    const shown = homePath(res.path);
    els.folderPath.textContent = shown.length > 30 ? '…' + shown.slice(-29) : shown;
    els.folderGrid.innerHTML = '';
    for (const name of res.dirs) {
      const full = res.path + '/' + name;
      const btn = document.createElement('button');
      btn.className = 'fcard' + (state.cwd === full ? ' fcard--live' : '');
      btn.title = full;
      const icon = document.createElement('div');
      icon.className = 'fcard__icon';
      const label = document.createElement('span');
      label.className = 'fcard__name';
      label.textContent = name;
      btn.appendChild(icon);
      btn.appendChild(label);
      if (state.cwd === full) {
        const badge = document.createElement('span');
        badge.className = 'fcard__badge';
        badge.textContent = 'LIVE';
        btn.appendChild(badge);
      }
      let clickTimer = null;
      btn.addEventListener('click', () => {
        clearTimeout(clickTimer);
        clickTimer = setTimeout(() => selectCwd(full), 220);
      });
      btn.addEventListener('dblclick', () => {
        clearTimeout(clickTimer);
        loadFolders(full);
      });
      els.folderGrid.appendChild(btn);
    }
    if (res.error) addSysLine('folders: ' + res.error, 'errline');
  }
  async function selectCwd(dirPath) {
    state.cwd = dirPath;
    await window.agentic.configure({ cwd: dirPath });
    els.headCwd.textContent = homePath(dirPath);
    addSysLine('work dir → ' + homePath(dirPath));
    updateCwdStatus();
    loadFolders(state.browsePath);
  }
  els.folderUp.addEventListener('click', async () => {
    const res = await window.agentic.listFolders(state.browsePath);
    if (res.parent) loadFolders(res.parent);
  });
  window.agentic.onFoldersChanged((p) => {
    if (p === state.browsePath) loadFolders(p);
  });

  // ---------- ticker ----------
  const TAGS = { 'CLAUDE CODE': 'UPDATE', ANTHROPIC: 'NEW', STATUS: 'NOTE' };
  async function loadNews() {
    try {
      const items = await window.agentic.fetchNews();
      els.tickerTrack.innerHTML = '';
      const build = () => {
        for (const item of items) {
          const span = document.createElement('span');
          span.className = 'ticker__item';
          const tag = document.createElement('b');
          tag.className = 'tag';
          tag.textContent = TAGS[item.source] || 'INFO';
          span.appendChild(tag);
          span.appendChild(document.createTextNode(item.text));
          if (item.url) span.addEventListener('click', () => window.agentic.openExternal(item.url));
          els.tickerTrack.appendChild(span);
        }
      };
      build();
      build(); // duplicate for the seamless -50% loop
      const secs = Math.max(20, Math.min(90, els.tickerTrack.scrollWidth / 90));
      els.tickerTrack.style.setProperty('--ticker-speed', secs + 's');
    } catch { /* keep old content */ }
  }

  // ---------- tabs / router ----------
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      const name = btn.dataset.page;
      if (name === 'main' || window.AgenticRouter.has(name)) {
        window.AgenticRouter.activate(name);
      } else {
        els.overlayTitle.textContent = btn.textContent;
        els.overlay.classList.remove('hidden');
      }
    });
  });
  els.overlayClose.addEventListener('click', () => els.overlay.classList.add('hidden'));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') els.overlay.classList.add('hidden');
  });

  // ---------- bus wiring + appearance ----------
  window.agentic.onTasksChanged((tasks) => window.bus.emit('tasks', tasks));
  function applyConfig(cfg) {
    if (!cfg) return;
    const acc = cfg.appearance?.accent || '#d9743a';
    document.documentElement.style.setProperty('--accent', acc);
    document.documentElement.dataset.density = cfg.appearance?.density || 'comfortable';
    // default accent keeps the crab in Claude's own orange; custom accents retint him
    if (acc === '#d9743a') crab.resetAccent(); else crab.setAccent(acc);
    crab.setCostume(cfg.appearance?.costume || 'auto');
    const jakeTab = document.querySelector('.tab[data-page=jake]');
    if (jakeTab) jakeTab.textContent = (cfg.userName || 'ME').toUpperCase();
  }
  window.agentic.onConfigChanged((cfg) => {
    applyConfig(cfg);
    window.bus.emit('config', cfg);
  });
  window.agentic.getConfig().then(applyConfig);

  // ---------- boot ----------
  initSlots();
  loadNews();
  setInterval(loadNews, 15 * 60 * 1000);
  window.agentic.getState().then((s) => {
    if (s.cwd) {
      state.cwd = s.cwd;
      els.headCwd.textContent = homePath(s.cwd);
      updateCwdStatus();
      if (s.subagentsEnabled !== undefined) els.subagentToggle.checked = s.subagentsEnabled;
    }
    return loadFolders(null); // render after cwd is known so the LIVE highlight lands
  });
  setBusy(false);
  els.prompt.focus();
})();
