// A person who already uses Claude (own skills, settings, CLAUDE.md) presses the one Basics button:
// the second brain is built, and nothing of theirs is touched. Real subprocess, throwaway HOME,
// no `claude` on PATH (so no network and no tool connections).
//   node --test test/mom-ready.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const sums = (dir) => Object.fromEntries(walk(dir).map((f) => [path.relative(dir, f), crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex')]));

function fixture() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-mom-')));
  const bin = path.join(home, '..', path.basename(home) + '-bin');
  fs.mkdirSync(bin);
  fs.symlinkSync(process.execPath, path.join(bin, 'node'));
  const cl = path.join(home, '.claude');
  fs.mkdirSync(path.join(cl, 'skills', 'done'), { recursive: true });
  fs.mkdirSync(path.join(cl, 'skills', 'my-recipes'), { recursive: true });
  fs.writeFileSync(path.join(cl, 'skills', 'done', 'SKILL.md'), '---\nname: done\ndescription: her own done\n---\nHERS\n');
  fs.writeFileSync(path.join(cl, 'skills', 'my-recipes', 'SKILL.md'), '---\nname: my-recipes\ndescription: recipes\n---\n');
  fs.writeFileSync(path.join(cl, 'settings.json'), '{"model":"sonnet","permissions":{"allow":["Bash(ls:*)"]}}\n');
  fs.writeFileSync(path.join(cl, 'CLAUDE.md'), '# My notes\nCall me Ima.\n');
  fs.writeFileSync(path.join(home, '.claude.json'), '{"mcpServers":{"mine":{"command":"echo"}}}\n');
  return { home, bin };
}
const run = ({ home, bin }, args) => spawnSync(process.execPath, [path.join(ROOT, 'setup', 'agent.mjs'), ...args], {
  encoding: 'utf8', timeout: 60000,
  env: { PATH: bin + ':/usr/bin:/bin', HOME: home, JARVIS_NO_OPEN: '1', SHUFI_TTY: 'none' },
});

test('Basics builds the second brain (notes, inbox, wiki) and the CLAUDE.md block, and leaves her own files alone', () => {
  const fx = fixture();
  const before = sums(path.join(fx.home, '.claude'));
  const beforeJson = fs.readFileSync(path.join(fx.home, '.claude.json'), 'utf8');
  const r = run(fx, ['setup']);
  assert.match(r.stdout, /✓ Building your second brain/, r.stdout + r.stderr);
  const hub = path.join(fx.home, 'jarvis-hub');
  for (const f of ['MEMORY.md', 'knowledge/index.md', 'raw/README.md', 'wiki/index.md', 'working-rules.md']) {
    assert.ok(fs.existsSync(path.join(hub, f)), f + ' exists');
  }
  const md = fs.readFileSync(path.join(fx.home, '.claude', 'CLAUDE.md'), 'utf8');
  assert.ok(md.startsWith('# My notes\nCall me Ima.\n'), 'her text is kept byte for byte at the top');
  assert.equal((md.match(/shufi-memory:begin/g) || []).length, 1);
  assert.ok(fs.existsSync(path.join(fx.home, '.claude', 'CLAUDE.md.shufi-bak')), 'a backup of her CLAUDE.md');
  assert.equal(fs.readFileSync(path.join(fx.home, '.claude', 'CLAUDE.md.shufi-bak'), 'utf8'), '# My notes\nCall me Ima.\n');
  const after = sums(path.join(fx.home, '.claude'));
  for (const [f, h] of Object.entries(before)) if (f !== 'CLAUDE.md') assert.equal(after[f], h, f + ' unchanged');
  assert.equal(fs.readFileSync(path.join(fx.home, '.claude.json'), 'utf8'), beforeJson, 'her MCP config is not touched without claude on PATH');
});

test('Basics twice: the second run changes nothing, and a hand edit of MEMORY.md survives', () => {
  const fx = fixture();
  run(fx, ['setup']);
  const hub = path.join(fx.home, 'jarvis-hub');
  fs.appendFileSync(path.join(hub, 'MEMORY.md'), '\n- [Mine](mine.md) - written by hand\n');
  const snap = sums(fx.home);
  const r = run(fx, ['setup']);
  assert.match(r.stdout, /✓ Building your second brain/, r.stdout + r.stderr);
  const now = sums(fx.home);
  for (const f of Object.keys(snap)) {
    if (f.includes('.git/') || f.endsWith('jarvis-config.json') || f.includes('reports/')) continue;
    assert.equal(now[f], snap[f], f + ' unchanged by the second run');
  }
  assert.match(fs.readFileSync(path.join(hub, 'MEMORY.md'), 'utf8'), /written by hand/);
});

test('the setup page names the new step in both languages', () => {
  const page = fs.readFileSync(path.join(ROOT, 'setup', 'page.html'), 'utf8');
  assert.match(page, /SETUP_STEP_KEYS = \['folder', 'brain'/);
  assert.equal((page.match(/f_st_brain:/g) || []).length, 2);
});

test('git: on a Mac, the developer-tools stub at /usr/bin/git counts as missing and is never run', () => {
  const s = fs.readFileSync(path.join(ROOT, 'setup', 'server.mjs'), 'utf8');
  assert.match(s, /\/usr\/bin\/git[\s\S]{0,200}xcode-select/);
  assert.match(s, /hasCommand\('git'\) \? runCommand\('git', \['--version'\]\)/);
});

test('Install Shufi.command: English by default, offers Hebrew before installing anything, "n" installs nothing', () => {
  const cmd = path.join(ROOT, 'Install Shufi.command');
  const src = fs.readFileSync(cmd, 'utf8');
  assert.match(src, /For Hebrew, type h/);
  assert.match(src, /button returned:עברית/);
  assert.match(src, /h \| H \| he \| HE \| He \| עברית\) yes=1; SHUFI_LANG=he/);
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-cmd-')));
  const r = spawnSync('sh', [cmd], { input: 'n\n', encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: home, SHUFI_NO_DIALOG: '1', SHUFI_NO_CLEAR: '1' } });
  assert.match(r.stdout, /Nothing was installed/);
  assert.deepEqual(fs.readdirSync(home), [], 'nothing written anywhere');
});
