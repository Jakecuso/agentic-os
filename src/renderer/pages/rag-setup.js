// Vault setup wizard — overlays the RAG page on first run; reachable any time
// via the "vault" pill. Three steps: pick vault → memory folders → teach Claude.
// Close any time: ✕, click outside, or Escape.
(function () {
  let overlay = null;
  let pill = null;
  let insp = null;         // last inspect() result
  let chosenPath = null;

  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const base = (p) => (p || '').split('/').filter(Boolean).pop() || '?';

  function ensurePill() {
    if (pill) return;
    pill = document.createElement('button');
    pill.className = 'ragsetup-pill';
    pill.textContent = '⚙ vault';
    pill.title = 'Change vault / memory setup';
    pill.addEventListener('click', () => open());
    document.body.appendChild(pill);
    pill.hidden = true;
    window.agentic.getConfig().then((c) => setPillLabel(c.vaultPath));
    window.bus.on('config', (c) => setPillLabel(c.vaultPath));
  }
  function setPillLabel(vaultPath) {
    if (pill) pill.textContent = '⚙ vault · ' + base(vaultPath);
  }

  function ensureOverlay() {
    if (overlay) return;
    overlay = document.createElement('div');
    overlay.className = 'ragsetup-overlay';
    document.body.appendChild(overlay);
    // click outside the panel closes
    overlay.addEventListener('mousedown', (e) => {
      if (e.target === overlay) close();
    });
    // delegated close — survives every re-render, capture phase so nothing can swallow it
    overlay.addEventListener('click', (e) => {
      if (e.target.closest('[data-act=close]')) close();
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && overlay && !overlay.hidden) close();
    });
  }

  function panelShell(bodyHtml) {
    return `
      <div class="ragsetup-panel">
        <div class="ragsetup-head">
          <div>
            <h2>Vault memory setup</h2>
            <p>Pick your vault, give Claude folders to write to, then teach it — permanently — to file what it learns there and keep it tidy. Re-run any time to change the vault.</p>
          </div>
          <button class="ragsetup-close" data-act="close" title="Close (Esc)">✕</button>
        </div>
        ${bodyHtml}
      </div>`;
  }

  async function open() {
    ensureOverlay();
    overlay.hidden = false;
    overlay.innerHTML = panelShell('<div class="ragsetup-loading">reading your vault…</div>');
    insp = await window.agentic.vaultSetupInspect(chosenPath);
    if (overlay.hidden) return; // closed while loading
    chosenPath = insp.path;
    render();
  }

  function close() {
    if (overlay) overlay.hidden = true;
  }

  function render() {
    const foldersOk = insp.exists && insp.folders.every((f) => f.exists);
    const soulDone = insp.claudeMd.hasBlock && insp.claudeMd.current; // block exists AND points at this vault
    const staleBlock = insp.claudeMd.hasBlock && !insp.claudeMd.current;
    const missing = insp.folders.filter((f) => !f.exists).map((f) => f.name);

    overlay.innerHTML = panelShell(`
        <div class="ragsetup-step">
          <div class="ragsetup-step__num ${insp.exists ? 'is-done' : ''}">1</div>
          <div class="ragsetup-step__body">
            <h3>Choose your vault</h3>
            <div class="ragsetup-row">
              <span class="ragsetup-path">${esc(chosenPath)}</span>
              <button class="btn btn--small" data-act="pick">Change…</button>
            </div>
            <div class="ragsetup-status ${insp.exists ? 'is-ok' : 'is-warn'}">
              ${insp.exists
                ? `✓ found · ${insp.noteCount} notes${insp.isObsidian ? ' · Obsidian vault' : ''}`
                : '✕ folder not found — pick an existing vault or an empty folder to start one'}
            </div>
          </div>
        </div>

        <div class="ragsetup-step">
          <div class="ragsetup-step__num ${foldersOk ? 'is-done' : ''}">2</div>
          <div class="ragsetup-step__body">
            <h3>Memory folders</h3>
            <p class="ragsetup-hint">Claude files what it finds into these — research, project notes, things it learns about you, and an Inbox for anything unsorted.</p>
            <div class="ragsetup-folders">
              ${insp.folders.map((f) => `<span class="ragsetup-folder ${f.exists ? 'is-ok' : ''}">${f.exists ? '✓' : '+'} ${esc(f.name)}/</span>`).join('')}
            </div>
            ${foldersOk
              ? '<div class="ragsetup-status is-ok">✓ all memory folders exist</div>'
              : `<button class="btn btn--primary btn--small" data-act="scaffold" ${insp.exists ? '' : 'disabled'}>Create ${missing.length} missing folder${missing.length === 1 ? '' : 's'}</button>`}
          </div>
        </div>

        <div class="ragsetup-step">
          <div class="ragsetup-step__num ${soulDone ? 'is-done' : ''}">3</div>
          <div class="ragsetup-step__body">
            <h3>Teach Claude</h3>
            <p class="ragsetup-hint">Adds a managed block to <span class="ragsetup-mono">~/CLAUDE.md</span> — the file every Claude Code session reads first. From then on, terminal or app, Claude always files what it learns into this vault and cleans it up as it goes. Re-running updates the same block (a backup is saved first).</p>
            ${staleBlock ? '<div class="ragsetup-status is-warn">! Claude currently points at a different vault — update below to switch it</div>' : ''}
            <pre class="ragsetup-preview">${esc(insp.soulPreview)}</pre>
            <div class="ragsetup-actions">
              <button class="btn btn--primary" data-act="soul" ${insp.exists ? '' : 'disabled'}>${insp.claudeMd.hasBlock ? 'Update Claude’s memory' : 'Write to Claude’s memory'}</button>
              <span class="ragsetup-soul-status" id="ragsetupSoulStatus">${soulDone ? '✓ Claude knows about this vault' : ''}</span>
            </div>
          </div>
        </div>

        <div class="ragsetup-foot">
          <span>${insp.setup?.completed ? 'set up ' + new Date(insp.setup.soulWrittenAt).toLocaleDateString() : 'not finished yet'}</span>
          <span class="ragsetup-foot__btns">
            <button class="btn" data-act="close">Close</button>
            <button class="btn btn--primary" data-act="finish" ${soulDone && insp.exists ? '' : 'disabled'}>Done</button>
          </span>
        </div>`);

    overlay.querySelector('[data-act=pick]').addEventListener('click', async () => {
      const p = await window.agentic.vaultSetupPick();
      if (p) {
        chosenPath = p;
        insp = await window.agentic.vaultSetupInspect(p);
        render();
      }
    });
    const scaffoldBtn = overlay.querySelector('[data-act=scaffold]');
    if (scaffoldBtn) scaffoldBtn.addEventListener('click', async () => {
      scaffoldBtn.disabled = true;
      scaffoldBtn.textContent = 'creating…';
      await window.agentic.vaultSetupScaffold(chosenPath);
      insp = await window.agentic.vaultSetupInspect(chosenPath);
      render();
    });
    overlay.querySelector('[data-act=soul]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'writing…';
      const res = await window.agentic.vaultSetupWriteSoul(chosenPath);
      insp = await window.agentic.vaultSetupInspect(chosenPath);
      render();
      const st = overlay.querySelector('#ragsetupSoulStatus');
      if (st && !res.ok) st.textContent = res.errors.join(' · ');
    });
    overlay.querySelector('[data-act=finish]').addEventListener('click', () => {
      close();
      // refresh the graph through the RAG page's own Reindex path
      const btns = [...document.querySelectorAll('#page-rag button')];
      const reindex = btns.find((b) => /reindex/i.test(b.textContent));
      if (reindex) reindex.click();
    });
  }

  // Pill visibility + first-run auto-open
  let autoOpened = false;
  window.bus.on('page', async (name) => {
    ensurePill();
    pill.hidden = name !== 'rag';
    if (name === 'rag' && !autoOpened) {
      autoOpened = true;
      const cfg = await window.agentic.getConfig();
      if (!cfg.vaultSetup?.completed) open();
    }
  });
})();
