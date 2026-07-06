// Skills page — extensibility hub: Skills / MCPs / Commands.
// Talks to window.agentic (extList/extToggle/extCreate/extRead/openPath), which
// manages the real ~/.claude skills/commands/mcp state on disk.
(function () {
  let pageEl = null;
  let content = null;

  const state = {
    data: { skills: [], commands: [], mcps: [], scannedAt: 0 },
    tab: 'skills', // 'skills' | 'mcps' | 'commands'
    tabs: {
      skills: { mode: 'installed', filter: '', selectedPath: null, flash: null },
      mcps: { mode: 'installed' },
      commands: { mode: 'installed', filter: '', selectedPath: null, flash: null },
    },
  };

  // ---------- helpers ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function slugify(s) {
    return String(s || '')
      .toLowerCase()
      .replace(/^\//, '')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  function sourceTag(item, tab) {
    if (tab === 'commands') return 'user';
    if (item.source && item.source.indexOf('plugin:') === 0) return item.source.slice(7);
    const id = item.id || '';
    const dash = id.indexOf('-');
    if (dash > 0) return id.slice(0, dash);
    return 'user';
  }

  function countsLabel(tab) {
    const items = state.data[tab] || [];
    if (tab === 'mcps') {
      const connected = items.filter((i) => i.status === 'connected').length;
      return connected + ' connected · ' + items.length + ' installed';
    }
    const active = items.filter((i) => i.enabled).length;
    return active + ' active · ' + items.length + ' installed';
  }

  function statusClass(status) {
    if (status === 'connected' || status === 'error') return status;
    return 'unknown';
  }

  async function refreshData() {
    try {
      const fresh = await window.agentic.extList();
      if (fresh) state.data = fresh;
    } catch (e) {
      console.error('extList failed', e);
    }
  }

  // ---------- top-level render ----------
  function render() {
    if (!pageEl) return;
    const tabsEl = pageEl.querySelector('#skTabs');
    tabsEl.querySelectorAll('button[data-tab]').forEach((b) => {
      b.classList.toggle('sk-tab--active', b.dataset.tab === state.tab);
    });
    renderModeUI();
    renderCounts();
    if (state.tab === 'mcps') {
      renderMcps();
    } else if (state.tabs[state.tab].mode === 'create') {
      renderCreate(state.tab === 'skills' ? 'skill' : 'command');
    } else {
      renderInstalled(state.tab);
    }
  }

  function renderCounts() {
    const countsEl = pageEl.querySelector('#skCounts');
    if (countsEl) countsEl.textContent = countsLabel(state.tab);
  }

  function renderModeUI() {
    const modeEl = pageEl.querySelector('#skMode');
    const tab = state.tab;
    const segs = tab === 'mcps'
      ? [['installed', 'Installed'], ['browse', 'Browse']]
      : [['installed', 'Installed'], ['browse', 'Browse'], ['create', 'Create']];
    const current = state.tabs[tab].mode;
    modeEl.innerHTML = segs.map(([key, label]) => {
      const active = key === current;
      const disabled = key === 'browse';
      return '<button class="subtab' + (active ? ' subtab--active' : '') + '" data-mode="' + key + '"'
        + (disabled ? ' disabled title="marketplace coming later"' : '')
        + '>' + label + '</button>';
    }).join('');
  }

  // ---------- Installed: skills / commands ----------
  function renderInstalled(tab) {
    const tabState = state.tabs[tab];
    const placeholder = tab === 'skills' ? 'Filter skills…' : 'Filter commands…';
    content.innerHTML =
      '<div class="sk-installed">'
      + '<div class="sk-toolbar">'
      + '<input class="input sk-filter" id="skFilter" placeholder="' + esc(placeholder) + '" />'
      + '<span class="sk-count mono-label" id="skCount"></span>'
      + '</div>'
      + (tabState.flash ? '<div class="sk-banner" id="skFlashBanner">' + esc(tabState.flash) + '</div>' : '')
      + '<div class="sk-split">'
      + '<div class="sk-list" id="skList"></div>'
      + '<div class="card sk-detail" id="skDetail"></div>'
      + '</div>'
      + '</div>';

    const filterInput = content.querySelector('#skFilter');
    filterInput.value = tabState.filter;
    filterInput.addEventListener('input', () => {
      tabState.filter = filterInput.value;
      updateRows(tab);
    });

    updateRows(tab);
    updateDetail(tab);
  }

  function rowMarkup(item, tab, idx) {
    const tabState = state.tabs[tab];
    const tag = sourceTag(item, tab);
    const activeCls = tabState.selectedPath === item.path ? ' sk-row--active' : '';
    const readonly = !!item.readonly;
    return '<div class="card sk-row' + activeCls + '" data-idx="' + idx + '">'
      + '<span class="sk-icon"><span class="sk-icon__glyph">◆</span></span>'
      + '<div class="sk-row__main">'
      + '<div class="sk-row__title"><span class="sk-row__name">' + esc(item.name) + '</span>'
      + '<span class="tag-chip">' + esc(tag) + '</span></div>'
      + '<div class="sk-row__desc">' + esc(item.description || 'no description') + '</div>'
      + '</div>'
      + '<div class="sk-row__actions">'
      + '<button class="btn btn--small sk-edit-btn"' + (readonly ? ' disabled title="read-only plugin skill"' : '') + '>Edit</button>'
      + '<label class="switch"' + (readonly ? ' title="managed by plugin"' : '') + '>'
      + '<input type="checkbox" class="sk-row-toggle" ' + (item.enabled ? 'checked ' : '') + (readonly ? 'disabled' : '') + ' />'
      + '<span class="switch__track"></span>'
      + '</label>'
      + '</div>'
      + '</div>';
  }

  function updateRows(tab) {
    const listEl = content.querySelector('#skList');
    const countEl = content.querySelector('#skCount');
    if (!listEl || !countEl) return;
    const tabState = state.tabs[tab];
    const items = state.data[tab] || [];
    const q = tabState.filter.trim().toLowerCase();
    const filtered = q
      ? items.filter((i) => (i.name + ' ' + i.description + ' ' + i.id).toLowerCase().indexOf(q) !== -1)
      : items;
    countEl.textContent = filtered.length + ' items';

    if (!filtered.length) {
      listEl.innerHTML = state.data.scannedAt === 0
        ? '<div class="sk-empty">scanning your Claude Code extensions…</div>'
        : '<div class="sk-empty">no ' + tab + ' match your filter</div>';
      return;
    }

    listEl.innerHTML = filtered.map((item, idx) => rowMarkup(item, tab, idx)).join('');

    listEl.querySelectorAll('.sk-row').forEach((rowEl) => {
      const idx = Number(rowEl.dataset.idx);
      const item = filtered[idx];
      if (!item) return;
      rowEl.addEventListener('click', (e) => {
        if (e.target.closest('.sk-row__actions')) return;
        tabState.selectedPath = item.path;
        updateRows(tab);
        updateDetail(tab);
      });
      const editBtn = rowEl.querySelector('.sk-edit-btn');
      if (editBtn && !editBtn.disabled) {
        editBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          window.agentic.openPath(item.path);
        });
      }
      const toggleInput = rowEl.querySelector('.sk-row-toggle');
      if (toggleInput && !toggleInput.disabled) {
        toggleInput.addEventListener('change', (e) => {
          e.stopPropagation();
          doToggle(item, tab);
        });
      }
    });
  }

  const codeCache = new Map();

  function updateDetail(tab) {
    const detailEl = content.querySelector('#skDetail');
    if (!detailEl) return;
    const tabState = state.tabs[tab];
    const items = state.data[tab] || [];
    const item = items.find((i) => i.path === tabState.selectedPath);

    if (!item) {
      detailEl.innerHTML = '<div class="mono-label">DETAIL</div><div class="sk-detail__empty">select a '
        + (tab === 'skills' ? 'skill' : 'command') + ' to view details</div>';
      return;
    }

    const readonly = !!item.readonly;
    const mdLabel = tab === 'skills' ? 'Edit SKILL.md' : 'Edit command';
    detailEl.innerHTML =
      '<div class="mono-label">DETAIL</div>'
      + '<div class="sk-detail__item">'
      + '<span class="sk-icon"><span class="sk-icon__glyph">◆</span></span>'
      + '<div class="sk-detail__meta">'
      + '<div class="sk-detail__name">' + esc(item.name) + '</div>'
      + '<div class="sk-detail__desc">' + esc(item.description || 'no description') + '</div>'
      + '</div>'
      + '</div>'
      + '<pre class="sk-code" id="skCode">loading…</pre>'
      + '<button class="btn sk-detail__edit" id="skDetailEdit"' + (readonly ? ' disabled title="read-only plugin skill"' : '') + '>' + mdLabel + '</button>'
      + '<div class="card sk-detail__toggle-card">'
      + '<div>'
      + '<div class="sk-detail__toggle-title">Loaded into context</div>'
      + '<div class="sk-detail__toggle-sub">off = installed but idle</div>'
      + '</div>'
      + '<label class="switch"' + (readonly ? ' title="managed by plugin"' : '') + '>'
      + '<input type="checkbox" id="skDetailToggle" ' + (item.enabled ? 'checked ' : '') + (readonly ? 'disabled' : '') + ' />'
      + '<span class="switch__track"></span>'
      + '</label>'
      + '</div>';

    const codeEl = detailEl.querySelector('#skCode');
    if (codeCache.has(item.path)) {
      codeEl.textContent = codeCache.get(item.path);
    } else {
      window.agentic.extRead(item.path).then((res) => {
        const text = res && res.error ? ('error reading source: ' + res.error) : (res && res.content) || '';
        codeCache.set(item.path, text);
        const liveCodeEl = content.querySelector('#skCode');
        if (liveCodeEl) liveCodeEl.textContent = text;
      });
    }

    const editBtn = detailEl.querySelector('#skDetailEdit');
    if (editBtn && !editBtn.disabled) {
      editBtn.addEventListener('click', () => window.agentic.openPath(item.path));
    }
    const toggleInput = detailEl.querySelector('#skDetailToggle');
    if (toggleInput && !toggleInput.disabled) {
      toggleInput.addEventListener('change', () => doToggle(item, tab));
    }
  }

  async function doToggle(item, tab) {
    const res = await window.agentic.extToggle(item);
    if (res && res.error) console.error('toggle failed:', res.error);
    codeCache.delete(item.path);
    await refreshData();
    updateRows(tab);
    updateDetail(tab);
    renderCounts();
  }

  // ---------- Create: skills / commands ----------
  function renderCreate(type) {
    const tabKey = type === 'skill' ? 'skills' : 'commands';
    const pathHint = type === 'skill' ? '~/.claude/skills/<slug>/SKILL.md' : '~/.claude/commands/<slug>.md';
    content.innerHTML =
      '<div class="sk-create">'
      + '<div class="card sk-create__card">'
      + '<div class="sk-field">'
      + '<label class="mono-label" for="skCreateName">NAME</label>'
      + '<input class="input" id="skCreateName" placeholder="' + (type === 'skill' ? 'e.g. pdf-extract' : 'e.g. summarize-notes') + '" />'
      + '<div class="sk-slug-preview mono-label" id="skSlugPreview">→ ' + pathHint + '</div>'
      + '</div>'
      + '<div class="sk-field">'
      + '<label class="mono-label" for="skCreateDesc">DESCRIPTION</label>'
      + '<input class="input" id="skCreateDesc" placeholder="the trigger text that decides when it fires" />'
      + '</div>'
      + '<div class="sk-field">'
      + '<label class="mono-label" for="skCreateBody">BODY</label>'
      + '<textarea class="input sk-create__body" id="skCreateBody" rows="10" placeholder="instructions for Claude…"></textarea>'
      + '</div>'
      + '<div class="sk-create__actions">'
      + '<button class="btn btn--primary" id="skCreateSubmit">Create</button>'
      + '<span class="sk-create__error" id="skCreateError"></span>'
      + '</div>'
      + '</div>'
      + '</div>';

    const nameInput = content.querySelector('#skCreateName');
    const descInput = content.querySelector('#skCreateDesc');
    const bodyInput = content.querySelector('#skCreateBody');
    const slugPreview = content.querySelector('#skSlugPreview');
    const errorEl = content.querySelector('#skCreateError');
    const submitBtn = content.querySelector('#skCreateSubmit');

    nameInput.addEventListener('input', () => {
      const slug = slugify(nameInput.value);
      slugPreview.textContent = '→ ' + (slug
        ? (type === 'skill' ? '~/.claude/skills/' + slug + '/SKILL.md' : '~/.claude/commands/' + slug + '.md')
        : pathHint);
    });

    submitBtn.addEventListener('click', async () => {
      errorEl.textContent = '';
      const name = nameInput.value.trim();
      const description = descInput.value.trim();
      const body = bodyInput.value;
      if (!name || !description) {
        errorEl.textContent = 'name and description are required.';
        return;
      }
      submitBtn.disabled = true;
      let res;
      try {
        res = await window.agentic.extCreate({ type, name, description, body });
      } catch (e) {
        res = { error: String(e) };
      }
      submitBtn.disabled = false;
      if (res && res.error) {
        errorEl.textContent = res.error;
        return;
      }
      await refreshData();
      state.tabs[tabKey].mode = 'installed';
      state.tabs[tabKey].flash = "created — it's live in terminal Claude Code too";
      render();
      setTimeout(() => {
        state.tabs[tabKey].flash = null;
        const banner = pageEl && pageEl.querySelector('#skFlashBanner');
        if (banner) banner.remove();
      }, 4000);
    });
  }

  // ---------- MCPs ----------
  function renderMcps() {
    const items = state.data.mcps || [];
    content.innerHTML =
      '<div class="sk-mcps">'
      + '<div class="card sk-mcp-hint">'
      + '<div class="sk-mcp-hint__text">add or remove MCP servers from the terminal — this hub reflects them but doesn’t manage the connection yet.</div>'
      + '<div class="sk-mcp-snippet">'
      + '<code class="sk-mcp-code">claude mcp add &lt;name&gt; &lt;command|url&gt;</code>'
      + '<button class="btn btn--small" id="skMcpCopy">Copy</button>'
      + '</div>'
      + '</div>'
      + '<div class="sk-list sk-mcp-list" id="skMcpList"></div>'
      + '</div>';

    const copyBtn = content.querySelector('#skMcpCopy');
    copyBtn.addEventListener('click', () => {
      const text = 'claude mcp add <name> <command|url>';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(() => {
          copyBtn.textContent = 'Copied';
          setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1500);
        }).catch(() => {});
      }
    });

    const listEl = content.querySelector('#skMcpList');
    if (!items.length) {
      listEl.innerHTML = state.data.scannedAt === 0
        ? '<div class="sk-empty">checking MCP servers (runs `claude mcp list`, takes a few seconds)…</div>'
        : '<div class="sk-empty">no MCP servers found</div>';
      return;
    }
    listEl.innerHTML = items.map((item) =>
      '<div class="card sk-row sk-mcp-row">'
      + '<span class="sk-status-dot sk-status-dot--' + statusClass(item.status) + '"></span>'
      + '<div class="sk-row__main">'
      + '<div class="sk-row__title"><span class="sk-row__name">' + esc(item.name) + '</span></div>'
      + '<div class="sk-row__desc">' + esc(item.description || '') + '</div>'
      + '</div>'
      + '<span class="tag-chip sk-mcp-note">managed via claude mcp</span>'
      + '</div>'
    ).join('');
  }

  // ---------- page contract ----------
  function init(el) {
    pageEl = el;
    el.classList.add('sk-root');
    el.innerHTML =
      '<div class="sk-header">'
      + '<div class="sk-tabs" id="skTabs">'
      + '<button class="sk-tab" data-tab="skills">Skills</button>'
      + '<button class="sk-tab" data-tab="mcps">MCPs</button>'
      + '<button class="sk-tab" data-tab="commands">Commands</button>'
      + '</div>'
      + '<div class="sk-header__right">'
      + '<span class="sk-counts mono-label" id="skCounts">0 active · 0 installed</span>'
      + '<div class="subtabs" id="skMode"></div>'
      + '</div>'
      + '</div>'
      + '<div class="sk-content" id="skContent"></div>';

    content = el.querySelector('#skContent');
    const tabsEl = el.querySelector('#skTabs');
    const modeEl = el.querySelector('#skMode');

    tabsEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-tab]');
      if (!btn) return;
      state.tab = btn.dataset.tab;
      render();
    });

    modeEl.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-mode]');
      if (!btn || btn.disabled) return;
      state.tabs[state.tab].mode = btn.dataset.mode;
      render();
    });

    refreshData().then(render);
  }

  function show() {
    if (!pageEl) return;
    refreshData().then(render);
  }

  window.registerPage('skills', { init, show });
})();
