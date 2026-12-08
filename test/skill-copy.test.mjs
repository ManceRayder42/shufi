// A skill folder must work when it is copied on its own. Cursor installs copy ONE folder to
// ~/.cursor/skills/<id>/ (setup/hosts.mjs syncSkills, default mode 'copy'; also `--skills copy`), so a
// script that imports from ../../../hooks/lib/ finds nothing there and crashes.
//   node --test test/skill-copy.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { drift, VENDORED, SRC_DIR, DST_DIR } from '../scripts/sync-recall-vendor.mjs';
import { discoverSkills } from '../scripts/scan-skills.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-copy-'));
const j = (...p) => p.join('');

test('vendor: the recall copies of sanitize.mjs and secrets.mjs are byte-identical to hooks/lib', () => {
  assert.deepEqual(VENDORED.slice().sort(), ['sanitize.mjs', 'secrets.mjs']);
  for (const n of VENDORED) assert.ok(fs.readFileSync(path.join(SRC_DIR, n)).equals(fs.readFileSync(path.join(DST_DIR, n))), n + ' drifted: run node scripts/sync-recall-vendor.mjs');
  assert.deepEqual(drift(), []);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts', 'sync-recall-vendor.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

// Static: no script in a shipped skill imports or requires a relative path that leaves its own folder.
const SPEC = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)['"](\.{1,2}\/[^'"]*)['"]/gm;
test('skills: no script imports a relative path that leaves its own skill folder', () => {
  const offenders = [];
  for (const rel of discoverSkills()) {
    const dir = path.join(ROOT, rel);
    (function walk(d) {
      for (const n of fs.readdirSync(d)) {
        if (n === 'node_modules') continue;
        const p = path.join(d, n);
        if (fs.statSync(p).isDirectory()) { walk(p); continue; }
        if (!/\.(mjs|js|cjs)$/.test(n)) continue;
        const src = fs.readFileSync(p, 'utf8');
        for (const m of src.matchAll(SPEC)) {
          const target = path.resolve(path.dirname(p), m[1]);
          if (target !== dir && !target.startsWith(dir + path.sep)) offenders.push(path.relative(ROOT, p) + ' -> ' + m[1]);
        }
      }
    })(dir);
  }
  assert.deepEqual(offenders, [], 'these only work inside the full plugin checkout');
});

// Dynamic: a REAL copy (not a symlink) of the recall folder, outside the repo, runs its scripts.
function copyRecall() {
  const dest = path.join(tmp(), 'recall');
  fs.cpSync(path.join(ROOT, 'optional-skills', 'recall'), dest, { recursive: true, dereference: true });
  assert.ok(!path.resolve(dest).startsWith(ROOT + path.sep), 'copy is outside the repo');
  assert.ok(!fs.lstatSync(dest).isSymbolicLink());
  assert.ok(!fs.existsSync(path.join(path.dirname(dest), 'hooks')), 'no hooks/ next to the copy');
  return dest;
}
const node = (file, args, env) => spawnSync(process.execPath, [file, ...args], { encoding: 'utf8', env: { PATH: process.env.PATH, ...env }, timeout: 20000 });

test('recall copied on its own: search.mjs, extract.mjs and worker.mjs all load and run', () => {
  const dest = copyRecall();
  const home = tmp();
  const hub = path.join(home, 'hub');
  fs.mkdirSync(path.join(hub, 'staging', 'session-notes'), { recursive: true });
  fs.writeFileSync(path.join(hub, 'staging', 'session-notes', '2026-12-08-abc.md'), '# Note\n**Goal:** ship the thing\n');
  const env = { HOME: home, JARVIS_HUB: hub };

  // search: with no terms it prints usage (exit 2) only after every import resolved; with a term it finds the note
  const noArgs = node(path.join(dest, 'scripts', 'search.mjs'), [], env);
  assert.equal(noArgs.status, 2, noArgs.stderr);
  assert.match(noArgs.stdout, /usage: search\.mjs/);
  const found = node(path.join(dest, 'scripts', 'search.mjs'), ['ship', '--notes-only'], env);
  assert.equal(found.status, 0, found.stderr);
  assert.match(found.stdout, /\[note\] 2026-12-08-abc\.md/);

  // extract: a real transcript with a key in it comes out redacted (so vendor/secrets.mjs loaded and works)
  const key = j('sk', '-ant-api03-', 'AbCdEfGhIjKlMnOpQrStUvWx');
  const rows = Array.from({ length: 6 }, (_, i) => ({ type: 'user', message: { content: i === 1 ? 'my key is ' + key + ' and split ' + j('sk', '-', '​', 'AbCdEfGhIjKlMnOpQrStUvWx') : 'message ' + i }, timestamp: '2026-12-08T10:00:00Z', cwd: '/x', sessionId: 's1' }));
  const tr = path.join(home, 't.jsonl');
  fs.writeFileSync(tr, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const ex = node(path.join(dest, 'scripts', 'extract.mjs'), [tr], env);
  assert.equal(ex.status, 0, ex.stderr);
  assert.ok(ex.stdout.includes('[REDACTED]') && !ex.stdout.includes('AbCdEfGhIjKlMnOpQrStUvWx'), ex.stdout.slice(0, 400));
  assert.equal(node(path.join(dest, 'scripts', 'extract.mjs'), [], env).status, 2, 'extract with no file prints usage after loading');

  // worker: full run against a fake claude, the digest it sends is fenced and sanitised (vendor/sanitize.mjs loaded)
  const fake = path.join(home, 'claude');
  fs.writeFileSync(fake, '#!' + process.execPath + '\nimport fs from "node:fs";\nfs.writeFileSync(' + JSON.stringify(path.join(home, 'call.txt')) + ', fs.readFileSync(0, "utf8"));\nprocess.stdout.write("# Note\\n**Goal:** x\\n");\n', { mode: 0o755 });
  const w = node(path.join(dest, 'scripts', 'worker.mjs'), [tr, 's1', 'other', hub], { ...env, JARVIS_CLAUDE_BIN: fake });
  assert.equal(w.status, 0, w.stderr);
  const sent = fs.readFileSync(path.join(home, 'call.txt'), 'utf8');
  assert.match(sent, /<digest>[\s\S]*<\/digest>/);
  assert.ok(sent.includes('[REDACTED]'));
  assert.ok(fs.readdirSync(path.join(hub, 'staging', 'session-notes')).some((n) => /-s1\.md$/.test(n)), 'the note was written');
  assert.ok(!/ERR_MODULE_NOT_FOUND|Cannot find module/.test(w.stderr + w.stdout));
});

test('recall run through a symlink (an enabled optional skill) prints its digest', () => {
  const home = tmp();
  const link = path.join(home, 'recall');
  fs.symlinkSync(path.join(ROOT, 'optional-skills', 'recall'), link);
  const rows = Array.from({ length: 6 }, (_, i) => ({ type: 'user', message: { content: 'message ' + i }, timestamp: '2026-12-08T10:00:00Z', cwd: '/x', sessionId: 's1' }));
  const tr = path.join(home, 't.jsonl');
  fs.writeFileSync(tr, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const r = node(path.join(link, 'scripts', 'extract.mjs'), [tr], { HOME: home });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /USER MESSAGES: 6/);
});

test('recall copied on its own: the same copy would have crashed with the old ../../../hooks/lib imports', () => {
  const dest = copyRecall();
  const lib = path.join(dest, 'scripts', 'lib.mjs');
  fs.writeFileSync(lib, fs.readFileSync(lib, 'utf8').replace("'./vendor/secrets.mjs'", "'../../../hooks/lib/secrets.mjs'"));
  const r = node(path.join(dest, 'scripts', 'search.mjs'), ['x'], { HOME: tmp() });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Cannot find module|ERR_MODULE_NOT_FOUND/, 'the test setup really can fail');
});
