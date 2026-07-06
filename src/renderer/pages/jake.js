// JAKE / ME page — identity, "what Claude thinks about you", and personalization.
(function () {
  const ACCENTS = ['#d9743a', '#4f83b8', '#3f9e4d', '#8461c5', '#2e9e8f', '#c14434'];
  const PRESETS = [
    { name: 'Crab Orange', accent: '#d9743a', dot2: '#4f83b8' },
    { name: 'Deep Sea', accent: '#2e9e8f', dot2: '#8461c5' },
    { name: 'Forest', accent: '#3f9e4d', dot2: '#c14434' },
  ];
  const COSTUMES = [
    { id: 'auto', label: 'Auto' },
    { id: 'none', label: 'None' },
    { id: 'party', label: 'Party' },
    { id: 'santa', label: 'Santa' },
  ];
  const DENSITIES = [
    { id: 'comfortable', label: 'Comfortable' },
    { id: 'compact', label: 'Compact' },
  ];
  const DETAIL_ORDER = ['role', 'currentProject', 'primaryTools', 'outputStyle', 'knowledgeBase'];
  const DETAIL_LABELS = {
    role: 'ROLE',
    currentProject: 'CURRENT PROJECT',
    primaryTools: 'PRIMARY TOOLS',
    outputStyle: 'OUTPUT STYLE',
    knowledgeBase: 'KNOWLEDGE BASE',
  };

  function labelize(key) {
    if (DETAIL_LABELS[key]) return DETAIL_LABELS[key];
    return key.replace(/([A-Z])/g, ' $1').replace(/^./, (s) => s.toUpperCase()).toUpperCase().trim();
  }
  function camelize(str) {
    return str.trim().toLowerCase().split(/\s+/).filter(Boolean)
      .map((w, i) => (i === 0 ? w : w[0].toUpperCase() + w.slice(1))).join('');
  }
  function timeAgo(ms) {
    if (!ms) return '';
    const diff = Date.now() - ms;
    const m = Math.floor(diff / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return m + 'm ago';
    const h = Math.floor(m / 60);
    if (h < 24) return h + 'h ago';
    const d = Math.floor(h / 24);
    return d + 'd ago';
  }
  function tagClass(tag) {
    const t = String(tag || '').toLowerCase();
    if (['style', 'habit', 'milestone', 'tool', 'fun'].includes(t)) return 'jake-tag jake-tag--' + t;
    return 'jake-tag jake-tag--default';
  }
  function esc(s) {
    return String(s == null ? '' : s);
  }

  window.registerPage('jake', {
    init(el) {
      let cfg = null;
      let profile = { summary: '', facts: [], details: {}, interests: [], generatedAt: null };
      let generating = false;
      let addingDetail = false;
      let addingInterest = false;

      el.innerHTML = `
        <div class="jake-wrap">
          <div class="jake-main">
            <div class="card jake-namebar" id="jkNameBar">
              <div class="jake-namebar__avatar" id="jkAvatar"></div>
              <input type="text" class="jake-namebar__input" id="jkNameInput" placeholder="what should I call you?" />
              <span class="jake-namebar__hint" id="jkNameHint"></span>
            </div>

            <div class="card jake-summary" id="jkSummaryCard"></div>

            <div>
              <div class="jake-section-head">
                <h3>Things it noticed</h3>
                <span class="jake-section-sub" id="jkFactsSub"></span>
              </div>
              <div class="jake-facts" id="jkFactsGrid"></div>
            </div>

            <div>
              <div class="jake-section-head">
                <h3>What it's tracking</h3>
                <span class="jake-section-sub">editable — corrections write back to memory</span>
              </div>
              <div class="card jake-details" id="jkDetailsCard"></div>
            </div>

            <div>
              <div class="jake-section-head"><h3>Likes &amp; interests</h3></div>
              <div class="jake-chips" id="jkInterestsRow"></div>
            </div>

            <div class="jake-banner">
              <span class="jake-banner__icon">&#8646;</span>
              <p>This is a <strong>two-way mirror</strong>. Everything here is what Claude actually uses as context — edit or delete anything wrong and it writes straight back into your memory files.</p>
            </div>
          </div>

          <aside class="jake-side">
            <span class="mono-label">PERSONALIZATION</span>
            <div class="card jake-crabcard">
              <div class="jake-crabcard__stage"><canvas id="jkCrab" width="112" height="90"></canvas></div>
              <div class="jake-crabcard__caption">your crab, retinted live</div>
            </div>

            <div class="jake-control">
              <span class="jake-control__label">Accent color</span>
              <div class="jake-swatches" id="jkSwatches"></div>
              <span class="jake-control__caption">retints the app, the crab, and the vault graph</span>
            </div>

            <div class="jake-control">
              <span class="jake-control__label">Theme presets</span>
              <div class="jake-presets" id="jkPresets"></div>
            </div>

            <div class="jake-control">
              <span class="jake-control__label">Crab costume</span>
              <div class="jake-seg" id="jkCostumeSeg"></div>
            </div>

            <div class="jake-control">
              <span class="jake-control__label">Density</span>
              <div class="jake-seg" id="jkDensitySeg"></div>
            </div>
          </aside>
        </div>
      `;

      const $ = (sel, root) => (root || el).querySelector(sel);
      const nameBar = $('#jkNameBar');
      const avatar = $('#jkAvatar');
      const nameInput = $('#jkNameInput');
      const nameHint = $('#jkNameHint');
      const summaryCard = $('#jkSummaryCard');
      const factsSub = $('#jkFactsSub');
      const factsGrid = $('#jkFactsGrid');
      const detailsCard = $('#jkDetailsCard');
      const interestsRow = $('#jkInterestsRow');
      const swatchesRow = $('#jkSwatches');
      const presetsRow = $('#jkPresets');
      const costumeSeg = $('#jkCostumeSeg');
      const densitySeg = $('#jkDensitySeg');

      const crab = new window.PixelCrab($('#jkCrab'), { scale: 6, costume: 'auto' });

      // ---------- name bar ----------
      function renderNameBar() {
        const named = cfg.userName && cfg.userName !== 'ME';
        if (document.activeElement !== nameInput) nameInput.value = named ? cfg.userName : '';
        avatar.textContent = named ? cfg.userName.trim()[0].toUpperCase() : '';
        avatar.classList.toggle('jake-namebar__avatar--empty', !named);
        nameHint.textContent = named ? 'click to rename ✎' : '';
      }
      async function saveName() {
        const v = nameInput.value.trim();
        if (!v || v === cfg.userName) return;
        cfg = await window.agentic.setConfig({ userName: v });
        renderNameBar();
      }
      nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); nameInput.blur(); }
      });
      nameInput.addEventListener('blur', saveName);
      nameBar.addEventListener('click', (e) => { if (e.target !== nameInput) nameInput.focus(); });

      // ---------- summary card ----------
      function renderSummary() {
        if (generating) {
          summaryCard.innerHTML = `
            <div class="jake-summary__head">
              <span class="jake-summary__title"><span class="jake-dot"></span>What Claude thinks about you</span>
              <button class="btn btn--small" id="jkRegen" disabled>&#8635; Regenerate</button>
            </div>
            <div class="jake-summary__text jake-summary__text--loading">
              <span class="pulse-dot pulse-dot--amber"></span> reading your context…
            </div>
          `;
          return;
        }
        if (!profile.generatedAt) {
          summaryCard.innerHTML = `
            <div class="jake-empty">
              <span class="jake-summary__title"><span class="jake-dot"></span>What Claude thinks about you</span>
              <p>Nothing generated yet. Claude can read your CLAUDE.md, memory files, and profile doc to write a short summary of who you are — and notice a few things along the way.</p>
              <button class="btn btn--primary btn--small" id="jkGenerate">Generate my profile</button>
              <div class="jake-summary__error" id="jkGenError"></div>
            </div>
          `;
          $('#jkGenerate', summaryCard).addEventListener('click', doGenerate);
          return;
        }
        summaryCard.innerHTML = `
          <div class="jake-summary__head">
            <span class="jake-summary__title"><span class="jake-dot"></span>What Claude thinks about you</span>
            <button class="btn btn--small" id="jkRegen">&#8635; Regenerate</button>
          </div>
          <p class="jake-summary__text">${esc(profile.summary) || '<em>no summary yet</em>'}</p>
          <div class="jake-summary__meta">generated ${timeAgo(profile.generatedAt)} · from CLAUDE.md, memory, Obsidian vault</div>
          <div class="jake-summary__error" id="jkGenError"></div>
        `;
        $('#jkRegen', summaryCard).addEventListener('click', doGenerate);
      }

      async function doGenerate() {
        generating = true;
        renderSummary();
        const res = await window.agentic.profileGenerate();
        generating = false;
        if (res && res.error) {
          renderSummary();
          const errEl = $('#jkGenError', summaryCard);
          if (errEl) errEl.textContent = 'couldn\'t generate: ' + res.error;
          return;
        }
        profile = res;
        renderSummary();
        renderFacts();
        renderDetails();
        renderInterests();
      }

      // ---------- fun facts ----------
      function renderFacts() {
        const facts = profile.facts || [];
        factsSub.textContent = facts.length ? `${facts.length} observation${facts.length === 1 ? '' : 's'}, some serious, some not` : '';
        if (!facts.length) {
          factsGrid.innerHTML = `<div class="jake-facts__empty">generate your profile to see what it noticed</div>`;
          return;
        }
        factsGrid.innerHTML = facts.map((f) => `
          <div class="card jake-fact">
            <span class="${tagClass(f.tag)}">${esc(f.tag).toUpperCase()}</span>
            <span class="jake-fact__text">${esc(f.text)}</span>
          </div>
        `).join('');
      }

      // ---------- details / "what it's tracking" ----------
      function currentDetailKeys() {
        const details = profile.details || {};
        const extra = Object.keys(details).filter((k) => !DETAIL_ORDER.includes(k));
        return [...DETAIL_ORDER, ...extra];
      }

      async function commitDetails(newDetails) {
        const res = await window.agentic.profileSave({ details: newDetails });
        profile = res.profile;
        renderDetails();
      }

      function renderDetails() {
        const details = profile.details || {};
        const keys = currentDetailKeys();
        const rows = keys.map((key) => {
          const val = details[key] || '';
          const removable = !DETAIL_ORDER.includes(key);
          return `
            <div class="jake-details__row" data-key="${esc(key)}">
              <span class="jake-details__label">${esc(labelize(key))}</span>
              <span class="jake-details__value${val ? '' : ' jake-details__value--placeholder'}" data-key="${esc(key)}">${esc(val) || 'click to fill in…'}</span>
              ${removable ? `<button class="jake-details__del" data-key="${esc(key)}" title="remove">&times;</button>` : '<span class="jake-details__del-spacer"></span>'}
            </div>
          `;
        }).join('');
        detailsCard.innerHTML = rows + `
          <div class="jake-details__addrow" id="jkAddDetailRow">
            <span class="jake-details__addrow-icon">+</span>
            <span>add something Claude should always know…</span>
          </div>
        `;

        detailsCard.querySelectorAll('.jake-details__value').forEach((span) => {
          span.addEventListener('click', () => {
            const key = span.dataset.key;
            const input = document.createElement('input');
            input.className = 'jake-details__edit';
            input.value = details[key] || '';
            span.replaceWith(input);
            input.focus();
            input.select();
            const commit = () => {
              const newDetails = { ...details, [key]: input.value.trim() };
              commitDetails(newDetails);
            };
            input.addEventListener('keydown', (e) => {
              if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
              if (e.key === 'Escape') { renderDetails(); }
            });
            input.addEventListener('blur', commit);
          });
        });
        detailsCard.querySelectorAll('.jake-details__del').forEach((btn) => {
          btn.addEventListener('click', () => {
            const key = btn.dataset.key;
            const newDetails = { ...details };
            delete newDetails[key];
            commitDetails(newDetails);
          });
        });

        const addRow = $('#jkAddDetailRow', detailsCard);
        addRow.addEventListener('click', () => {
          if (addingDetail) return;
          addingDetail = true;
          addRow.outerHTML = `
            <div class="jake-details__addform" id="jkAddDetailForm">
              <input class="input jake-details__addform-label" id="jkAddDetailLabel" placeholder="label, e.g. Robotics stack" />
              <input class="input jake-details__addform-value" id="jkAddDetailValue" placeholder="value" />
              <button class="btn btn--small btn--primary" id="jkAddDetailSave">Save</button>
            </div>
          `;
          const labelInput = $('#jkAddDetailLabel', detailsCard);
          const valueInput = $('#jkAddDetailValue', detailsCard);
          const save = async () => {
            const label = labelInput.value.trim();
            const value = valueInput.value.trim();
            addingDetail = false;
            if (!label || !value) { renderDetails(); return; }
            const key = camelize(label);
            await commitDetails({ ...details, [key]: value });
          };
          $('#jkAddDetailSave', detailsCard).addEventListener('click', save);
          valueInput.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); save(); }
            if (e.key === 'Escape') { addingDetail = false; renderDetails(); }
          });
          labelInput.focus();
        });
      }

      // ---------- likes & interests ----------
      async function commitInterests(newList) {
        const res = await window.agentic.profileSave({ interests: newList });
        profile = res.profile;
        renderInterests();
      }

      function renderInterests() {
        const list = profile.interests || [];
        interestsRow.innerHTML = list.map((it) => `
          <span class="jake-chip" data-val="${esc(it)}">
            <span>${esc(it)}</span>
            <button class="jake-chip__x" data-val="${esc(it)}" title="remove">&times;</button>
          </span>
        `).join('') + `<span class="jake-chip jake-chip--add" id="jkAddInterest">+ add</span>`;

        interestsRow.querySelectorAll('.jake-chip__x').forEach((btn) => {
          btn.addEventListener('click', () => {
            const next = list.filter((v) => v !== btn.dataset.val);
            commitInterests(next);
          });
        });

        const addChip = $('#jkAddInterest', interestsRow);
        addChip.addEventListener('click', () => {
          if (addingInterest) return;
          addingInterest = true;
          const input = document.createElement('input');
          input.className = 'jake-chip__input';
          input.placeholder = 'new interest…';
          addChip.replaceWith(input);
          input.focus();
          const commit = () => {
            addingInterest = false;
            const v = input.value.trim();
            if (!v || list.some((x) => x.toLowerCase() === v.toLowerCase())) { renderInterests(); return; }
            commitInterests([...list, v]);
          };
          input.addEventListener('keydown', (e) => {
            if (e.key === 'Enter') { e.preventDefault(); input.blur(); }
            if (e.key === 'Escape') { addingInterest = false; renderInterests(); }
          });
          input.addEventListener('blur', commit);
        });
      }

      // ---------- personalization ----------
      function renderSwatches() {
        const acc = (cfg.appearance && cfg.appearance.accent) || '#d9743a';
        swatchesRow.innerHTML = '';
        ACCENTS.forEach((hex) => {
          const btn = document.createElement('button');
          btn.className = 'jake-swatch' + (hex.toLowerCase() === acc.toLowerCase() ? ' jake-swatch--active' : '');
          btn.style.background = hex;
          btn.title = hex;
          btn.addEventListener('click', () => setAccent(hex));
          swatchesRow.appendChild(btn);
        });
      }
      function renderPresets() {
        const acc = ((cfg.appearance && cfg.appearance.accent) || '#d9743a').toLowerCase();
        presetsRow.innerHTML = '';
        PRESETS.forEach((p) => {
          const btn = document.createElement('button');
          btn.className = 'jake-preset' + (p.accent.toLowerCase() === acc ? ' jake-preset--active' : '');
          const dots = document.createElement('span');
          dots.className = 'jake-preset__dots';
          const d1 = document.createElement('span');
          d1.className = 'jake-preset__dot';
          d1.style.background = p.accent;
          const d2 = document.createElement('span');
          d2.className = 'jake-preset__dot';
          d2.style.background = p.dot2;
          dots.appendChild(d1);
          dots.appendChild(d2);
          const name = document.createElement('span');
          name.className = 'jake-preset__name';
          name.textContent = p.name;
          btn.appendChild(dots);
          btn.appendChild(name);
          btn.addEventListener('click', () => setAccent(p.accent));
          presetsRow.appendChild(btn);
        });
      }
      async function setAccent(hex) {
        cfg = await window.agentic.setConfig({ appearance: { accent: hex } });
        renderSwatches();
        renderPresets();
      }
      function renderCostumeSeg() {
        const cur = (cfg.appearance && cfg.appearance.costume) || 'auto';
        costumeSeg.innerHTML = '';
        COSTUMES.forEach((c) => {
          const btn = document.createElement('button');
          btn.className = 'jake-seg__btn' + (c.id === cur ? ' jake-seg__btn--active' : '');
          btn.textContent = c.label;
          btn.addEventListener('click', async () => {
            cfg = await window.agentic.setConfig({ appearance: { costume: c.id } });
            renderCostumeSeg();
          });
          costumeSeg.appendChild(btn);
        });
      }
      function renderDensitySeg() {
        const cur = (cfg.appearance && cfg.appearance.density) || 'comfortable';
        densitySeg.innerHTML = '';
        DENSITIES.forEach((d) => {
          const btn = document.createElement('button');
          btn.className = 'jake-seg__btn' + (d.id === cur ? ' jake-seg__btn--active' : '');
          btn.textContent = d.label;
          btn.addEventListener('click', async () => {
            cfg = await window.agentic.setConfig({ appearance: { density: d.id } });
            renderDensitySeg();
          });
          densitySeg.appendChild(btn);
        });
      }
      function renderPersonalization() {
        renderSwatches();
        renderPresets();
        renderCostumeSeg();
        renderDensitySeg();
      }

      // ---------- boot + sync ----------
      window.agentic.getConfig().then((c) => {
        cfg = c;
        profile = c.profile || profile;
        renderNameBar();
        renderSummary();
        renderFacts();
        renderDetails();
        renderInterests();
        renderPersonalization();
      });

      window.bus.on('config', (c) => {
        cfg = c;
        crab.setAccent((c.appearance && c.appearance.accent) || '#d9743a');
        crab.setCostume((c.appearance && c.appearance.costume) || 'auto');
        renderNameBar();
        renderPersonalization();
      });
    },
  });
})();
