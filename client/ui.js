/**
 * ui.js
 * -----
 * UI controller for the VICE HUB offline-first client.
 */

(function () {
  'use strict';

  const el = (id) => document.getElementById(id);

  // Navigation tabs
  const tabs = document.querySelectorAll('.tab');
  const views = document.querySelectorAll('.view');
  function showView(name) {
    tabs.forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    views.forEach((v) => v.classList.toggle('hidden', v.id !== 'view-' + name));
  }
  tabs.forEach((t) => t.addEventListener('click', () => showView(t.dataset.tab)));

  const statusEl = el('status-indicator');
  const metaEl = el('meta');
  const btnSync = el('btn-sync');
  const footerText = el('footer-text');

  // ---------- Update status badge ----------
  function setStatus(online, text) {
    ViceHub.online = online;
    statusEl.textContent = text || (online ? 'Online' : 'Offline (cached)');
    statusEl.className = 'status ' + (online ? 'online' : 'offline');
  }

  window.addEventListener('online', () => setStatus(true, 'Online — syncing&hellip;'));
  window.addEventListener('offline', () => setStatus(false, 'Offline (cached data)'));

  // ---------- Sync / update ----------
  btnSync.addEventListener('click', async () => {
    btnSync.disabled = true;
    btnSync.textContent = 'Syncing&hellip;';
    try {
      const result = await ViceHub.sync();
      if (result.offline) {
        setStatus(false, 'Offline (cached data)');
        alert('You are offline. Showing cached data. Go online to sync updates.');
      } else {
        setStatus(true, 'Online');
        metaEl.textContent = `v${ViceHub.manifest.dataset_version}  •  updated ${ViceHub.manifest.updated_on}`;
        alert(`Sync complete.\nUpdated: ${result.updated.join(', ') || 'none'}\nAlready current: ${result.skipped.join(', ') || 'none'}`);
        loadModulesView();
      }
    } catch (e) {
      alert('Sync failed: ' + e.message);
    } finally {
      btnSync.disabled = false;
      btnSync.textContent = 'Sync / Update';
    }
  });

  // ---------- Modules view ----------
  async function loadModulesView() {
    const listEl = el('module-list');
    const countEl = el('mod-count');
    const filterEl = el('mod-filter');
    listEl.innerHTML = '<div class="empty">Loading modules&hellip;</div>';

    try {
      await ViceHub.ensureReady();
      const resp = await fetch('http://localhost:3000/api/modules');
      const data = await resp.json();

      const render = (modules) => {
        countEl.textContent = `${modules.length} module${modules.length !== 1 ? 's' : ''}`;
        listEl.innerHTML = '';
        if (modules.length === 0) {
          listEl.innerHTML = '<div class="empty">No modules found.</div>';
          return;
        }
        for (const m of modules) {
          const card = document.createElement('div');
          card.className = 'card';
          const kb = (m.size_bytes / 1024).toFixed(1);
          card.innerHTML = `
            <h3>${escapeHtml(m.name)}</h3>
            <div class="meta">
              <span>${kb} KB</span>
              <span>${m.item_count} items</span>
              <span>${m.sha256.slice(0, 12)}&hellip;</span>
            </div>
            <div class="actions">
              <button class="btn" data-action="browse" data-module="${escapeAttr(m.name)}">Browse</button>
            </div>
          `;
          card.querySelector('button').addEventListener('click', () => browseModule(m.name));
          listEl.appendChild(card);
        }
      };

      render(data.modules);

      filterEl.addEventListener('input', () => {
        const term = filterEl.value.toLowerCase();
        const filtered = data.modules.filter((m) => m.name.toLowerCase().includes(term));
        render(filtered);
      });

      setStatus(navigator.onLine, navigator.onLine ? 'Online' : 'Offline (cached)');
      if (ViceHub.manifest) {
        metaEl.textContent = `v${ViceHub.manifest.dataset_version}  •  updated ${ViceHub.manifest.updated_on}`;
      }
      footerText.textContent = `VICE HUB API v${ViceHub.manifest ? ViceHub.manifest.dataset_version : '?'} • offline-first • versioned modules`;
    } catch (e) {
      listEl.innerHTML = '<div class="empty">Could not load modules. Is the API running?</div>';
      setStatus(false, 'Offline (cached)');
    }
  }

  async function browseModule(moduleName) {
    showView('modules'); // stay on modules, but we render a sub-list below
    const listEl = el('module-list');
    listEl.innerHTML = '<div class="empty">Loading items&hellip;</div>';

    try {
      const data = await ViceHub.getModule(moduleName, { limit: 50, offset: 0 });
      renderItemList(listEl, data, moduleName);
    } catch (e) {
      listEl.innerHTML = '<div class="empty">Failed to load: ' + escapeHtml(e.message) + '</div>';
    }
  }

  function renderItemList(container, page, moduleName) {
    container.innerHTML = '';
    if (!page.results || page.results.length === 0) {
      container.innerHTML = '<div class="empty">No items.</div>';
      return;
    }
    for (const item of page.results) {
      const card = document.createElement('div');
      card.className = 'card';
      const typeTag = item.type ? `<span class="tag ${escapeAttr(item.type)}">${escapeHtml(item.type)}</span>` : '';
      const char = item.playable_character ? `<span class="tag">🎭 ${escapeHtml(item.playable_character)}</span>` : '';
      card.innerHTML = `
        <h3>${typeTag} ${escapeHtml(item.title || item.id)} ${char}</h3>
        <div class="meta">
          <span id="mod-${item.id}">module: ${escapeHtml(moduleName)}</span>
        </div>
        <div class="actions">
          <button class="btn" data-action="view" data-id="${escapeAttr(item.id)}" data-module="${escapeAttr(moduleName)}">View</button>
        </div>
      `;
      card.querySelector('button').addEventListener('click', () => openItem(moduleName, item.id));
      container.appendChild(card);
    }

    // pagination controls
    const pag = document.createElement('div');
    pag.className = 'pagination';
    if (page.offset > 0) {
      const b = document.createElement('button');
      b.className = 'btn'; b.textContent = 'Prev';
      b.addEventListener('click', () => loadPage(moduleName, page.limit, Math.max(0, page.offset - page.limit)));
      pag.appendChild(b);
    }
    if (page.has_more) {
      const b = document.createElement('button');
      b.className = 'btn'; b.textContent = 'Next';
      b.addEventListener('click', () => loadPage(moduleName, page.limit, page.offset + page.limit));
      pag.appendChild(b);
    }
    container.appendChild(pag);
  }

  async function loadPage(moduleName, limit, offset) {
    try {
      const data = await ViceHub.getModule(moduleName, { limit, offset });
      const listEl = el('module-list');
      renderItemList(listEl, data, moduleName);
      listEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      alert('Load failed: ' + e.message);
    }
  }

  async function openItem(moduleName, id) {
    try {
      const result = await ViceHub.getItem(moduleName, id);
      const item = result.item;
      const body = el('modal-body');
      body.innerHTML = itemDetailHtml(item, moduleName);
      el('modal').classList.remove('hidden');
    } catch (e) {
      alert('Could not load item: ' + e.message);
    }
  }

  function itemDetailHtml(item, moduleName) {
    const rows = [];
    for (const [k, v] of Object.entries(item)) {
      if (k === '_module') continue;
      if (v === null || v === undefined) continue;
      let html;
      if (Array.isArray(v)) {
        html = `<span class="array-v">[${v.map((x) => (typeof x === 'object' ? JSON.stringify(x) : escapeHtml(String(x)))).join(', ')}]</span>`;
      } else if (typeof v === 'object') {
        html = '<pre>' + escapeHtml(JSON.stringify(v, null, 2)) + '</pre>';
      } else {
        html = escapeHtml(String(v));
      }
      rows.push(`<div class="kv"><div class="k">${escapeHtml(k)}</div><div class="v">${html}</div></div>`);
    }
    return `
      <h3>${escapeHtml(item.title || item.id)}</h3>
      <div style="color:#9fb0c1;font-size:0.8rem;margin-bottom:10px;">module: ${escapeHtml(moduleName)} • id: ${escapeHtml(item.id)}</div>
      ${rows.join('')}
    `;
  }

  el('btn-close').addEventListener('click', () => el('modal').classList.add('hidden'));
  el('modal').addEventListener('click', (e) => { if (e.target === el('modal')) el('modal').classList.add('hidden'); });

  // ---------- Search view ----------
  const searchQ = el('search-q');
  const btnSearch = el('btn-search');
  const searchRes = el('search-results');

  async function runSearch() {
    const q = searchQ.value.trim();
    searchRes.innerHTML = '<div class="empty">Searching&hellip;</div>';
    if (!q) { searchRes.innerHTML = '<div class="empty">Type a search term.</div>'; return; }
    try {
      const result = await ViceHub.search(q, { limit: 40, offset: 0 });
      searchRes.innerHTML = '';
      if (!result.total) {
        searchRes.innerHTML = '<div class="empty">No results.</div>';
        return;
      }
      const cap = document.createElement('div');
      cap.style.marginBottom = '10px';
      cap.style.color = '#9fb0c1';
      cap.style.fontSize = '0.85rem';
      cap.textContent = `${result.total} result${result.total !== 1 ? 's' : ''} for "${escapeHtml(q)}"`;
      searchRes.appendChild(cap);

      const list = document.createElement('div');
      list.className = 'result-list';
      for (const r of result.results) {
        const item = document.createElement('div');
        item.className = 'result-item';
        item.innerHTML = `
          <div class="title">${escapeHtml(r.title || r.id)}</div>
          <div class="mod">${escapeHtml(r._module)} • ${escapeHtml(r.id)}</div>
        `;
        item.addEventListener('click', () => openItem(r._module, r.id));
        list.appendChild(item);
      }
      searchRes.appendChild(list);
    } catch (e) {
      searchRes.innerHTML = '<div class="empty">Search failed: ' + escapeHtml(e.message) + '</div>';
    }
  }
  btnSearch.addEventListener('click', runSearch);
  searchQ.addEventListener('keypress', (e) => { if (e.key === 'Enter') runSearch(); });

  // ---------- About view ----------
  async function loadAbout() {
    const info = el('about-info');
    info.innerHTML = '<div class="empty">Loading version info&hellip;</div>';
    try {
      await ViceHub.loadManifest();
      const m = ViceHub.manifest;
      if (!m) { info.innerHTML = '<div class="empty">No manifest available.</div>'; return; }
      let filesHtml = '';
      for (const f of (m.files || [])) {
        const kb = (f.size_bytes / 1024).toFixed(1);
        filesHtml += `
          <div style="background:#121922;border:1px solid #22303c;border-radius:8px;padding:8px 12px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;">
            <div>
              <div style="color:#7ecfff;font-weight:700;">${escapeHtml(f.module)}</div>
              <div style="font-size:0.78rem;color:#9fb0c1;">${escapeHtml(f.file)} • ${kb} KB</div>
            </div>
            <div style="font-size:0.75rem;color:#7ecfff;font-family:monospace;">${f.sha256.slice(0, 16)}&hellip;</div>
          </div>
        `;
      }
      info.innerHTML = `
        <div class="kv">
          <div class="k">Dataset</div><div class="v">${escapeHtml(m.dataset_title)}</div>
        </div>
        <div class="kv">
          <div class="k">Version</div><div class="v">${escapeHtml(m.dataset_version)}</div>
        </div>
        <div class="kv">
          <div class="k">Schema</div><div class="v">${escapeHtml(m.schema_version)}</div>
        </div>
        <div class="kv">
          <div class="k">Generated</div><div class="v">${escapeHtml(m.generated_on)}</div>
        </div>
        <div class="kv">
          <div class="k">Last updated</div><div class="v">${escapeHtml(m.updated_on)}</div>
        </div>
        <div class="kv">
          <div class="k">Split at</div><div class="v">${escapeHtml(m.split_at)}</div>
        </div>
        <h3 style="margin-top:14px;">Modules (files)</h3>
        ${filesHtml}
      `;
    } catch (e) {
      info.innerHTML = '<div class="empty">Failed: ' + escapeHtml(e.message) + '</div>';
    }
  }

  const aboutTab = document.querySelector('[data-tab="about"]');
  aboutTab.addEventListener('click', loadAbout);

  // ---------- Escape helpers ----------
  function escapeHtml(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }
  function escapeAttr(s) { return escapeHtml(s).replace(/'/g, '&#39;'); }

  // ---------- Boot ----------
  (async () => {
    try {
      await ViceHub.loadManifest();
      if (ViceHub.manifest) {
        metaEl.textContent = `v${ViceHub.manifest.dataset_version}  •  updated ${ViceHub.manifest.updated_on}`;
      }
      setStatus(navigator.onLine, navigator.onLine ? 'Online' : 'Offline (cached)');
      await loadModulesView();
    } catch (e) {
      console.error('Boot error', e);
      setStatus(false, 'Offline (cached)');
    }
  })();

})();
