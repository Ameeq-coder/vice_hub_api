# VICE HUB REST API — Documentation

**Base URL:** `http://localhost:3000`  
**Dataset version:** `1.8-vicecitydb-crosscheck`  
**Protocol:** HTTP (GET only)  
**Auth:** None required  
**CORS:** Enabled (`Access-Control-Allow-Origin: *`)  
**Dependencies:** Zero — Node.js built-in `http` only (runs offline, no `npm install`)

---

## Overview

The VICE HUB API serves a divided GTA VI companion dataset. Instead of one monolithic JSON file, the data is split into **9 domain modules** so clients load only what they need, cache offline, and perform small incremental updates via per-module SHA-256 checksums.

### Module breakdown

| Module | File | Content | Approx. size | Items |
|--------|------|---------|--------------|-------|
| `meta` | `data/modules/meta.json` | metadata, verification legend, sources, audit report | 39 KB | 61 |
| `config` | `data/modules/config.json` | app config, onboarding, home, search, profile | 8 KB | 11 |
| `chapters` | `data/modules/chapters.json` | 5 story chapters + 120 walkthrough missions | 105 KB | 158 |
| `catalogue` | `data/modules/catalogue.json` | weapons, vehicles, collectibles | 174 KB | 507 |
| `discover` | `data/modules/discover.json` | 77 easter eggs + editorial rules | 66 KB | 80 |
| `relationships` | `data/modules/relationships.json` | relationship guide | 6 KB | 17 |
| `map` | `data/modules/map.json` | regions, counties, 150 places, underwater, murals | 70 KB | 201 |
| `nostalgia` | `data/modules/nostalgia.json` | classic locations, return experiences, memories | 7 KB | 15 |
| `side_missions` | `data/modules/side_missions.json` | 24 side-mission strands | 11 KB | 92 |

---

## Endpoints

### 1. Health check
`GET /`

Returns API status and available endpoints.

**Response (200):**
```json
{
  "name": "VICE HUB API",
  "version": "1.8-vicecitydb-crosscheck",
  "status": "online",
  "endpoints": [
    "GET /api/version",
    "GET /api/modules",
    "GET /api/endpoints",
    "GET /api/:module",
    "GET /api/:module/:id",
    "GET /api/search?q=",
    "GET /api/offline/manifest",
    "GET /api/offline/:module"
  ]
}
```

---

### 2. Dataset version
`GET /api/version`

Returns dataset metadata, version, and update/upgrade info used by clients to check if a refresh is needed.

**Response (200):**
```json
{
  "dataset_title": "GTA VI Companion — V1 researched content pack",
  "dataset_version": "1.8-vicecitydb-crosscheck",
  "schema_version": "1.2.0",
  "generated_on": "2026-11-29",
  "updated_on": "2026-11-30",
  "app_name": "VICE HUB",
  "split_at": "2026-12-05T08:54:21.150Z",
  "source_file": "source/vicehub.json",
  "modules": {
    "meta": { "file": "meta.json", "size_bytes": 39791, "sha256": "...", "item_count": 281, "updated_on": "2026-11-30" },
    "chapters": { "file": "chapters.json", "size_bytes": 107492, "sha256": "...", "item_count": 559, "updated_on": "2026-11-30" },
    ...
  }
}
```

---

### 3. List all modules
`GET /api/modules`

Returns every module with its file name, size, SHA-256 checksum, and item count. Used by clients for cache validation.

**Response (200):**
```json
{
  "dataset_version": "1.8-vicecitydb-crosscheck",
  "updated_on": "2026-11-30",
  "count": 9,
  "modules": [
    {
      "name": "chapters",
      "file": "chapters.json",
      "size_bytes": 107492,
      "sha256": "1c1921c98883c1abfc3a844ada03165449aafcb87aa3698cced49393ea34b28a",
      "item_count": 559
    },
    ...
  ]
}
```

---

### 4. Full endpoint links
`GET /api/endpoints`

Returns a complete, clickable map of every API link for all modules plus global endpoints.

**Response (200):**
```json
{
  "name": "VICE HUB API",
  "version": "1.8-vicecitydb-crosscheck",
  "base": "http://localhost:3000",
  "global": {
    "health": "http://localhost:3000/",
    "version": "http://localhost:3000/api/version",
    "modules": "http://localhost:3000/api/modules",
    "endpoints": "http://localhost:3000/api/endpoints",
    "search": "http://localhost:3000/api/search?q=:query",
    "offlineManifest": "http://localhost:3000/api/offline/manifest"
  },
  "modules": {
    "catalogue": {
      "list": "http://localhost:3000/api/catalogue?limit=50&offset=0",
      "byId": "http://localhost:3000/api/catalogue/:id",
      "download": "http://localhost:3000/api/offline/catalogue",
      "exampleItem": "http://localhost:3000/api/catalogue/chapter_1_mission_01"
    },
    ...
  },
  "totalModules": 9
}
```

---

### 5. Paginated module list
`GET /api/:module`

Returns a paginated array of all records inside a module.

**Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `limit` | integer | 50 | Max items per page (max 200) |
| `offset` | integer | 0 | Starting index for pagination |

**Valid module names:** `meta`, `config`, `chapters`, `catalogue`, `discover`, `relationships`, `map`, `nostalgia`, `side_missions`

**Response (200):**
```json
{
  "module": "chapters",
  "total": 158,
  "limit": 10,
  "offset": 0,
  "has_more": true,
  "results": [
    {
      "id": "chapter_1_mission_01",
      "title": "Prologue",
      "type": "main_story",
      "playable_character": "Lucia",
      "story_order_91": 1,
      "spoiler_warning": true,
      "_module": "chapters"
    },
    ...
  ]
}
```

**Example:**
```
GET /api/chapters?limit=10&offset=0
GET /api/catalogue?limit=5&offset=20
GET /api/discover?limit=20
```

**Error (404):**
```json
{ "error": true, "status": 404, "message": "Module \"bad_name\" not found" }
```

---

### 6. Single item by ID
`GET /api/:module/:id`

Returns one specific record from a module by its `id` field.

**Path parameters:**

| Parameter | Description | Example |
|-----------|-------------|---------|
| `:module` | Module name | `chapters` |
| `:id` | Record ID | `chapter_1_mission_01` |

**Response (200):**
```json
{
  "module": "chapters",
  "item": {
    "id": "chapter_1_mission_01",
    "order": 1,
    "title": "Prologue",
    "type": "main_story",
    "playable_character": "Lucia",
    "in_91_story_list": true,
    "story_order_91": 1,
    "spoiler_level": "story",
    "completion_status_default": "not_started",
    "source_ids": ["powerpyx_walkthrough", "vicecitydb_missions"],
    "audit_status": "cross_listed_not_playtested",
    "spoiler_warning": true,
    "title_visibility": "visible_after_user_reaches_chapter"
  }
}
```

**Example:**
```
GET /api/chapters/chapter_1_mission_01
GET /api/catalogue/weapon_variant_041
GET /api/discover/egg_dolores_snake
GET /api/map/place_001
GET /api/side_missions/side_shirley_01
```

**Error (404):**
```json
{ "error": true, "status": 404, "message": "Item \"chapter_999\" not found in module \"chapters\"" }
```

---

### 7. Full-text search
`GET /api/search`

Searches across all modules for a text query. Matches any field containing the term.

**Parameters:**

| Parameter | Type | Default | Description |
|-----------|------|---------|-------------|
| `q` | string | (required) | Search term |
| `limit` | integer | 20 | Max results (max 100) |
| `offset` | integer | 0 | Starting index |

**Response (200):**
```json
{
  "query": "lucia",
  "total": 85,
  "limit": 5,
  "offset": 0,
  "has_more": true,
  "results": [
    {
      "id": "chapter_1_mission_01",
      "title": "Prologue",
      "playable_character": "Lucia",
      "_module": "chapters"
    },
    {
      "id": "weapon_variant_124",
      "name": "Cursed Knife",
      "location_hint": "...St. Lucia Lighthouse...",
      "_module": "catalogue"
    }
  ]
}
```

**Error (400):**
```json
{ "error": true, "status": 400, "message": "Provide a ?q= search term" }
```

---

### 8. Offline version manifest
`GET /api/offline/manifest`

Returns the version manifest with per-module SHA-256 checksums. Clients use this to determine which modules need downloading during sync/upgrade.

**Response (200):**
```json
{
  "dataset_version": "1.8-vicecitydb-crosscheck",
  "updated_on": "2026-11-30",
  "split_at": "2026-12-05T08:54:21.150Z",
  "files": [
    {
      "module": "chapters",
      "file": "chapters.json",
      "size_bytes": 107492,
      "sha256": "1c1921c98883c1abfc3a844ada03165449aafcb87aa3698cced49393ea34b28a",
      "url": "/api/offline/chapters"
    },
    ...
  ]
}
```

---

### 9. Offline module download
`GET /api/offline/:module`

Downloads a single module file as raw JSON. Includes an `X-Content-SHA256` response header for integrity verification.

**Path parameter:**

| Parameter | Description | Example |
|-----------|-------------|---------|
| `:module` | Module name | `chapters` |

**Response (200):**
```
Content-Type: application/json
X-Content-SHA256: 1c1921c98883c1abfc3a844ada03165449aafcb87aa3698cced49393ea34b28a
Cache-Control: no-cache

{ ... full module JSON ... }
```

**Error (404):**
```json
{ "error": true, "status": 404, "message": "Module \"bad_name\" not found" }
```

---

## Offline / Update flow

The API is designed for **offline-first** operation with incremental upgrades:

1. **Fetch manifest:** `GET /api/offline/manifest` — get dataset version + per-module SHA-256.
2. **Compare locally:** Client compares each cached module's SHA-256 against the manifest.
3. **Download only changed modules:** `GET /api/offline/:module` — fetch only modules whose hash differs.
4. **Serve from cache:** When offline, all reads come from the local IndexedDB/localStorage cache.
5. **Upgrade benefit:** Instead of re-downloading the entire dataset, only the modules that changed are transferred — small, fast upgrades.

---

## Error reference

| Status | Meaning |
|--------|---------|
| 200 | Success |
| 400 | Bad request (e.g. missing `?q=` in search) |
| 404 | Module or item not found |
| 405 | Method not allowed (only GET is supported) |

All error responses are JSON:
```json
{ "error": true, "status": 404, "message": "..." }
```

---

## Complete URL reference

### Global
```
GET http://localhost:3000/
GET http://localhost:3000/api/version
GET http://localhost:3000/api/modules
GET http://localhost:3000/api/endpoints
GET http://localhost:3000/api/search?q=:query
GET http://localhost:3000/api/offline/manifest
```

### Per module (replace `:module` with any module name below)
```
GET http://localhost:3000/api/:module?limit=50&offset=0
GET http://localhost:3000/api/:module/:id
GET http://localhost:3000/api/offline/:module
```

### Module names
`meta` | `config` | `chapters` | `catalogue` | `discover` | `relationships` | `map` | `nostalgia` | `side_missions`

### Example calls
```bash
# Health
curl http://localhost:3000/

# Version info
curl http://localhost:3000/api/version

# List modules
curl http://localhost:3000/api/modules

# All endpoint links
curl http://localhost:3000/api/endpoints

# Paginated chapters (first 10)
curl "http://localhost:3000/api/chapters?limit=10&offset=0"

# Next page
curl "http://localhost:3000/api/chapters?limit=10&offset=10"

# Single mission
curl http://localhost:3000/api/chapters/chapter_1_mission_01

# Single weapon
curl http://localhost:3000/api/catalogue/weapon_variant_041

# Search across all data
curl "http://localhost:3000/api/search?q=Lucia"

# Offline manifest (for sync)
curl http://localhost:3000/api/offline/manifest

# Download one module offline
curl http://localhost:3000/api/offline/chapters
```

---

## Project structure

```
vicehub-api/
├── data/
│   ├── source/vicehub.json        # original dataset (unchanged copy)
│   ├── modules/                   # 9 divided domain modules
│   │   ├── meta.json
│   │   ├── config.json
│   │   ├── chapters.json
│   │   ├── catalogue.json
│   │   ├── discover.json
│   │   ├── relationships.json
│   │   ├── map.json
│   │   ├── nostalgia.json
│   │   └── side_missions.json
│   └── versions/
│       ├── manifest.json                  # current version manifest
│       └── v1.8-vicecitydb-crosscheck.manifest.json
├── server/
│   └── server.js                        # zero-dependency REST API
├── client/
│   ├── index.html                       # offline-first UI
│   ├── style.css
│   ├── app.js                           # IndexedDB cache + sync client
│   └── ui.js                            # DOM controller
├── split-data.js                        # data splitter (re-runnable)
├── verify-data.js                       # data integrity verifier
├── verify-endpoints.js                  # endpoint health checker
└── API_DOCUMENTATION.md                 # this file
```

---

## Verification status

All 17 top-level keys from the original `vicehub.json` were verified present and byte-identical across the 9 divided modules. Zero data loss. All 9 module endpoints return `200 OK`.
