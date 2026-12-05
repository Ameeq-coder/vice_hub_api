/**
 * verify-data.js
 * -------------
 * Compares the original vicehub.json against the divided modules to confirm
 * no data was lost during the split. Handles both wrapped modules (meta, config)
 * and direct-root modules (chapters, catalogue, discover, relationships, map,
 * nostalgia, side_missions).
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname);
const SRC = path.join(ROOT, 'data', 'source', 'vicehub.json');
const MODS = path.join(ROOT, 'data', 'modules');

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf-8'));
}

function deepEqual(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// Module -> either { wrappedKeys: [...] } or { rootKey: 'originalKey' }
const moduleMap = {
  meta: { wrappedKeys: ['metadata', 'verification_legend', 'sources', 'audit_report'] },
  config: {
    wrappedKeys: ['app_config', 'onboarding', 'home', 'search', 'profile', 'design_binding'],
  },
  chapters: { rootKey: 'chapters' },
  catalogue: { rootKey: 'catalogues' },
  discover: { rootKey: 'discover' },
  relationships: { rootKey: 'relationship_guide' },
  map: { rootKey: 'map' },
  nostalgia: { rootKey: 'nostalgia' },
  side_missions: { rootKey: 'side_missions' },
};

function main() {
  const original = readJson(SRC);
  const origKeys = Object.keys(original);

  console.log(`Original top-level keys (${origKeys.length}):`);
  origKeys.forEach((k) => console.log(`  - ${k}`));
  console.log('');

  let missing = 0;
  let mismatched = 0;
  const checked = [];
  const problems = [];

  for (const [moduleName, spec] of Object.entries(moduleMap)) {
    const moduleFile = path.join(MODS, `${moduleName}.json`);
    if (!fs.existsSync(moduleFile)) {
      problems.push(`[MISSING MODULE] ${moduleFile} not found`);
      missing++;
      continue;
    }
    const module = readJson(moduleFile);

    const keysToCheck = spec.wrappedKeys
      ? spec.wrappedKeys
      : [spec.rootKey];

    for (const topKey of keysToCheck) {
      if (!(topKey in original)) {
        problems.push(`[SKIP] ${topKey} not in original`);
        continue;
      }
      const actual = spec.wrappedKeys ? module[topKey] : module;
      if (actual === undefined) {
        problems.push(`[MISSING DATA] ${topKey} absent from module ${moduleName}.json`);
        missing++;
        continue;
      }
      if (!deepEqual(original[topKey], actual)) {
        problems.push(`[MISMATCH] ${topKey} in ${moduleName}.json differs from original`);
        mismatched++;
        continue;
      }
      checked.push(`${moduleName}.json <- ${topKey}`);
    }
  }

  // Check for original keys not assigned to any module
  const assignedKeys = Object.values(moduleMap).flatMap((s) =>
    s.wrappedKeys ? s.wrappedKeys : [s.rootKey]
  );
  const unmapped = origKeys.filter((k) => !assignedKeys.includes(k));
  if (unmapped.length > 0) {
    problems.push(`[UNMAPPED KEYS] ${unmapped.length} original keys not assigned: ${unmapped.join(', ')}`);
    missing += unmapped.length;
  }

  problems.forEach((p) => console.log(p));

  console.log('');
  console.log(`[RESULT] Checked: ${checked.length} / Mismatched: ${mismatched} / Missing: ${missing}`);
  if (missing === 0 && mismatched === 0 && unmapped.length === 0) {
    console.log('[VERDICT] All data from original vicehub.json is present and identical in the modules.');
  } else {
    console.log('[VERDICT] DISCREPANCIES FOUND - review above.');
  }
}

main();
