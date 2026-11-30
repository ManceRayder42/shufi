// Setup page and server: the mechanical fixes for a first-time, Hebrew-speaking Mac user.
// Dead-end text, idle caps, the page language handed over by the launcher, no jargon,
// no Homebrew, and the real last step ("how to open Claude Code").
//   node --test test/setup-fixes.test.mjs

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
const I18N = new Function(page.slice(page.indexOf('const I18N = {'), page.indexOf('\nfunction tr(')).replace(/^const I18N = /, 'return ').replace(/;\s*$/, ''))();

// Starts the real server in a throwaway HOME. `extraEnv` may set SHUFI_LANG.
function startServer(extraEnv = {}) {
  return new Promise((resolve, reject) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-fix-'));
    const child = spawn(process.execPath, [path.join(ROOT, 'setup', 'server.mjs')], {
      env: { PATH: process.env.PATH, HOME: home, JARVIS_HUB: path.join(home, 'hub'), JARVIS_NO_OPEN: '1', ...extraEnv }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let buf = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('server did not start')); }, 15000);
    child.stdout.on('data', (d) => {
      buf += d;
      const m = buf.match(/(http:\/\/127\.0\.0\.1:(\d+)\/\?t=([0-9a-f]+)(&lang=[a-z]+)?)\s/);
      if (m) { clearTimeout(timer); resolve({ child, base: `http://127.0.0.1:${m[2]}`, token: m[3], url: m[1], out: () => buf, home }); }
    });
  });
}

test('linkOff: no slash command outside Claude; it says to run `shufi start` again, in both languages', () => {
  assert.match(I18N.en.linkOff, /shufi start/);
  assert.match(I18N.he.linkOff, /shufi start/);
  assert.match(I18N.he.linkOff, /[֐-׿]/);
  for (const l of ['en', 'he']) assert.ok(!I18N[l].linkOff.includes('/shufi-setup'), `${l}.linkOff`);
});

test('no user-facing text sends anyone to /shufi-setup, brew, or a jargon word (both languages)', () => {
  const values = [];
  for (const l of ['en', 'he']) for (const [k, v] of Object.entries(I18N[l])) values.push(...(Array.isArray(v) ? v.flat(3).map(String) : [String(v)]).map((t) => [l + '.' + k, t]));
  const banned = [/\/shufi-setup/, /\bbrew\b/i, /\bhomebrew\b/i, /\bnest\b/i, /\bhub\b/i, /Node\.js/i, /git identity/i, /\bBun\b/, /הקן/, /בקן/, /לקן/, /גיט/];
  for (const [k, t] of values) for (const re of banned) assert.ok(!re.test(t), `${k} contains ${re}: ${t}`);
  // the step titles the page falls back to
  const defs = page.match(/const STEP_DEFS = \{([\s\S]*?)\n\};/)[1];
  for (const re of banned) assert.ok(!re.test(defs), `STEP_DEFS contains ${re}`);
  assert.ok(!/(^|[^\w.-])\/shufi-setup/.test(page.replace(/\/\*[\s\S]*?\*\//g, '')), 'the page never mentions /shufi-setup outside comments');
  assert.ok(!/\bbrew\b/i.test(page.replace(/\/\*[\s\S]*?\*\//g, '')), 'the page never mentions brew');
});

test('the server never offers a Homebrew line: Mac gets the download page, a git identity needs no terminal line', () => {
  const manual = server.slice(server.indexOf('function manualInstall('), server.indexOf('function parseSemver('));
  assert.ok(!/'brew '/.test(manual), 'manualInstall must not build a brew command');
  assert.match(manual, /if \(IS_MAC\) return 'see ' \+ pkg\.url/);
  const manualFor = server.slice(server.indexOf('function manualFor('), server.indexOf('// One row for the page.'));
  assert.ok(!/'brew '/.test(manualFor), 'manualFor must not build a brew command');
  const pre = server.slice(server.indexOf('function runPreflight('), server.indexOf('function writeSecretToEnvFile('));
  assert.ok(!/git config --global/.test(pre), 'no "git config --global" fix line is handed to the user by the preflight');
  assert.ok(!/id: 'git-identity'[^}]*fix:/.test(pre), 'the git identity check carries no fix line');
});

test('the idle caps are minutes, built from the constants, and no log line still says the old numbers', () => {
  const ms = (name) => new Function('return ' + server.match(new RegExp(`const ${name} = ([^;]+);`))[1].replace(/_/g, ''))();
  assert.equal(ms('FIRST_HEARTBEAT_GRACE_MS'), 15 * 60 * 1000);
  assert.equal(ms('HEARTBEAT_IDLE_MS'), 5 * 60 * 1000);
  assert.equal(ms('HARD_CAP_MS'), 60 * 60 * 1000);
  assert.ok(ms('FIRST_HEARTBEAT_GRACE_MS') >= 15 * 60 * 1000 && ms('HARD_CAP_MS') >= 60 * 60 * 1000);
  assert.ok(!/\b180s\b|\b90s\b|10 minute|180 seconds/.test(server), 'a stale number is still written somewhere');
  assert.match(server, /minutes\(HARD_CAP_MS\)/);
  assert.match(server, /minutes\(FIRST_HEARTBEAT_GRACE_MS\)/);
});

test('English by default: only SHUFI_LANG=he puts &lang=he after the token; en or anything else adds nothing', async () => {
  const s = await startServer({ SHUFI_LANG: 'he' });
  try {
    assert.match(s.url, /^http:\/\/127\.0\.0\.1:\d+\/\?t=[0-9a-f]+&lang=he$/, 'token first, then lang');
    const html = await (await fetch(s.url)).text();
    assert.match(html, /<title>Shufi/, 'the url with &lang still opens the page');
  } finally { s.child.kill(); }
  for (const other of [undefined, '', 'en', 'fr', 'he-IL']) {
    const o = await startServer(other === undefined ? { LANG: 'he_IL.UTF-8' } : { SHUFI_LANG: other, LANG: 'he_IL.UTF-8' });
    try { assert.ok(!o.url.includes('lang='), `SHUFI_LANG=${other}: never &lang=en, never from LANG`); } finally { o.child.kill(); }
  }
  assert.match(server, /xdg-open|\['open', \[url\]\]/);
  assert.ok(!/spawn\(opener\[0\], \[?['"]?http/.test(server), 'the opener is given the same url that is printed');
});

test('the page never guesses Hebrew from the browser; only ?lang=he or the saved toggle', () => {
  const boot = page.slice(page.indexOf('(function () {'), page.indexOf('d.dataset.theme = t;'));
  assert.ok(!/navigator\.language/.test(boot), 'no navigator.language in the first-paint language pick');
  assert.match(boot, /if \(l !== 'he' && l !== 'en'\) l = 'en';/);
});

test('the language toggle is remembered across restarts (new port each run): POST /api/lang', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-lang-'));
  const env = { HOME: home, JARVIS_HUB: path.join(home, 'hub') };
  const post = (s, body) => fetch(s.base + '/api/lang', { method: 'POST', headers: { 'content-type': 'application/json', 'x-jarvis-token': s.token, origin: s.base }, body: JSON.stringify(body) });
  let s = await startServer(env);
  try {
    assert.ok(!s.url.includes('lang='));
    assert.equal((await post(s, { lang: 'xx' })).status, 400);
    const r = await post(s, { lang: 'he' });
    assert.equal(r.status, 200, await r.text());
    assert.equal(fs.readFileSync(path.join(home, '.shufi', 'setup-lang'), 'utf8').trim(), 'he');
  } finally { s.child.kill(); }
  s = await startServer(env);
  try {
    assert.match(s.url, /&lang=he$/, 'the next run opens in Hebrew');
    assert.equal((await post(s, { lang: 'en' })).status, 200);
    assert.equal(fs.existsSync(path.join(home, '.shufi', 'setup-lang')), false, 'English removes the file');
  } finally { s.child.kill(); }
  // an explicit SHUFI_LANG=en wins over a saved Hebrew toggle
  fs.writeFileSync(path.join(home, '.shufi', 'setup-lang'), 'he\n');
  s = await startServer({ ...env, SHUFI_LANG: 'en' });
  try { assert.ok(!s.url.includes('lang=')); } finally { s.child.kill(); }
});

test('the terminal text follows SHUFI_LANG and names `shufi start`, with the cap numbers from the constants', async () => {
  const he = await startServer({ SHUFI_LANG: 'he' });
  const en = await startServer({ SHUFI_LANG: 'en' });
  try {
    for (let i = 0; i < 40 && !(/shufi start/.test(he.out()) && /shufi start/.test(en.out())); i++) await new Promise((r) => setTimeout(r, 50));
    assert.match(he.out(), /[֐-׿]/);
    assert.match(he.out(), /shufi start/);
    assert.match(he.out(), /15 דקות/);
    assert.match(en.out(), /Shufi setup is running/);
    assert.match(en.out(), /15 minutes/);
    assert.match(en.out(), /`shufi start`/);
    assert.ok(!/\/shufi-setup/.test(en.out()) && !/\/shufi-setup/.test(he.out()));
  } finally { he.child.kill(); en.child.kill(); }
});

test('finish step: a real "how to open Claude Code" with a copy button and the "say done" habit, in Hebrew and English', () => {
  for (const l of ['en', 'he']) for (const k of ['DONE_finish', 'SAY_finish', 'f_fHowH', 'f_fS1', 'f_fS2', 'f_fHabitH', 'f_fS3', 'f_fBackH', 'f_fBackM']) assert.ok(I18N[l][k], `${l}.${k}`);
  assert.match(I18N.he.f_fS3, /סיימתי/);
  assert.match(I18N.en.f_fS3, /done/);
  assert.match(I18N.en.f_fS1, /Space/);
  assert.match(I18N.he.f_fS1, /Enter/);
  assert.match(page, /tf\('f_fS1', 'Terminal'\)/, 'the app name is passed in, so it stays left to right inside a Hebrew sentence');
  const fin = page.slice(page.indexOf('  finish() {'), page.indexOf('function renderStepForm()'));
  assert.match(fin, /copyCmd\('claude'\)/, 'the claude command has a copy button');
  assert.match(fin, /copyCmd\('shufi start'\)/, 'the way back to this page has a copy button');
  assert.ok(!/shufi-setup/.test(fin), 'the finish step no longer lists /shufi-setup');
  assert.match(page, /DONE_finish: /);
});

test('the page comments no longer claim the steps are English-only', () => {
  assert.ok(!/stay English/i.test(page));
  assert.ok(!/English left to right/i.test(page));
});
