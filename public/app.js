/**
 * app.js
 * ------
 * VICE HUB offline-first API client.
 *
 * Features:
 *  - Caches divided modules in IndexedDB (falls back to localStorage).
 *  - Works fully offline: serves data from local cache.
 *  - When online, checks the version manifest and downloads ONLY the modules
 *    whose sha256 changed — small incremental updates instead of re-downloading
 *    the whole dataset (the "update and upgrade" benefit).
 *  - Pagination + search across modules.
 *
 * Include this script after setting window.VICEHUB_API_BASE (optional).
 */

(function () {
  'use strict';

  // Use relative API path so it works on both localhost and Vercel (same origin).
  // Override with window.VICEHUB_API_BASE if you need a different origin.
  const API_BASE = (window.VICEHUB_API_BASE || '').replace(/\/$/, '');
  const DB_NAME = 'vicehub';
  const DB_STORE = 'modules';
  const DB_VERSION = 1;
  const FALLBACK_PREFIX = 'vh_local_'; // localStorage key prefix

  let db = null;
  let online = navigator.onLine;
  let manifest = null; // { dataset_version, updated_on, files: [{module, sha256, size_bytes, url}] }

  // ============ Tiny IndexedDB wrapper (promise-based) ============
  function openDb() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(DB_STORE, { keyPath: 'module' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function getDb() {
    if (!db) db = openDb();
    return db;
  }

  async function idbGet(moduleName) {
    try {
      const database = await getDb();
      return new Promise((resolve, reject) => {
        const tx = database.transaction(DB_STORE, 'readonly');
        const store = tx.objectStore(DB_STORE);
        const req = store.get(moduleName);
        req.onsuccess = () => resolve(req.result ? req.result.data : null);
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      return null;
    }
  }

  async function idbSet(moduleName, data) {
    try {
      const database = await getDb();
      return new Promise((resolve, reject) => {
        const tx = database.transaction(DB_STORE, 'readwrite');
        const store = tx.objectStore(DB_STORE);
        const req = store.put({ module: moduleName, data, saved_at: new Date().toISOString() });
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error);
      });
    } catch (e) {
      // fall back to localStorage
      try {
        localStorage.setItem(FALLBACK_PREFIX + moduleName, JSON.stringify({ data, saved_at: new Date().toISOString() }));
      } catch (_) { /* ignore */ }
    }
  }

  async function localGet(moduleName) {
    try {
      const raw = localStorage.getItem(FALLBACK_PREFIX + moduleName);
      return raw ? JSON.parse(raw).data : null;
    } catch (e) { return null; }
  }

  async function localSet(moduleName, data) {
    try {
      localStorage.setItem(FALLBACK_PREFIX + moduleName, JSON.stringify({ data, saved_at: new Date().toISOString() }));
    } catch (e) { /* ignore */ }
  }

  async function cacheGet(moduleName) {
    const v = await idbGet(moduleName);
    return v !== null ? v : await localGet(moduleName);
  }

  async function cacheSet(moduleName, data) {
    await idbSet(moduleName, data);
    try { await localSet(moduleName, data); } catch (_) { /* ignore */ }
  }

  // ============ Network helpers ============
  async function fetchJson(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
    return res.json();
  }

  async function fetchModule(moduleName) {
    const res = await fetch(`${API_BASE}/api/offline/${moduleName}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data;
  }

  // ============ Public API client ============
  const ViceHub = {
    online,
    manifest,
    isReady: false,

    // Load manifest from server (or cache if offline).
    async loadManifest() {
      try {
        if (online) {
          manifest = await fetchJson(`${API_BASE}/api/offline/manifest`);
        } else {
          const cached = await cacheGet('__manifest__');
          manifest = cached;
        }
      } catch (e) {
        manifest = await cacheGet('__manifest__');
      }
      return manifest;
    },

    // Sync with server: download only modules whose sha256 changed.
    // Returns { updated: [module names], skipped: [], from_cache: [] }
    async sync() {
      online = navigator.onLine;
      if (!online) {
        this.online = false;
        return { updated: [], skipped: [], offline: true };
      }

      await this.loadManifest();
      if (!manifest || !manifest.files) return { updated: [], skipped: [], offline: false };

      const updated = [];
      const skipped = [];

      for (const file of manifest.files) {
        const cached = await cacheGet(file.module);
        let changed = true;
        if (cached && cached._meta && cached._meta.sha256 === file.sha256) {
          changed = false;
        }
        if (!changed) {
          skipped.push(file.module);
          continue;
        }

        try {
          const data = await fetchModule(file.module);
          data._meta = {
            sha256: file.sha256,
            size_bytes: file.size_bytes,
            updated_at: new Date().toISOString(),
            source: 'server',
          };
          await cacheSet(file.module, data);
          updated.push(file.module);
        } catch (e) {
          console.warn(`[ViceHub] failed to sync ${file.module}:`, e.message);
        }
      }

      await cacheSet('__manifest__', manifest);
      this.online = true;
      this.isReady = true;
      return { updated, skipped, offline: false };
    },

    // Get a whole module (paginated). Uses cache; refreshes from server if online & changed.
    async getModule(moduleName, { limit = 50, offset = 0, forceRefresh = false } = {}) {
      await this.ensureReady();

      if (online && !forceRefresh) {
        try {
          const m = await this.loadManifest();
          const file = m.files.find((f) => f.module === moduleName);
          const cached = await cacheGet(moduleName);
          if (file && cached && cached._meta && cached._meta.sha256 === file.sha256) {
            return this.paginate(cached, moduleName, limit, offset);
          }
          // module changed or not cached -> fetch fresh
          const fresh = await fetchModule(moduleName);
          fresh._meta = { sha256: file ? file.sha256 : null, updated_at: new Date().toISOString(), source: 'server' };
          await cacheSet(moduleName, fresh);
          return this.paginate(fresh, moduleName, limit, offset);
        } catch (e) {
          // fall through to cache
        }
      }

      const cached = await cacheGet(moduleName);
      if (cached) return this.paginate(cached, moduleName, limit, offset);

      // last resort: try server directly
      try {
        const fresh = await fetchModule(moduleName);
        await cacheSet(moduleName, fresh);
        return this.paginate(fresh, moduleName, limit, offset);
      } catch (err) {
        throw new Error(`Module "${moduleName}" not available online or in cache.`);
      }
    },

    // Get a single item by id from a module.
    async getItem(moduleName, id) {
      const mod = await this.getModule(moduleName, { limit: 1000, offset: 0 });
      const records = this.flattenRecords(mod._raw || {});
      // _raw isn't returned by paginate; re-fetch full module for item lookup is heavy.
      // Instead, fetch full module and search all nested records.
      const full = await cacheGet(moduleName);
      if (!full) throw new Error(`Module "${moduleName}" not cached`);
      const found = this.findRecord(full, id);
      if (!found) throw new Error(`Item "${id}" not found in module "${moduleName}"`);
      return { module: moduleName, item: found };
    },

    // Search across all cached modules.
    async search(q, { limit = 20, offset = 0 } = {}) {
      await this.ensureReady();
      const term = (q || '').toLowerCase().trim();
      if (!term) return { query: q, total: 0, limit, offset, has_more: false, results: [] };

      const results = [];
      // iterate over cached modules
      for (const moduleName of Object.keys(this._cachedModules || {})) {
        const mod = await cacheGet(moduleName);
        if (!mod) continue;
        const found = this.findMatches(mod, term);
        results.push(...found.map((item) => ({ ...item, _module: moduleName })));
      }

      const total = results.length;
      const page = results.slice(offset, offset + limit);
      return { query: q, total, limit, offset, has_more: offset + limit < total, results: page };
    },

    // Ensure manifest loaded and at least one sync attempted.
    async ensureReady() {
      if (this.isReady) return;
      await this.sync();
    },

    paginate(obj, moduleName, limit, offset) {
      const records = this.flattenRecords(obj);
      const total = records.length;
      const page = records.slice(offset, offset + limit);
      return {
        module: moduleName,
        total,
        limit,
        offset,
        has_more: offset + limit < total,
        results: page,
        _meta: obj._meta || null,
      };
    },

    // Collect every object that has an "id" field, recursively.
    flattenRecords(obj) {
      const out = [];
      (function walk(node) {
        if (Array.isArray(node)) {
          for (const item of node) {
            if (item && typeof item === 'object' && item.id) out.push(item);
            walk(item);
          }
        } else if (node && typeof node === 'object') {
          for (const v of Object.values(node)) walk(v);
        }
      })(obj);
      return out;
    },

    findRecord(obj, id) {
      let result = null;
      (function walk(node) {
        if (result) return;
        if (Array.isArray(node)) {
          for (const item of node) {
            if (item && item.id === id) { result = item; return; }
            walk(item);
          }
        } else if (node && typeof node === 'object') {
          for (const v of Object.values(node)) walk(v);
        }
      })(obj);
      return result;
    },

    findMatches(obj, term) {
      const out = [];
      (function walk(node) {
        if (Array.isArray(node)) {
          for (const item of node) {
            if (item && typeof item === 'object' && ViceHub.matchItem(item, term)) out.push(item);
            walk(item);
          }
        } else if (node && typeof node === 'object') {
          for (const v of Object.values(node)) walk(v);
        }
      })(obj);
      return out;
    },

    matchItem(item, term) {
      const haystack = JSON.stringify(item).toLowerCase();
      return haystack.includes(term);
    },
  };

  // expose globally
  window.ViceHub = ViceHub;

  // React to online/offline changes.
  window.addEventListener('online', () => {
    ViceHub.online = true;
    ViceHub.sync();
    const el = document.getElementById('status-indicator');
    if (el) { el.textContent = 'Online'; el.className = 'status online'; }
  });
  window.addEventListener('offline', () => {
    ViceHub.online = false;
    const el = document.getElementById('status-indicator');
    if (el) { el.textContent = 'Offline (cached data)'; el.className = 'status offline'; }
  });

})();
