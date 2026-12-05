# VICE HUB — Divided Data + REST API + Offline-First Client

This project takes the large `vicehub.json` GTA VI companion dataset, **divides it into domain modules**, exposes a **REST API**, and provides an **offline-first client** that can **update and upgrade** incrementally.

## What was built

| Part | File | Purpose |
|------|------|---------|
| Data splitter | `split-data.js` | Splits `vicehub.json` into 9 domain modules under `data/modules/` |
| REST API | `server/server.js` | Zero-dependency Node HTTP API (built-in `http`) — runs offline, no `npm install` |
| Offline client | `client/` | IndexedDB/localStorage cache, version-aware sync, pagination, search |
| Versioning | `data/versions/manifest.json` | Per-module sha256 manifest for incremental updates/upgrades |

## The divided modules (from `vicehub.json`, ~355 KB)

| Module | File | Approx. size | Content |
|--------|------|--------------|---------|
| `meta` | `data/modules/meta.json` | 39 KB | metadata, verification legend, sources, audit report |
| `config` | `data/modules/config.json` | 8 KB | app config, onboarding, home, search, profile |
| `chapters` | `data/modules/chapters.json` | 105 KB | 5 story chapters + 120 walkthrough missions |
| `catalogue` | `data/modules/catalogue.json` | 174 KB | weapons, vehicles, collectibles |
| `discover` | `data/modules/discover.json` | 66 KB | 77 easter eggs + editorial rules |
| `relationships` | `data/modules/relationships.json` | 6 KB | relationship guide |
| `map` | `data/modules/map.json` | 70 KB | regions, counties, 150 places, underwater, murals |
| `nostalgia` | `data/modules/nostalgia.json` | 7 KB | classic locations, return experiences, memories |
| `side_missions` | `data/modules/side_missions.json` | 11 KB | 24 side-mission strands |

## Why divide the data?

1. **Load only what you need** — a screen showing chapters doesn't need weapons or map data.
2. **Faster & lower memory** — each module is fetched/parsed independently instead of one giant JSON.
3. **Independent updates** — fix the weapon data without touching missions.
4. **Offline-friendly** — small modules cache easily in IndexedDB/localStorage.
5. **Upgrade benefit** — the server ships a version manifest with a `sha256` per module; the client downloads **only the modules whose hash changed**, so an upgrade is a small incremental sync instead of re-downloading the whole dataset.

## Run it

### 1. Re-split the data (optional — already done)
```bash
node split-data.js
```

### 2. Start the API (offline-capable, zero dependencies)
```bash
node server/server.js
```
API: `http://localhost:3000`

### 3. Open the client
Open `client/index.html` in a browser. It calls `http://localhost:3000/api` when online and falls back to the local IndexedDB cache when offline.

## API endpoints

```
GET /                           health / list of endpoints
GET /api/version                dataset version + update info
GET /api/modules                list all modules + sizes + sha256 checksums
GET /api/:module                paginated module (?limit=&offset=, max 200)
GET /api/:module/:id            single item by id
GET /api/search?q=...           full-text search across all modules
GET /api/offline/manifest       version manifest + per-module checksums (client sync)
GET /api/offline/:module        download one module file
```

Example:
```
GET /api/chapters?limit=10&offset=0
GET /api/chapters/chapter_1_mission_01
GET /api/search?q=Lucia
```

## Offline / update flow (client)

1. `ViceHub.loadManifest()` — fetches (or caches) the version manifest.
2. `ViceHub.sync()` — compares each module's local `sha256` against the manifest and downloads **only changed modules**.
3. `ViceHub.getModule(name)` — serves from cache; refreshes from server only if the module changed.
4. `ViceHub.getItem(module, id)` / `ViceHub.search(q)` — work on cached data when offline.

## Project structure

```
vicehub-api/
├── data/
│   ├── source/vicehub.json        # original dataset (copy)
│   ├── modules/*.json             # 9 divided domain modules
│   └── versions/manifest.json     # version + per-module sha256 manifest
├── server/server.js               # zero-dependency REST API
├── client/
│   ├── index.html                 # offline-first UI
│   ├── style.css
│   ├── app.js                     # IndexedDB cache + sync client
│   └── ui.js                      # DOM controller
├── split-data.js                  # data splitter
└── README.md
```

## Notes

- The API uses only Node built-in modules (`http`, `fs`, `path`, `crypto`), so there are no `node_modules` and nothing to install — ideal for offline/air-gapped deployment.
- CORS is enabled (`Access-Control-Allow-Origin: *`) so the client can run from any origin/file.
- Dataset version (from `vicehub.json` metadata): `1.8-vicecitydb-crosscheck`
