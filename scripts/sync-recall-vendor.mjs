#!/usr/bin/env node
// shufi: keep optional-skills/recall/scripts/vendor/* byte-identical to hooks/lib/*.
//
// Why a copy: Cursor installs (and `--skills copy`) copy ONE skill folder to ~/.cursor/skills/<id>/.
// A script in it that imports ../../../hooks/lib/... finds nothing there and crashes. So the recall
// skill carries its own copy of the two shared modules. hooks/lib/ is the source of truth.
//
//   node scripts/sync-recall-vendor.mjs          copy hooks/lib -> vendor (after editing hooks/lib)
//   node scripts/sync-recall-vendor.mjs --check  exit 1 if they differ (test/skill-copy.test.mjs runs this)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VENDORED = ['sanitize.mjs', 'secrets.mjs'];
export const SRC_DIR = path.join(ROOT, 'hooks', 'lib');
export const DST_DIR = path.join(ROOT, 'optional-skills', 'recall', 'scripts', 'vendor');

export function drift() {
  return VENDORED.filter((n) => { try { return !fs.readFileSync(path.join(SRC_DIR, n)).equals(fs.readFileSync(path.join(DST_DIR, n))); } catch (e) { return true; } });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--check')) {
    const d = drift();
    if (d.length) { console.error('vendor copies differ from hooks/lib: ' + d.join(', ') + '. Run: node scripts/sync-recall-vendor.mjs'); process.exit(1); }
    console.log('vendor copies match hooks/lib');
  } else {
    fs.mkdirSync(DST_DIR, { recursive: true });
    for (const n of VENDORED) fs.copyFileSync(path.join(SRC_DIR, n), path.join(DST_DIR, n));
    console.log('synced ' + VENDORED.join(', '));
  }
}
