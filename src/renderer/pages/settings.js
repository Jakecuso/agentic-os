// Settings page — account, defaults, integrations, appearance, notifications, privacy, advanced.
// Vanilla JS, no inline handlers/styles (CSP). Prefixed classes: set-*.
(function () {
  const NAV = [
    { key: 'account', label: 'Account', glyph: '◐' },
    { key: 'models', label: 'Models', glyph: '▥' },
    { key: 'claudecode', label: 'Claude Code', glyph: '⌘' },
    { key: 'integrations', label: 'Integrations', glyph: '⇄' },
    { key: 'appearance', label: 'Appearance', glyph: '◑' },
    { key: 'notifications', label: 'Notifications', glyph: '◔' },
    { key: 'data', label: 'Data & Privacy', glyph: '◯' },
    { key: 'advanced', label: 'Advanced', glyph: '⚙' },
  ];

  const MODEL_CHOICES = [
    { key: null, title: 'Auto', desc: 'let Claude Code decide' },
    { key: 'opus', title: 'Opus', desc: 'deep work' },
    { key: 'sonnet', title: 'Sonnet', desc: 'balanced' },
    { key: 'haiku', title: 'Haiku', desc: 'fast & cheap' },
  ];

  const PERMISSION_CHOICES = [
    { key: 'acceptEdits', title: 'Auto-approve edits', desc: 'Recommended — edits apply without asking each time.' },
    { key: 'default', title: 'Ask', desc: 'Headless runs will deny tools while waiting on a prompt.' },
    { key: 'bypassPermissions', title: 'Bypass ALL permissions', desc: 'Dangerous — Claude Code can act on anything without asking.', danger: true },
  ];

  const ACCENTS = ['#d9743a', '#4f83b8', '#3f9e4d', '#8461c5', '#2e9e8f', '#c14434'];
  const COSTUMES = [
    { key: 'auto', label: 'Auto' },
    { key: 'none', label: 'None' },
    { key: 'party', label: 'Party' },
    { key: 'santa', label: 'Santa' },
  ];
  const DENSITIES = [
    { key: 'comfortable', label: 'Comfortable' },
    { key: 'compact', label: 'Compact' },
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  function fmtTime(epochSec) {
    if (!epochSec) return '--';
    try {
      return new Date(epochSec * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch { return '--'; }
  }

  function parentDir(p) {
    if (!p) return '';
    const clean = p.replace(/\/+$/, '');
    const idx = clean.lastIndexOf('/');
    return idx > 0 ? clean.slice(0, idx) : '/';
  }

  let el, navListEl, bodyEl, headingEl, versionEl, signatureCrab;
  let cfg = null, info = null;
  let active = 'account';
  let vaultState = { loading: false, text: '', error: false };
  let reauthOpen = null; // 'reauth' | 'plan' | null
  let copyState = '';

  function init(rootEl) {
    el = rootEl;
    el.innerHTML = `
      <div class="set-wrap">
        <aside class="set-nav">
          <nav class="set-navlist" id="setNavList"></nav>
          <div class="set-navspacer"></div>
          <div class="card set-signature">
            <canvas class="set-signature__canvas" id="setCrab" width="40" height="30"></canvas>
            <div class="set-signature__text">Built by Jake · the crab says hi</div>
          </div>
        </aside>
        <section class="set-content">
          <div class="set-content__head">
            <h1 class="set-heading" id="setHeading">Account</h1>
            <span class="set-version mono-label" id="setVersion">v…</span>
          </div>
          <div class="set-body" id="setBody">
            <div class="set-loading">loading settings…</div>
          </div>
        </section>
      </div>
    `;
    navListEl = el.querySelector('#setNavList');
    bodyEl = el.querySelector('#setBody');
    headingEl = el.querySelector('#setHeading');
    versionEl = el.querySelector('#setVersion');

    const canvas = el.querySelector('#setCrab');
    if (canvas && window.PixelCrab) signatureCrab = new window.PixelCrab(canvas, { scale: 2, costume: null });

    renderNav();

    Promise.all([
      window.agentic.getConfig(),
      window.agentic.appInfo().catch(() => null),
    ]).then(([c, i]) => {
      cfg = c;
      info = i || {};
      if (signatureCrab) signatureCrab.setAccent(cfg.appearance?.accent || '#d9743a');
      renderBody();
    });

    window.bus.on('config', (c) => {
      cfg = c;
      if (signatureCrab) signatureCrab.setAccent(cfg.appearance?.accent || '#d9743a');
      if (cfg) renderBody();
    });
  }

  function show() {
    // refresh connection / usage info each time the tab is opened
    window.agentic.appInfo().then((i) => {
      info = i || info;
      if (cfg) renderBody();
    }).catch(() => {});
  }

  function saveConfig(patch) {
    return window.agentic.setConfig(patch).then((c) => {
      cfg = c;
      renderBody();
      return c;
    });
  }

  function setActive(key) {
    if (active === key) return;
    active = key;
    reauthOpen = null;
    renderNav();
    renderBody();
  }

  function renderNav() {
    navListEl.innerHTML = NAV.map((item) => `
      <button class="set-navitem${item.key === active ? ' set-navitem--active' : ''}" data-nav="${item.key}">
        <span class="set-navitem__glyph">${item.glyph}</span>${esc(item.label)}
      </button>
    `).join('');
    navListEl.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => setActive(btn.dataset.nav));
    });
  }

  function renderBody() {
    const item = NAV.find((n) => n.key === active);
    headingEl.textContent = item ? item.label : '';
    versionEl.textContent = info && info.appVersion ? `v${info.appVersion}` : '';

    const renderers = {
      account: renderAccount,
      models: renderModels,
      claudecode: renderClaudeCode,
      integrations: renderIntegrations,
      appearance: renderAppearance,
      notifications: renderNotifications,
      data: renderData,
      advanced: renderAdvanced,
    };
    const fn = renderers[active] || renderAccount;
    fn();
  }

  function saveNote(btnEl, text) {
    if (!btnEl) return;
    const orig = btnEl.textContent;
    btnEl.textContent = text || 'Saved';
    setTimeout(() => { btnEl.textContent = orig; }, 1400);
  }

  function bindTextSave(input, btn, onSave) {
    const commit = () => onSave(input.value);
    if (btn) btn.addEventListener('click', commit);
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
    });
  }

  // ---------- Account ----------
  function renderAccount() {
    const name = (cfg.userName || 'Jake').trim() || 'Jake';
    const letter = name.charAt(0).toUpperCase();
    const connected = !!(info && info.claudeVersion);
    const rateLimit = info && info.rateLimit;

    bodyEl.innerHTML = `
      <div class="card set-card set-identity">
        <div class="set-identity__row">
          <div class="set-avatar">${esc(letter)}</div>
          <div class="set-identity__meta">
            <div class="set-identity__name">${esc(name)} <span class="tag-chip">Claude Code</span></div>
            <div class="set-identity__conn ${connected ? 'set-identity__conn--ok' : 'set-identity__conn--bad'}">
              <span class="set-dot"></span>${connected ? `connected · Claude Code v${esc(info.claudeVersion)}` : 'claude CLI not found'}
            </div>
          </div>
          <div class="set-identity__actions">
            <button class="btn btn--primary" id="reauthBtn">Re-authenticate</button>
            <button class="btn" id="managePlanBtn">Manage plan</button>
          </div>
        </div>
        <div class="set-authpanel${reauthOpen === 'reauth' ? ' set-authpanel--open' : ''}" id="reauthPanel">
          <div class="set-authpanel__title">Re-authenticate</div>
          <p>Agentic OS doesn't handle sign-in directly — run this in a terminal to refresh your Claude Code login:</p>
          <div class="set-snippet">
            <code>claude login</code>
            <button class="btn btn--small" id="copyLoginBtn">${copyState === 'reauth' ? 'Copied' : 'Copy'}</button>
          </div>
        </div>
        <div class="set-authpanel${reauthOpen === 'plan' ? ' set-authpanel--open' : ''}" id="planPanel">
          <div class="set-authpanel__title">Manage plan</div>
          <p>Opened claude.ai/settings in your browser — plan, billing, and usage all live on Anthropic's side.</p>
        </div>
      </div>

      <div class="set-banner">
        <span class="set-banner__icon">i</span>
        <span>Connecting opens Anthropic's official sign-in. Agentic OS never sees or stores your password or key — it just drives your local Claude Code login.</span>
      </div>

      ${rateLimit ? `
      <div class="card set-card">
        <div class="set-card__title">Usage window</div>
        <div class="set-usage">
          <div class="set-usage__row"><span class="mono-label">TYPE</span><span>${esc(rateLimit.rateLimitType || '—')}</span></div>
          <div class="set-usage__row"><span class="mono-label">STATUS</span><span>${esc(rateLimit.status || '—')}${rateLimit.isUsingOverage ? ' · overage' : ''}</span></div>
          <div class="set-usage__row"><span class="mono-label">RESETS</span><span>resets at ${fmtTime(rateLimit.resetsAt)}</span></div>
        </div>
        <div class="set-hint">reported live by Claude Code</div>
      </div>` : ''}
    `;

    bodyEl.querySelector('#reauthBtn').addEventListener('click', () => {
      reauthOpen = reauthOpen === 'reauth' ? null : 'reauth';
      renderAccount();
    });
    bodyEl.querySelector('#managePlanBtn').addEventListener('click', () => {
      window.agentic.openExternal('https://claude.ai/settings');
      reauthOpen = reauthOpen === 'plan' ? null : 'plan';
      renderAccount();
    });
    const copyBtn = bodyEl.querySelector('#copyLoginBtn');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        navigator.clipboard.writeText('claude login').then(() => {
          copyState = 'reauth';
          renderAccount();
          setTimeout(() => { copyState = ''; if (active === 'account') renderAccount(); }, 1400);
        });
      });
    }
  }

  // ---------- Models ----------
  function renderModels() {
    const current = cfg.defaults?.model ?? null;
    bodyEl.innerHTML = `
      <div class="card set-card">
        <div class="set-card__title">Default model for new sessions</div>
        <div class="set-choices set-choices--4">
          ${MODEL_CHOICES.map((m) => `
            <button class="set-choice${(m.key ?? null) === current ? ' set-choice--active' : ''}" data-model="${m.key ?? ''}">
              <div class="set-choice__title">${esc(m.title)}</div>
              <div class="set-choice__desc">${esc(m.desc)}</div>
            </button>
          `).join('')}
        </div>
        <div class="set-hint">the Main tab's model readout starts from this</div>
      </div>
    `;
    bodyEl.querySelectorAll('[data-model]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.model || null;
        saveConfig({ defaults: { model: val } });
      });
    });
  }

  // ---------- Claude Code ----------
  function renderClaudeCode() {
    const cwd = cfg.defaults?.cwd || '';
    const mode = cfg.defaults?.permissionMode || 'acceptEdits';
    bodyEl.innerHTML = `
      <div class="card set-card">
        <div class="set-card__title">Default working directory</div>
        <div class="set-inline">
          <input type="text" class="input set-input--grow" id="cwdInput" placeholder="~/Desktop" value="${esc(cwd)}" />
          <button class="btn" id="cwdSaveBtn">Save</button>
        </div>
        <div class="set-hint">blank uses ~/Desktop</div>
      </div>

      <div class="card set-card">
        <div class="set-card__title">Permission mode</div>
        <div class="set-choices set-choices--col">
          ${PERMISSION_CHOICES.map((p) => `
            <button class="set-choice set-choice--wide${p.key === mode ? ' set-choice--active' : ''}${p.danger ? ' set-choice--danger' : ''}" data-mode="${p.key}">
              <div class="set-choice__title">${esc(p.title)}</div>
              <div class="set-choice__desc">${esc(p.desc)}</div>
            </button>
          `).join('')}
        </div>
      </div>

      <div class="card set-card">
        <div class="set-card__title">Claude Code binary</div>
        <div class="set-inline">
          <div class="set-binmeta">
            <div class="set-mono">${esc(info.claudeBin || '—')}</div>
            <div class="set-hint">${info.claudeVersion ? esc(info.claudeVersion) : 'not found'}</div>
          </div>
          <button class="btn" id="revealBtn">Reveal</button>
        </div>
      </div>
    `;

    const cwdInput = bodyEl.querySelector('#cwdInput');
    const cwdBtn = bodyEl.querySelector('#cwdSaveBtn');
    bindTextSave(cwdInput, cwdBtn, (val) => {
      saveConfig({ defaults: { cwd: val.trim() || null } }).then(() => saveNote(cwdBtn));
    });

    bodyEl.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.mode;
        if (key === 'bypassPermissions') {
          const ok = window.confirm('Bypass ALL permissions? Claude Code will be able to act without asking you first. This is dangerous — are you sure?');
          if (!ok) return;
        }
        saveConfig({ defaults: { permissionMode: key } });
      });
    });

    bodyEl.querySelector('#revealBtn').addEventListener('click', () => {
      window.agentic.openPath(parentDir(info.claudeBin));
    });
  }

  // ---------- Integrations ----------
  function refreshVault(force) {
    vaultState = { loading: true, text: '', error: false };
    renderVaultStatus();
    window.agentic.vaultGraph(force).then((g) => {
      if (g && g.error) {
        vaultState = { loading: false, text: g.error, error: true };
      } else {
        vaultState = { loading: false, text: `✓ ${g && g.noteCount != null ? g.noteCount : 0} notes indexed`, error: false };
      }
      renderVaultStatus();
    }).catch((e) => {
      vaultState = { loading: false, text: String(e && e.message || e), error: true };
      renderVaultStatus();
    });
  }

  function renderVaultStatus() {
    const elStatus = bodyEl.querySelector('#vaultStatus');
    if (!elStatus) return;
    elStatus.textContent = vaultState.loading ? 'checking vault…' : vaultState.text;
    elStatus.classList.toggle('set-status--error', !!vaultState.error);
    elStatus.classList.toggle('set-status--ok', !vaultState.error && !vaultState.loading && !!vaultState.text);
  }

  function renderIntegrations() {
    const vaultPath = cfg.vaultPath || '';
    bodyEl.innerHTML = `
      <div class="card set-card">
        <div class="set-card__title">Obsidian vault</div>
        <div class="set-inline">
          <input type="text" class="input set-input--grow" id="vaultInput" placeholder="/path/to/vault" value="${esc(vaultPath)}" />
          <button class="btn" id="vaultSaveBtn">Save</button>
        </div>
        <div class="set-status" id="vaultStatus"></div>
        <div class="set-hint">feeds the RAG tab</div>
      </div>

      <div class="card set-card">
        <div class="set-card__title">Scheduler</div>
        <div class="set-scheduler">
          <span class="set-dot set-dot--green"></span>
          <span>Task scheduler runs inside the app — fires only while Agentic OS is open. Always-on daemon (Pi 5) planned.</span>
        </div>
      </div>
    `;
    refreshVault(false);

    const vaultInput = bodyEl.querySelector('#vaultInput');
    const vaultBtn = bodyEl.querySelector('#vaultSaveBtn');
    bindTextSave(vaultInput, vaultBtn, (val) => {
      saveConfig({ vaultPath: val.trim() }).then(() => refreshVault(true));
    });
  }

  // ---------- Appearance ----------
  function renderAppearance() {
    const accent = cfg.appearance?.accent || '#d9743a';
    const costume = cfg.appearance?.costume || 'auto';
    const density = cfg.appearance?.density || 'comfortable';
    bodyEl.innerHTML = `
      <div class="card set-card">
        <div class="set-card__title">Accent color</div>
        <div class="set-swatches">
          ${ACCENTS.map((c) => `<button class="set-swatch${c.toLowerCase() === accent.toLowerCase() ? ' set-swatch--active' : ''}" data-accent="${c}"></button>`).join('')}
        </div>
        <div class="set-hint">shared with the JAKE tab's personalization panel</div>
      </div>

      <div class="card set-card">
        <div class="set-card__title">Crab costume</div>
        <div class="subtabs" id="costumeTabs">
          ${COSTUMES.map((c) => `<button class="subtab${c.key === costume ? ' subtab--active' : ''}" data-costume="${c.key}">${esc(c.label)}</button>`).join('')}
        </div>
      </div>

      <div class="card set-card">
        <div class="set-card__title">Layout density</div>
        <div class="subtabs" id="densityTabs">
          ${DENSITIES.map((d) => `<button class="subtab${d.key === density ? ' subtab--active' : ''}" data-density="${d.key}">${esc(d.label)}</button>`).join('')}
        </div>
      </div>
    `;

    bodyEl.querySelectorAll('[data-accent]').forEach((btn) => {
      btn.style.background = btn.dataset.accent;
      btn.addEventListener('click', () => saveConfig({ appearance: { accent: btn.dataset.accent } }));
    });
    bodyEl.querySelectorAll('[data-costume]').forEach((btn) => {
      btn.addEventListener('click', () => saveConfig({ appearance: { costume: btn.dataset.costume } }));
    });
    bodyEl.querySelectorAll('[data-density]').forEach((btn) => {
      btn.addEventListener('click', () => saveConfig({ appearance: { density: btn.dataset.density } }));
    });
  }

  // ---------- Notifications ----------
  function renderNotifications() {
    const n = cfg.notifications || {};
    bodyEl.innerHTML = `
      <div class="card set-card">
        <div class="set-switchrow">
          <span>Scheduled task finished</span>
          <label class="switch"><input type="checkbox" id="notifyDone" ${n.taskDone ? 'checked' : ''}><span class="switch__track"></span></label>
        </div>
        <div class="set-switchrow">
          <span>Scheduled task FAILED</span>
          <label class="switch"><input type="checkbox" id="notifyFailed" ${n.taskFailed ? 'checked' : ''}><span class="switch__track"></span></label>
        </div>
      </div>

      <div class="card set-card">
        <div class="set-card__title">Cost threshold</div>
        <div class="set-inline">
          <input type="number" min="0" step="1" class="input" id="costInput" value="${esc(n.costThresholdUsd ?? 0)}" />
          <span class="set-hint">$/week · 0 = off</span>
        </div>
        <div class="set-hint">warning banner coming with the daemon</div>
      </div>
    `;
    bodyEl.querySelector('#notifyDone').addEventListener('change', (e) => {
      saveConfig({ notifications: { taskDone: e.target.checked } });
    });
    bodyEl.querySelector('#notifyFailed').addEventListener('change', (e) => {
      saveConfig({ notifications: { taskFailed: e.target.checked } });
    });
    const costInput = bodyEl.querySelector('#costInput');
    bindTextSave(costInput, null, (val) => {
      const num = Math.max(0, parseFloat(val) || 0);
      saveConfig({ notifications: { costThresholdUsd: num } });
    });
  }

  // ---------- Data & Privacy ----------
  function renderData() {
    bodyEl.innerHTML = `
      <div class="card set-card">
        <div class="set-card__title">Everything is local.</div>
        <div class="set-pathrow">
          <div class="set-pathrow__meta"><span class="mono-label">USER DATA</span><div class="set-mono">${esc(info.userData || '—')}</div></div>
          <button class="btn" id="openUserData">Open</button>
        </div>
        <div class="set-pathrow">
          <div class="set-pathrow__meta"><span class="mono-label">CONFIG FILE</span><div class="set-mono">${esc(info.configPath || '—')}</div></div>
          <button class="btn" id="openConfigFile">Open</button>
        </div>
        <div class="set-hint">session history JSONL lives in userData</div>
      </div>

      <div class="card set-card">
        <div class="set-card__title">History retention</div>
        <div class="set-inline">
          <input type="number" min="0" step="1" class="input" id="retentionInput" value="${esc(cfg.historyRetentionDays ?? 90)}" />
          <span class="set-hint">days · 0 = keep forever</span>
          <button class="btn" id="retentionSaveBtn">Save</button>
        </div>
      </div>
    `;
    bodyEl.querySelector('#openUserData').addEventListener('click', () => window.agentic.openPath(info.userData));
    bodyEl.querySelector('#openConfigFile').addEventListener('click', () => window.agentic.openPath(info.configPath));
    const retentionInput = bodyEl.querySelector('#retentionInput');
    const retentionBtn = bodyEl.querySelector('#retentionSaveBtn');
    bindTextSave(retentionInput, retentionBtn, (val) => {
      const num = Math.max(0, parseInt(val, 10) || 0);
      saveConfig({ historyRetentionDays: num }).then(() => saveNote(retentionBtn));
    });
  }

  // ---------- Advanced ----------
  function renderAdvanced() {
    bodyEl.innerHTML = `
      <div class="card set-card">
        <div class="set-card__title">Raw config</div>
        <div class="set-inline">
          <button class="btn" id="openRawConfig">Open raw config</button>
          <span class="set-hint">edits hot-reload on next launch only</span>
        </div>
      </div>

      <div class="card set-card">
        <div class="set-card__title">Versions</div>
        <div class="set-versions">
          <div><span class="mono-label">APP</span><div class="set-mono">${esc(info.appVersion || '—')}</div></div>
          <div><span class="mono-label">ELECTRON</span><div class="set-mono">${esc(info.electron || '—')}</div></div>
          <div><span class="mono-label">NODE</span><div class="set-mono">${esc(info.node || '—')}</div></div>
          <div><span class="mono-label">CLAUDE CODE</span><div class="set-mono">${esc(info.claudeVersion || '—')}</div></div>
        </div>
      </div>

      <div class="card set-card">
        <div class="set-card__title">Reset</div>
        <button class="btn btn--danger" id="resetAppearanceBtn">Reset appearance to defaults</button>
      </div>
    `;
    bodyEl.querySelector('#openRawConfig').addEventListener('click', () => window.agentic.openPath(info.configPath));
    const resetBtn = bodyEl.querySelector('#resetAppearanceBtn');
    resetBtn.addEventListener('click', () => {
      saveConfig({ appearance: { accent: '#d9743a', density: 'comfortable', costume: 'auto' } })
        .then(() => saveNote(resetBtn, 'Reset ✓'));
    });
  }

  window.registerPage('settings', { init, show });
})();
