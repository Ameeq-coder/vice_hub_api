/**
 * api/index.js
 * ------------
 * VICE HUB REST API — Vercel serverless function.
 *
 * Handles all /api/* routes. Stateless: reads module JSON files from disk
 * on each request (no in-memory cache), which is required for serverless.
 *
 * Deploy on Vercel. Endpoints are available at /api/...
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const MODULES_DIR = path.join(ROOT, 'data', 'modules');
const VERSIONS_DIR = path.join(ROOT, 'data', 'versions');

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

/**
 * Collect every object that has an "id" field, recursively.
 */
function collectRecords(obj) {
  const out = [];
  (function walk(node) {
    if (Array.isArray(node)) {
      for (const item of node) {
        if (item && typeof item === 'object' && item.id) out.push(item);
        walk(item);
      }
    } else if (node && typeof node === 'object') {
      for (const value of Object.values(node)) walk(value);
    }
  })(obj);
  return out;
}

function findRecord(obj, id) {
  let result = null;
  (function walk(node) {
    if (result) return;
    if (Array.isArray(node)) {
      for (const item of node) {
        if (item && item.id === id) { result = item; return; }
        walk(item);
      }
    } else if (node && typeof node === 'object') {
      for (const value of Object.values(node)) walk(value);
    }
  })(obj);
  return result;
}

function findMatches(obj, term) {
  const out = [];
  (function walk(node) {
    if (Array.isArray(node)) {
      for (const item of node) {
        if (item && typeof item === 'object') {
          const haystack = JSON.stringify(item).toLowerCase();
          if (haystack.includes(term)) out.push(item);
        }
        walk(item);
      }
    } else if (node && typeof node === 'object') {
      for (const value of Object.values(node)) walk(value);
    }
  })(obj);
  return out;
}

// Load manifest once (small file, safe to cache at module scope)
let manifestCache = null;
function loadManifest() {
  if (manifestCache) return manifestCache;
  const mf = path.join(VERSIONS_DIR, 'manifest.json');
  if (fs.existsSync(mf)) {
    manifestCache = JSON.parse(fs.readFileSync(mf, 'utf-8'));
  }
  return manifestCache;
}

function loadModule(moduleName) {
  const file = path.join(MODULES_DIR, `${moduleName}.json`);
  if (!fs.existsSync(file)) return null;
  const buf = fs.readFileSync(file);
  return { buf, data: JSON.parse(buf.toString('utf-8')) };
}

const VALID_MODULES = [
  'meta', 'config', 'chapters', 'catalogue', 'discover',
  'relationships', 'map', 'nostalgia', 'side_missions'
];

// ---------- Handler ----------
module.exports = async (req, res) => {
  // Enable CORS
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    return sendError(res, 405, 'Method not allowed. Use GET.');
  }

  const url = req.url.split('#')[0];
  const { pathname, query } = parseQuery(url);

  // Health
  if (pathname === '/' || pathname === '/health') {
    return sendJson(res, 200, {
      name: 'VICE HUB API',
      version: loadManifest() ? loadManifest().dataset_version : null,
      status: 'online',
      platform: 'vercel',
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

  // /api/ (root API) -> health/info
  if (parts.length === 0) {
    return sendJson(res, 200, {
      name: 'VICE HUB API',
      version: loadManifest() ? loadManifest().dataset_version : null,
      status: 'online',
      platform: 'vercel',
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

  // /api/version
  if (parts[0] === 'version' && parts.length === 1) {
    const m = loadManifest();
    return sendJson(res, 200, m || { error: 'manifest not found' });
  }

  // /api/modules
  if (parts[0] === 'modules' && parts.length === 1) {
    const manifest = loadManifest();
    const list = [];
    for (const name of VALID_MODULES) {
      const mod = loadModule(name);
      if (!mod) continue;
      const mInfo = manifest && manifest.modules && manifest.modules[name];
      list.push({
        name,
        file: `${name}.json`,
        size_bytes: mod.buf.length,
        sha256: sha256(mod.buf),
        item_count: countItems(mod.data),
        updated_on: mInfo ? mInfo.updated_on : null,
      });
    }
    return sendJson(res, 200, {
      dataset_version: manifest ? manifest.dataset_version : null,
      updated_on: manifest ? manifest.updated_on : null,
      count: list.length,
      modules: list,
    });
  }

  // /api/endpoints
  if (parts[0] === 'endpoints' && parts.length === 1) {
    const baseUrl = (process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : 'http://localhost:3000');
    const moduleLinks = {};
    for (const name of VALID_MODULES) {
      moduleLinks[name] = {
        list: `${baseUrl}/api/${name}?limit=50&offset=0`,
        byId: `${baseUrl}/api/${name}/:id`,
        download: `${baseUrl}/api/offline/${name}`,
      };
    }
    return sendJson(res, 200, {
      name: 'VICE HUB API',
      version: loadManifest() ? loadManifest().dataset_version : null,
      base: baseUrl,
      global: {
        health: `${baseUrl}/`,
        version: `${baseUrl}/api/version`,
        modules: `${baseUrl}/api/modules`,
        endpoints: `${baseUrl}/api/endpoints`,
        search: `${baseUrl}/api/search?q=:query`,
        offlineManifest: `${baseUrl}/api/offline/manifest`,
      },
      modules: moduleLinks,
      totalModules: VALID_MODULES.length,
    });
  }

  // /api/search
  if (parts[0] === 'search' && parts.length === 1) {
    const q = (query.q || '').toLowerCase().trim();
    if (!q) return sendError(res, 400, 'Provide a ?q= search term');

    const limit = Math.min(parseInt(query.limit, 10) || 20, 100);
    const offset = Math.max(parseInt(query.offset, 10) || 0, 0);

    const results = [];
    for (const name of VALID_MODULES) {
      const mod = loadModule(name);
      if (!mod) continue;
      const found = findMatches(mod.data, q);
      for (const item of found) results.push({ ...item, _module: name });
    }

    const total = results.length;
    const page = results.slice(offset, offset + limit);
    return sendJson(res, 200, {
      query: q,
      total,
      limit,
      offset,
      has_more: offset + limit < total,
      results: page,
    });
  }

  // /api/offline/manifest
  if (parts[0] === 'offline' && parts.length === 1) {
    const manifest = loadManifest();
    if (!manifest) return sendError(res, 404, 'Manifest not found');

    const baseUrl = (process.env.VERCEL_URL
      ? `https://${process.env.VERCEL_URL}`
      : 'http://localhost:3000');
    const files = [];
    for (const [name, info] of Object.entries(manifest.modules || {})) {
      const mod = loadModule(name);
      if (!mod) continue;
      files.push({
        module: name,
        file: info.file,
        size_bytes: mod.buf.length,
        sha256: sha256(mod.buf),
        url: `${baseUrl}/api/offline/${name}`,
      });
    }
    return sendJson(res, 200, {
      dataset_version: manifest.dataset_version,
      updated_on: manifest.updated_on,
      split_at: manifest.split_at,
      files,
    });
  }

  // /api/offline/:module
  if (parts[0] === 'offline' && parts.length === 2) {
    const moduleName = parts[1];
    const mod = loadModule(moduleName);
    if (!mod) return sendError(res, 404, `Module "${moduleName}" not found`);
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Content-Length': mod.buf.length,
      'Access-Control-Allow-Origin': '*',
      'X-Content-SHA256': sha256(mod.buf),
      'Cache-Control': 'no-cache',
    });
    return res.end(mod.buf);
  }

  // /api/:module
  if (parts.length === 1) {
    const moduleName = parts[0];
    if (!VALID_MODULES.includes(moduleName)) {
      return sendError(res, 404, `Module "${moduleName}" not found`);
    }
    const mod = loadModule(moduleName);
    if (!mod) return sendError(res, 404, `Module "${moduleName}" not found`);

    const records = collectRecords(mod.data);
    const limit = Math.min(parseInt(query.limit, 10) || 50, 200);
    const offset = Math.max(parseInt(query.offset, 10) || 0, 0);
    const page = records.slice(offset, offset + limit);

    return sendJson(res, 200, {
      module: moduleName,
      total: records.length,
      limit,
      offset,
      has_more: offset + limit < records.length,
      results: page,
    });
  }

  // /api/:module/:id
  if (parts.length === 2) {
    const moduleName = parts[0];
    const id = parts[1];
    if (!VALID_MODULES.includes(moduleName)) {
      return sendError(res, 404, `Module "${moduleName}" not found`);
    }
    const mod = loadModule(moduleName);
    if (!mod) return sendError(res, 404, `Module "${moduleName}" not found`);

    const item = findRecord(mod.data, id);
    if (!item) return sendError(res, 404, `Item "${id}" not found in module "${moduleName}"`);
    return sendJson(res, 200, { module: moduleName, item });
  }

  return sendError(res, 404, 'API endpoint not found');
};
