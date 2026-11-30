// Setup page: the "Local voice (Chatterbox)" part in Advanced. The catalog row is honest (retired
// upstream, watermark, Hebrew opt-in), the page and the server never run its download, and it is
// only offered on an Apple Silicon Mac or with an NVIDIA card.
//   node --test test/local-voice-card.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const page = fs.readFileSync(path.join(ROOT, 'setup', 'page.html'), 'utf8');
const server = fs.readFileSync(path.join(ROOT, 'setup', 'server.mjs'), 'utf8');
const skills = JSON.parse(fs.readFileSync(path.join(ROOT, 'setup', 'skills-catalog.json'), 'utf8')).skills;
const goals = JSON.parse(fs.readFileSync(path.join(ROOT, 'setup', 'goal-bundles.json'), 'utf8'));
const I18N = new Function(page.slice(page.indexOf('const I18N = {'), page.indexOf('\nfunction tr(')).replace(/^const I18N = /, 'return ').replace(/;\s*$/, ''))();
const row = skills.find((s) => s.id === 'local-voice');

test('catalog: local-voice is an optional, solo, hardware-gated skill that ships as a folder (no install array)', () => {
  assert.ok(row, 'row exists');
  assert.equal(row.name, 'Local voice (Chatterbox)');
  assert.equal(row.description, 'Your assistant can speak, in any voice, free and fully on your Mac');
  assert.equal(row.default, false);
  assert.equal(row.solo, true, 'never part of an install-all press');
  assert.notEqual(row.recommended, true, 'not a Recommended extra');
  assert.equal(row.install, undefined, 'a folder under optional-skills/, not an external row');
  assert.equal(row.detect, 'accelerator');
  assert.ok(fs.existsSync(path.join(ROOT, 'optional-skills', 'local-voice')), 'ships disabled under optional-skills/');
  assert.ok(!JSON.stringify(goals).includes('local-voice'), 'in no goal bundle');
});

test('catalog: the card says the honest things, in English and Hebrew', () => {
  assert.match(row.eta.en, /20 minutes/);
  assert.match(row.eta.en, /GB/);
  const en = row.notes.map((n) => n.en).join(' '), he = row.notes.map((n) => n.he).join(' ');
  assert.match(en, /[Rr]etired/);
  assert.match(en, /watermark/);
  assert.match(en, /Dicta/); assert.match(en, /CC-BY-4\.0/); assert.match(en, /no license file/);
  assert.match(en, /your own|said yes/); assert.match(en, /microphone/);
  assert.match(he, /Dicta/); assert.match(he, /סימן מים/);
  assert.equal(row.notes.length, row.notes.filter((n) => n.en && n.he).length, 'every note has both languages');
  assert.match(row.note, /MIT/); assert.match(row.note, /Copyright \(c\) 2025 Resemble AI/);
  assert.match(row.note, /As of August 2026, Chatterbox is retired research and is no longer maintained\./);
  assert.match(row.run.command, /^bash "\{dir\}\/scripts\/install\.sh" --yes$/);
  assert.ok(!/dicta|hebrew/i.test(row.run.command), 'the card command never fetches the Hebrew parts');
});

test('page: its own Advanced part, out of the extras cards and the manual list; nothing is run from the page', () => {
  assert.match(page, /const NOT_AS_EXTRA = new Set\(\['voice', 'local-voice'\]\)/);
  assert.match(page, /const lv = localVoiceBlock\(\); if \(lv\) out\.push\(part\('voice', tr\('f_vH'\), lv\)\);/);
  const fn = page.slice(page.indexOf('function localVoiceBlock()'), page.indexOf('/* Advanced: something this page cannot finish alone.'));
  assert.ok(fn.length > 200);
  assert.doesNotMatch(fn, /post\(|fetch\(/, 'the block only shows the command (copyCmd) and the switch-on press');
  assert.match(fn, /copyCmd\(r\.run\.command\)/);
  assert.match(fn, /if \(off\) \{ card\.append\([^\n]*f_vOffM[^\n]*return card; \}/, 'unsupported machines get the warning and no button or command');
  for (const l of ['en', 'he']) for (const k of ['f_vH', 'f_vOpt', 'f_vOff', 'f_vOffM', 'f_vOnBtn', 'f_vOnM', 'f_vAsk', 'f_vCmd', 'f_vSrc']) assert.ok(I18N[l][k], `${l}.${k}`);
  assert.match(I18N.en.f_vOnM, /downloads nothing/);
});

test('server: run.command is only resolved for display, never handed to a process', () => {
  assert.match(server, /s\.run\.command\.replace\('\{dir\}'/);
  const lines = server.split('\n').filter((l) => l.includes('run.command') || /\.run\b/.test(l));
  for (const l of lines) assert.ok(/^\s*\/\//.test(l) || /run\.command\.replace\('\{dir\}'|\.\.\.\(run \?/.test(l), 'only display uses: ' + l.trim());
});

function startServer(accel) {
  return new Promise((resolve, reject) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-lv-'));
    const child = spawn(process.execPath, [path.join(ROOT, 'setup', 'server.mjs')], {
      env: { PATH: process.env.PATH, HOME: home, JARVIS_HUB: path.join(home, 'hub'), JARVIS_NO_OPEN: '1', JARVIS_ACCELERATOR: accel }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let buf = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('server did not start')); }, 15000);
    child.stdout.on('data', (d) => {
      buf += d;
      const m = buf.match(/http:\/\/127\.0\.0\.1:(\d+)\/\?t=([0-9a-f]+)/);
      if (m) { clearTimeout(timer); resolve({ child, base: `http://127.0.0.1:${m[1]}`, token: m[2], home }); }
    });
  });
}
const call = (s, p, body) => fetch(s.base + p, { method: body === undefined ? 'GET' : 'POST', headers: { 'x-jarvis-token': s.token, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

test('server: on Apple Silicon the row is available and its command points at the skill folder', async () => {
  const s = await startServer('apple-silicon');
  try {
    const { skills: rows } = await (await call(s, '/api/skills')).json();
    const r = rows.find((x) => x.id === 'local-voice');
    assert.equal(r.precondition_met, true);
    assert.equal(r.enabled, false, 'off until the person presses');
    assert.equal(r.run.command, `bash "${path.join(ROOT, 'optional-skills', 'local-voice')}/scripts/install.sh" --yes`);
  } finally { s.child.kill(); }
});

test('server: on a machine without Apple Silicon or NVIDIA it is blocked and cannot be switched on', async () => {
  const s = await startServer('none');
  try {
    const { skills: rows } = await (await call(s, '/api/skills')).json();
    assert.equal(rows.find((x) => x.id === 'local-voice').precondition_met, false);
    const res = await call(s, '/api/skills', { id: 'local-voice', enabled: true });
    assert.equal(res.status, 409);
    const body = await res.json();
    assert.equal(body.action, 'unsupported');
    assert.ok(!fs.existsSync(path.join(ROOT, 'skills', 'local-voice')), 'nothing moved');
  } finally { s.child.kill(); }
});
