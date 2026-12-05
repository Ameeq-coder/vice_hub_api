/**
 * server.js
 * ---------
 * VICE HUB REST API — serves the divided GTA VI companion dataset.
 *
 * Zero dependencies (Node built-in http only), so it runs fully offline
 * without `npm install`.
 *
 * Endpoints:
 *   GET /api/version            -> dataset version + update/upgrade info
 *   GET /api/modules            -> list all modules + sizes + checksums
 *   GET /api/:module            -> paginated list of a module (?limit=&offset=)
 *   GET /api/:module/:id        -> single item by id
 *   GET /api/search?q=...       -> full-text search across all modules
 *   GET /api/offline/manifest   -> file manifest with sha256 (client sync)
 *   GET /api/offline/:module    -> download a single module file
 *
 * Run: node server/server.js
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const MODULES_DIR = path.join(ROOT, 'data', 'modules');
const VERSIONS_DIR = path.join(ROOT, 'data', 'versions');

const PORT = process.env.PORT || 3000;

// ---------- In-memory module cache (loaded once at startup) ----------
const modules = new Map();   // module name -> parsed JSON object
const moduleBuffers = new Map(); // module name -> raw Buffer (for offline download)
let manifest = null;

function loadModules() {
  const files = fs.readdirSync(MODULES_DIR).filter((f) => f.endsWith('.json'));
  for (const file of files) {
    const name = path.basename(file, '.json');
    const full = path.join(MODULES_DIR, file);
    const buf = fs.readFileSync(full);
    moduleBuffers.set(name, buf);
    modules.set(name, JSON.parse(buf.toString('utf-8')));
  }
  const mf = path.join(VERSIONS_DIR, 'manifest.json');
  if (fs.existsSync(mf)) {
    manifest = JSON.parse(fs.readFileSync(mf, 'utf-8'));
  }
}
loadModules();

// ---------- Helpers ----------
function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Cache-Control': 'no-cache',
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: true, status, message });
}

function parseId(value) {
  // ids look like "chapter_1_mission_01", "weapon_variant_041", etc.
  return String(value);
}

/**
 * Walk every array inside an object and collect every record that has an "id".
 */
function collectRecords(obj, sourceModule) {
  const out = [];
  (function walk(node) {
    if (Array.isArray(node)) {
      for (const item of node) {
        if (item && typeof item === 'object' && item.id) {
          out.push({ ...item, _module: sourceModule });
        }
        walk(item);
      }
    } else if (node && typeof node === 'object') {
      for (const value of Object.values(node)) walk(value);
    }
  })(obj);
  return out;
}

// Pre-compute a searchable index of every record (id, title, module).
const searchIndex = [];
for (const [name, obj] of modules) {
  searchIndex.push(...collectRecords(obj, name));
}

// ---------- Route handlers ----------
function handleModules(req, res) {
  const list = [];
  for (const [name, obj] of modules) {
    const buf = moduleBuffers.get(name);
    list.push({
      name,
      file: `${name}.json`,
      size_bytes: buf.length,
      sha256: sha256(buf),
      item_count: countItems(obj),
    });
  }
  sendJson(res, 200, {
    dataset_version: manifest ? manifest.dataset_version : null,
    updated_on: manifest ? manifest.updated_on : null,
    count: list.length,
    modules: list,
  });
}

function handleModuleList(req, res, moduleName, query) {
  const obj = modules.get(moduleName);
  if (!obj) return sendError(res, 404, `Module "${moduleName}" not found`);

  const records = collectRecords(obj, moduleName);
  const limit = Math.min(parseInt(query.limit, 10) || 50, 200);
  const offset = Math.max(parseInt(query.offset, 10) || 0, 0);

  const page = records.slice(offset, offset + limit);
  sendJson(res, 200, {
    module: moduleName,
    total: records.length,
    limit,
    offset,
    has_more: offset + limit < records.length,
    results: page,
  });
}

function handleModuleItem(req, res, moduleName, id) {
  const obj = modules.get(moduleName);
  if (!obj) return sendError(res, 404, `Module "${moduleName}" not found`);

  const records = collectRecords(obj, moduleName);
  const item = records.find((r) => r.id === id);
  if (!item) return sendError(res, 404, `Item "${id}" not found in module "${moduleName}"`);
  sendJson(res, 200, { module: moduleName, item });
}

function handleSearch(req, res, query) {
  const q = (query.q || '').toLowerCase().trim();
  if (!q) return sendError(res, 400, 'Provide a ?q= search term');

  const limit = Math.min(parseInt(query.limit, 10) || 20, 100);
  const offset = Math.max(parseInt(query.offset, 10) || 0, 0);

  const matched = searchIndex.filter((r) => {
    const haystack = JSON.stringify(r).toLowerCase();
    return haystack.includes(q);
  });

  const page = matched.slice(offset, offset + limit);
  sendJson(res, 200, {
    query: q,
    total: matched.length,
    limit,
    offset,
    has_more: offset + limit < matched.length,
    results: page,
  });
}

function handleVersion(req, res) {
  sendJson(res, 200, manifest || { error: 'manifest not loaded' });
}

function handleOfflineManifest(req, res) {
  const files = [];
  for (const [name, buf] of moduleBuffers) {
    files.push({
      module: name,
      file: `${name}.json`,
      size_bytes: buf.length,
      sha256: sha256(buf),
      url: `/api/offline/${name}`,
    });
  }
  sendJson(res, 200, {
    dataset_version: manifest ? manifest.dataset_version : null,
    updated_on: manifest ? manifest.updated_on : null,
    split_at: manifest ? manifest.split_at : null,
    files,
  });
}

function handleOfflineModule(req, res, moduleName) {
  const buf = moduleBuffers.get(moduleName);
  if (!buf) return sendError(res, 404, `Module "${moduleName}" not found`);
  res.writeHead(200, {
    'Content-Type': 'application/json',
    'Content-Length': buf.length,
    'Access-Control-Allow-Origin': '*',
    'X-Content-SHA256': sha256(buf),
    'Cache-Control': 'no-cache',
  });
  res.end(buf);
}

function handleEndpoints(req, res) {
  const base = 'http://localhost:' + PORT;
  const moduleNames = Array.from(modules.keys()).sort();
  const moduleLinks = {};
  for (const name of moduleNames) {
    moduleLinks[name] = {
      list: base + '/api/' + name + '?limit=50&offset=0',
      byId: base + '/api/' + name + '/:id',
      download: base + '/api/offline/' + name,
      exampleItem: base + '/api/' + name + '/chapter_1_mission_01',
    };
  }
  sendJson(res, 200, {
    name: 'VICE HUB API',
    version: manifest ? manifest.dataset_version : null,
    base: base,
    global: {
      health: base + '/',
      version: base + '/api/version',
      modules: base + '/api/modules',
      endpoints: base + '/api/endpoints',
      search: base + '/api/search?q=:query',
      offlineManifest: base + '/api/offline/manifest',
    },
    modules: moduleLinks,
    totalModules: moduleNames.length,
  });
}

// ---------- Router ----------
function parseQuery(url) {
  const qIndex = url.indexOf('?');
  const pathname = qIndex === -1 ? url : url.slice(0, qIndex);
  const query = {};
  if (qIndex !== -1) {
    for (const pair of url.slice(qIndex + 1).split('&')) {
      const [k, v] = pair.split('=');
      if (k !== undefined) query[decodeURIComponent(k)] = v !== undefined ? decodeURIComponent(v) : '';
    }
  }
  return { pathname, query };
}

function countItems(obj) {
  let total = 0;
  (function walk(node) {
    if (Array.isArray(node)) {
      total += node.length;
      node.forEach(walk);
    } else if (node && typeof node === 'object') {
      Object.values(node).forEach(walk);
    }
  })(obj);
  return total;
}

const server = http.createServer((req, res) => {
  const url = req.url.split('#')[0].split('?')[0] || '/';
  const { pathname, query } = parseQuery(req.url);

  // Only GET for now
  if (req.method !== 'GET') {
    return sendError(res, 405, 'Method not allowed. Use GET.');
  }

  // Health
  if (pathname === '/' || pathname === '/health') {
    return sendJson(res, 200, {
      name: 'VICE HUB API',
      version: manifest ? manifest.dataset_version : null,
      status: 'online',
      endpoints: [
        'GET /api/version',
        'GET /api/modules',
        'GET /api/endpoints',
        'GET /api/:module',
        'GET /api/:module/:id',
        'GET /api/search?q=',
        'GET /api/offline/manifest',
        'GET /api/offline/:module',
      ],
    });
  }

  const base = '/api';
  if (!pathname.startsWith(base)) {
    return sendError(res, 404, 'Not found. Use /api/...');
  }

  const tail = pathname.slice(base.length).replace(/\/+$/, '');
  const parts = tail ? tail.split('/').filter(Boolean) : [];

  // /api/endpoints -> full list of links for every module
  if (parts[0] === 'endpoints' && parts.length === 1) return handleEndpoints(req, res);

  // /api/version
  if (parts[0] === 'version' && parts.length === 1) return handleVersion(req, res);

  // /api/modules
  if (parts[0] === 'modules' && parts.length === 1) return handleModules(req, res);

  // /api/search
  if (parts[0] === 'search' && parts.length === 1) return handleSearch(req, res, query);

  // /api/offline/manifest
  if (parts[0] === 'offline' && parts.length === 1) return handleOfflineManifest(req, res);

  // /api/offline/:module
  if (parts[0] === 'offline' && parts.length === 2) return handleOfflineModule(req, res, parts[1]);

  // /api/:module
  if (parts.length === 1) return handleModuleList(req, res, parts[0], query);

  // /api/:module/:id
  if (parts.length === 2) return handleModuleItem(req, res, parts[0], parts[1]);

  return sendError(res, 404, 'API endpoint not found');
});

server.listen(PORT, () => {
  console.log(`\nVICE HUB API running at http://localhost:${PORT}`);
  console.log(`Dataset version: ${manifest ? manifest.dataset_version : 'n/a'}`);
  console.log(`Modules loaded: ${modules.size}`);
  console.log(`Press Ctrl+C to stop\n`);
});
