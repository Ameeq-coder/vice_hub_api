/**
 * split-data.js
 * -------------
 * Divides the monolithic vicehub.json into domain-specific modules so each
 * piece of the GTA VI companion dataset can be loaded, cached, and updated
 * independently (offline-friendly).
 *
 * Usage: node split-data.js
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname);
const SRC = path.join(ROOT, 'data', 'source', 'vicehub.json');
const OUT = path.join(ROOT, 'data', 'modules');
const VER = path.join(ROOT, 'data', 'versions');

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function writeJson(file, obj) {
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n', 'utf-8');
}

function main() {
  const raw = fs.readFileSync(SRC, 'utf-8');
  const data = JSON.parse(raw);

  const meta = data.metadata || {};
  const datasetVersion = meta.dataset_version || 'unknown';
  const generatedOn = meta.generated_on || '';
  const updatedOn = meta.updated_on || '';

  // ---------- Define the split: top-level key -> module file ----------
  // Each module groups related domains so clients fetch only what they need.
  const modules = {};

  // 1. meta: app metadata, verification legend, sources, audit report
  modules.meta = {
    metadata: data.metadata,
    verification_legend: data.verification_legend,
    sources: data.sources,
    audit_report: data.audit_report,
  };

  // 2. config: app configuration, onboarding, home, search, profile, design binding
  modules.config = {
    app_config: data.app_config,
    onboarding: data.onboarding,
    home: data.home,
    search: data.search,
    profile: data.profile,
    design_binding: data.design_binding,
  };

  // 3. chapters: story chapters + missions (120 walkthrough entries / 91 story missions)
  modules.chapters = data.chapters;

  // 4. catalogue: weapons, vehicles, collectibles
  modules.catalogue = data.catalogues;

  // 5. discover: easter eggs + editorial rules
  modules.discover = data.discover;

  // 6. relationships: relationship guide
  modules.relationships = data.relationship_guide;

  // 7. map: regions, counties, 150 places, underwater discoveries, murals
  modules.map = data.map;

  // 8. nostalgia: classic locations, return experiences, memories timeline
  modules.nostalgia = data.nostalgia;

  // 9. side_missions: 24 side-mission strands
  modules.side_missions = data.side_missions;

  fs.mkdirSync(OUT, { recursive: true });
  fs.mkdirSync(VER, { recursive: true });

  const manifest = {
    dataset_title: meta.dataset_title,
    dataset_version: datasetVersion,
    schema_version: meta.schema_version,
    generated_on: generatedOn,
    updated_on: updatedOn,
    app_name: meta.app_name,
    split_at: new Date().toISOString(),
    source_file: 'source/vicehub.json',
    modules: {},
  };

  for (const [name, content] of Object.entries(modules)) {
    const file = path.join(OUT, `${name}.json`);
    writeJson(file, content);
    const buf = fs.readFileSync(file);
    manifest.modules[name] = {
      file: `${name}.json`,
      size_bytes: buf.length,
      sha256: sha256(buf),
      item_count: countItems(content),
      updated_on: updatedOn,
    };
    console.log(`[split] ${name}.json  (${(buf.length / 1024).toFixed(1)} KB, items: ${manifest.modules[name].item_count})`);
  }

  // Write version manifest used by the client to check for updates / upgrades.
  writeJson(path.join(VER, 'manifest.json'), manifest);
  writeJson(path.join(VER, `v${datasetVersion}.manifest.json`), manifest);

  console.log('\n[split] Wrote version manifest -> data/versions/manifest.json');
  console.log('[split] Dataset version:', datasetVersion);
  console.log('[split] Total module files:', Object.keys(modules).length);
}

/**
 * Roughly count leaf array items inside a module so the manifest is useful.
 */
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

main();
