// Telegram inside Install-all, through the real setup server (POST /api/telegram/auto-create { install_all: true }).
// Stand-ins: `claude` (plays the Chrome session that drives BotFather), `launchctl`, `open`, `bun`, and a local getMe.
// Nothing here talks to Telegram, Chrome, launchd or a model; no real bot is made; every HOME is a throwaway.
//   node --test test/telegram-install-all.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = '123456789:AAFAKEFAKEFAKEFAKEFAKEFAKEFAKE';
const EXT = 'fcoeoabgfenejglbffodgkkbkcdhcgfn';
const mac = process.platform === 'darwin';
const tmp = (p) => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), p));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

// bun: 'own' = in ~/.shufi/bun/bin (where the launcher and the phone LaunchAgent look), 'path' = only on this process's PATH, false = nowhere
function fixture({ extension = true, bun = 'own', loginAfter = 1 } = {}) {
  const home = tmp('shufi-tgall-');
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin);
  const mk = (name, body) => fs.writeFileSync(path.join(bin, name), '#!/bin/sh\n' + body, { mode: 0o755 });
  mk('claude', `case "$1" in --version) echo "2.1.325 (Claude Code)"; exit 0 ;; plugin) echo "plugin $*" >> "$HOME/claude-calls.log"; exit 0 ;; esac
echo "driver" >> "$HOME/claude-calls.log"
n=$(cat "$HOME/n" 2>/dev/null || echo 0); n=$((n+1)); echo $n > "$HOME/n"
if [ "$n" -lt "${loginAfter}" ]; then echo 'SHUFI_RESULT {"status":"not_logged_in"}'; else echo 'SHUFI_RESULT {"status":"ok","username":"shufi_x_bot","token":"${TOKEN}"}'; fi\n`);
  mk('launchctl', 'echo "$*" >> "$HOME/launchctl.log"\ncase "$1" in print) [ -f "$HOME/.loaded" ] && { echo "state = running"; exit 0; } || exit 113 ;; bootstrap) touch "$HOME/.loaded" ;; esac\nexit 0\n');
  mk('open', 'echo "$*" >> "$HOME/open.log"\nexit 0\n');   // the real `open` would open the real browser
  if (bun === 'path') mk('bun', 'echo 1.5.0\n');
  if (bun === 'own') { fs.mkdirSync(path.join(home, '.shufi', 'bun', 'bin'), { recursive: true }); fs.writeFileSync(path.join(home, '.shufi', 'bun', 'bin', 'bun'), '#!/bin/sh\necho 1.5.0\n', { mode: 0o755 }); }
  fs.mkdirSync(path.join(home, 'Applications', 'Google Chrome.app'), { recursive: true });
  if (extension) fs.mkdirSync(path.join(home, 'Library', 'Application Support', 'Google', 'Chrome', 'Default', 'Extensions', EXT), { recursive: true });
  return { home, bin, log: (n) => { try { return fs.readFileSync(path.join(home, n), 'utf8'); } catch { return ''; } } };
}

async function serve(f, env = {}) {
  const getMe = http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: true, result: { is_bot: true, username: 'shufi_x_bot' } })); });
  await new Promise((r) => getMe.listen(0, '127.0.0.1', r));
  return new Promise((resolve, reject) => {
    const out = { text: '', getMe };
    const child = spawn(process.execPath, [path.join(ROOT, 'setup', 'server.mjs')], {
      env: { PATH: f.bin + ':/usr/bin:/bin:/usr/sbin:/sbin:' + path.dirname(process.execPath), HOME: f.home, JARVIS_NO_OPEN: '1', SHUFI_TELEGRAM_API: 'http://127.0.0.1:' + getMe.address().port,
        SHUFI_TG_LOGIN_BACKOFF_SECONDS: '1,1,1', SHUFI_BUN_NO_SYSTEM: '1', SHUFI_BUN_DIST_URL: 'file:///does/not/exist', ...env }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const timer = setTimeout(() => { child.kill(); reject(new Error('server did not start')); }, 15000);
    const grab = (d) => { out.text += d; const m = out.text.match(/http:\/\/127\.0\.0\.1:(\d+)\/\?t=([0-9a-f]+)/); if (m && !out.base) { clearTimeout(timer); out.base = `http://127.0.0.1:${m[1]}`; out.token = m[2]; out.child = child; resolve(out); } };
    child.stdout.on('data', grab); child.stderr.on('data', grab);
    out.stop = () => { child.kill(); getMe.close(); };
    out.call = async (m, p, body) => { const r = await fetch(out.base + p, { method: m, headers: { 'x-jarvis-token': out.token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }); const text = await r.text(); return { status: r.status, text, type: r.headers.get('content-type'), json: () => JSON.parse(text) }; };
    out.until = async (pred, ms = 20000) => { const t0 = Date.now(); const seen = []; for (;;) { const r = await out.call('GET', '/api/telegram/auto-status'); seen.push(r.text); const j = r.json(); if (pred(j)) return { j, seen }; if (Date.now() - t0 > ms) throw new Error('timeout, last: ' + r.text); await sleep(150); } };
  });
}

test('install-all: waits for a Telegram Web sign-in by itself, then makes the bot, turns the phone link on and brings the page forward when the code is waiting', { skip: !mac }, async () => {
  const f = fixture({ loginAfter: 3 });
  fs.mkdirSync(path.join(f.home, 'Jarvis'));
  const srv = await serve(f);
  try {
    const seen = [];
    const start = await srv.call('POST', '/api/telegram/auto-create', { install_all: true }); seen.push(start.text);
    assert.equal(start.status, 202);
    const wait = await srv.until((j) => j.state === 'waiting_login'); seen.push(...wait.seen);
    assert.equal(wait.j.installAll, true); assert.equal(wait.j.phase, 'login'); assert.ok(wait.j.waitSeconds > 0 && wait.j.waitSeconds <= 3);
    const ask = await srv.until((j) => j.state === 'needs_trust'); seen.push(...ask.seen);
    assert.equal(f.log('launchctl.log').includes('bootstrap'), false, 'the hidden session does not start before the person trusted the folder');
    assert.match(f.log('open.log'), /127\.0\.0\.1/, 'the page with the button is brought forward');
    fs.rmSync(path.join(f.home, 'open.log')); fs.writeFileSync(path.join(f.home, 'open.log'), '-a Google Chrome https://web.telegram.org/k/\n');
    assert.equal((await srv.call('POST', '/api/phone/trust', {})).status, 200);
    const done = await srv.until((j) => j.state === 'ok'); seen.push(...done.seen);
    assert.equal(done.j.username, 'shufi_x_bot');
    assert.equal(f.log('claude-calls.log').split('\n').filter((l) => l === 'driver').length, 3, 'two refused tries while signing in, then the real one');
    assert.match(f.log('open.log'), /-a Google Chrome https:\/\/web\.telegram\.org\/k\/\n/, 'Telegram Web is opened once, in Chrome');
    assert.equal(f.log('open.log').split('\n').filter((l) => /web\.telegram\.org/.test(l)).length, 1, 'only once');
    assert.match(f.log('launchctl.log'), /bootstrap gui\/\d+ .*ai\.shufi\.phone\.plist/);
    assert.ok(fs.existsSync(path.join(f.home, 'Library', 'LaunchAgents', 'ai.shufi.phone.plist')));
    assert.match(f.log('claude-calls.log'), /plugin install telegram@claude-plugins-official/);
    const env = path.join(f.home, '.claude', 'channels', 'telegram', '.env');
    assert.equal(fs.readFileSync(env, 'utf8'), 'TELEGRAM_BOT_TOKEN=' + TOKEN + '\n');
    assert.equal((fs.statSync(env).mode & 0o777).toString(8), '600');
    for (const t of seen) assert.ok(!t.includes(TOKEN));
    assert.ok(!srv.text.includes(TOKEN));

    // the first person to write to the bot: the page is brought forward (one `open` of its own address)
    const dir = path.join(f.home, '.claude', 'channels', 'telegram');
    fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ allowFrom: [], pending: { A1B2C3: { senderId: '42', chatId: '42', expiresAt: Date.now() + 600000 } } }));
    for (let i = 0; i < 40 && !/127\.0\.0\.1/.test(f.log('open.log')); i++) await sleep(200);
    assert.match(f.log('open.log'), new RegExp('http://127\\.0\\.0\\.1:' + srv.base.split(':')[2] + '/\\?t=' + srv.token));
    const st = (await srv.call('GET', '/api/phone/status')).json();
    assert.deepEqual(st.pending, [{ code: 'A1B2C3', sender_id: '42' }]);
    assert.equal((await srv.call('POST', '/api/phone/approve', { code: 'A1B2C3' })).status, 200);
    assert.equal((await srv.call('GET', '/api/phone/status')).json().paired, 1);
    for (const x of walk(f.home)) if (x !== env && !x.startsWith(f.bin)) assert.ok(!fs.readFileSync(x, 'utf8').includes(TOKEN), x);
  } finally { srv.stop(); }
});

test('install-all: never tries without a definite Chrome + extension (no model call), and says so as its own state', { skip: !mac }, async () => {
  const f = fixture({ extension: false });
  const srv = await serve(f);
  try {
    await srv.call('POST', '/api/telegram/auto-create', { install_all: true });
    const r = await srv.until((j) => j.state !== 'running');
    assert.equal(r.j.state, 'no_chrome'); assert.equal(r.j.reason, 'extension');
    assert.equal(f.log('claude-calls.log'), '', 'claude was not run at all');
    assert.equal(f.log('open.log'), '');
    assert.ok(!fs.existsSync(path.join(f.home, '.claude', 'channels', 'telegram', '.env')));
  } finally { srv.stop(); }
});

test('install-all: a Telegram Web sign-in that never happens ends after the wait with not_logged_in; the by-hand button still works afterwards', { skip: !mac }, async () => {
  const f = fixture({ loginAfter: 999 });
  const srv = await serve(f);
  try {
    await srv.call('POST', '/api/telegram/auto-create', { install_all: true });
    const r = await srv.until((j) => j.state === 'not_logged_in', 30000);
    assert.equal(r.j.installAll, true);
    assert.equal(f.log('claude-calls.log').split('\n').filter((l) => l === 'driver').length, 4, 'never more than 4 model calls while waiting for the sign-in');
    assert.equal(f.log('open.log').split('\n').filter((l) => /web\.telegram\.org/.test(l)).length, 1);
    assert.equal((await srv.call('POST', '/api/telegram/auto-create', {})).status, 202, 'the page button runs it again');
  } finally { srv.stop(); }
});

test('install-all: without bun and with no way to download it, it stops at no_bun before any model call', { skip: !mac }, async () => {
  const f = fixture({ bun: false });
  const srv = await serve(f);
  try {
    await srv.call('POST', '/api/telegram/auto-create', { install_all: true });
    const r = await srv.until((j) => j.state !== 'running', 30000);
    assert.equal(r.j.state, 'no_bun');
    assert.equal(f.log('claude-calls.log'), '');
  } finally { srv.stop(); }
});

test('install-all: bun that is only on this process\'s PATH does not count (the phone LaunchAgent would not see it); the one in ~/.shufi/bun does, in the preflight too', { skip: !mac }, async () => {
  const f = fixture({ bun: 'path' });
  const srv = await serve(f);
  try {
    await srv.call('POST', '/api/telegram/auto-create', { install_all: true });
    assert.equal((await srv.until((j) => j.state !== 'running', 30000)).j.state, 'no_bun');
  } finally { srv.stop(); }
  const g = fixture({ bun: 'own' });
  const s2 = await serve(g);
  try {
    const pf = (await s2.call('GET', '/api/preflight?refresh=1')).json().checks.find((c) => c.id === 'bun');
    assert.equal(pf.ok, true, JSON.stringify(pf));
    await s2.call('POST', '/api/telegram/auto-create', { install_all: true });
    assert.equal((await s2.until((j) => j.state !== 'running')).j.state, 'needs_trust');
  } finally { s2.stop(); }
});

test('the guide pictures are served from a fixed list only; the page deep-links to the phone step and shows them', async () => {
  const f = fixture();
  const srv = await serve(f);
  try {
    for (const n of ['tg-signin', 'tg-pair']) { const r = await srv.call('GET', `/assets/guide/${n}.svg`); assert.equal(r.status, 200); assert.match(r.type, /image\/svg\+xml/); assert.match(r.text, /^<svg/); }
    assert.equal((await srv.call('GET', '/assets/guide/other.svg')).status, 404);
    assert.equal((await srv.call('GET', '/assets/guide/..%2F..%2Fserver.svg')).status, 404);
    const page = (await srv.call('GET', '/')).text;
    assert.match(page, /get\('step'\)/); assert.match(page, /installAllBlock/);
    for (const k of ['f_igRun', 'f_igLogin', 'f_igPair', 'f_igPair0', 'f_igFail', 'f_igNoBun']) assert.equal((page.match(new RegExp('\\b' + k + ':', 'g')) || []).length, 2, k + ' in English and Hebrew');
  } finally { srv.stop(); }
});

test('SHUFI_OPEN_STEP makes the server open its page on that step (and ignores anything that is not a plain word)', async () => {
  const f = fixture();
  const srv = await serve(f, { SHUFI_OPEN_STEP: 'phone' });
  try { assert.match(srv.text, /\/\?t=[0-9a-f]+&step=phone/); } finally { srv.stop(); }
  const g = fixture();
  const bad = await serve(g, { SHUFI_OPEN_STEP: 'x&y=<' });
  try { assert.doesNotMatch(bad.text, /step=/); } finally { bad.stop(); }
});
