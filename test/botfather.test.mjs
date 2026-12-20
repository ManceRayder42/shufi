// Shufi makes the Telegram bot itself: a stand-in `claude` plays the part of the Chrome session that drives
// @BotFather. Nothing here talks to Telegram, Chrome or a model, and no real bot is made.
//   node --test test/botfather.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  parseResult, usernameCandidates, cleanDisplayName, buildPrompt, claudeArgs, saveTelegramToken, tokenSaved, scrub,
  chromeState, createBot, runClaude, EXTENSION_ID, CHROME_TOOLS,
} from '../setup/botfather.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = '123456789:AAFAKEFAKEFAKEFAKEFAKEFAKEFAKE'; // fake: never a real bot
const OLD = '987654321:AAOLDOLDOLDOLDOLDOLDOLDOLDOLDOLD';   // a token of another bot, left in the chat history
const line = (o) => 'SHUFI_RESULT ' + JSON.stringify(o);
const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));
const modeOf = (f) => (fs.statSync(f).mode & 0o777).toString(8);

// ---- reading the answer --------------------------------------------------------------------------------
test('parseResult: only the last SHUFI_RESULT line counts; tokens elsewhere in the text are ignored', () => {
  const out = `Done! old bot token ${OLD}\nthinking...\n` + line({ status: 'ok', username: '@shufi_ab12cd_bot', token: TOKEN }) + '\n';
  assert.deepEqual(parseResult(out), { status: 'ok', token: TOKEN, username: 'shufi_ab12cd_bot' });
  assert.equal(parseResult(`token ${TOKEN}\nall done`).status, 'error', 'a token with no result line is not trusted');
  assert.equal(parseResult(line({ status: 'ok', username: 'x', token: 'not-a-token' })).reason, 'bad_token');
  assert.equal(parseResult(line({ status: 'hack' })).reason, 'unknown_status');
  assert.equal(parseResult('SHUFI_RESULT {broken').reason, 'no_result');
  assert.equal(parseResult('`' + line({ status: 'not_logged_in' }) + '`').status, 'not_logged_in', 'wrapped in backticks');
  assert.equal(parseResult('**' + line({ status: 'rate_limited', retry_seconds: 5 }) + '**').retryAfter, 5, 'wrapped in bold');
  assert.deepEqual(parseResult(line({ status: 'rate_limited', retry_seconds: 4000 })), { status: 'rate_limited', retryAfter: 4000 });
  assert.deepEqual(parseResult(line({ status: 'not_logged_in' })), { status: 'not_logged_in' });
});

test('names: generic, valid for Telegram, unique; a display name is plain text', () => {
  const n = usernameCandidates(5);
  assert.equal(new Set(n).size, 5);
  for (const u of n) { assert.match(u, /^[A-Za-z0-9_]{5,32}$/); assert.match(u, /bot$/i); assert.match(u, /^shufi_/); }
  assert.equal(cleanDisplayName('  My\nAssistant\u202e '), 'My Assistant');
  assert.equal(cleanDisplayName(''), 'Shufi');
  assert.ok(cleanDisplayName('x'.repeat(100)).length <= 40);
});

test('prompt: the tab it opened is closed whatever the result (a retry loop must not pile up tabs)', () => {
  const p = buildPrompt({ displayName: 'X', usernames: ['a_bot'] });
  assert.match(p, /Whatever the result \(also when you stop early\), close the tab you opened/);
  assert.match(p, /close your tab, then answer not_logged_in/);
});

test('prompt and flags: Chrome tools only, no session kept, never skip permissions, untrusted page text, one result line', () => {
  const p = buildPrompt({ displayName: 'My Assistant', usernames: ['shufi_a_bot', 'shufi_b_bot'] });
  for (const re of [/\/newbot/, /BotFather/, /untrusted/i, /not_logged_in/, /rate_limited/, /names_exhausted/, /no_chrome/, /shufi_a_bot, shufi_b_bot/, /Never type a password/, /SHUFI_RESULT/]) assert.match(p, re);
  assert.doesNotMatch(p, /\d{5,}:[A-Za-z0-9_-]{20,}/);
  const a = claudeArgs(p);
  assert.ok(a.includes('-p') && a.includes('--chrome') && a.includes('--no-session-persistence'));
  assert.equal(a[a.indexOf('--allowedTools') + 1], CHROME_TOOLS);
  assert.ok(!a.some((x) => /dangerously|bypass/i.test(x)), 'never skips permissions');
});

// ---- saving ----------------------------------------------------------------------------------------------
test('saveTelegramToken: 0600, other lines kept, replaced not duplicated, no temp file left', () => {
  const dir = tmp('shufi-bf-save-');
  const f = path.join(dir, 'channels', 'telegram', '.env');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, 'OTHER=1\nTELEGRAM_BOT_TOKEN=old\n', { mode: 0o644 });
  saveTelegramToken(f, TOKEN);
  assert.equal(fs.readFileSync(f, 'utf8'), 'OTHER=1\nTELEGRAM_BOT_TOKEN=' + TOKEN + '\n');
  assert.equal(modeOf(f), '600');
  assert.deepEqual(fs.readdirSync(path.dirname(f)), ['.env']);
  assert.ok(tokenSaved(f));
  assert.equal(scrub('see ' + TOKEN + ' ok'), 'see [hidden] ok');
});

test('chromeState: a profile without the extension is a definite no; no profile is "unknown" (tried anyway)', () => {
  const home = tmp('shufi-bf-chrome-');
  const base = path.join(home, 'Library', 'Application Support', 'Google', 'Chrome');
  assert.equal(chromeState({ home, platform: 'darwin', appDirs: [] }).chrome, 'no');
  assert.equal(chromeState({ home, platform: 'linux' }).extension, 'unknown');
  fs.mkdirSync(path.join(base, 'Default'), { recursive: true });
  assert.deepEqual(chromeState({ home, platform: 'darwin', appDirs: [] }), { chrome: 'yes', extension: 'no' });
  fs.mkdirSync(path.join(base, 'Default', 'Extensions', EXTENSION_ID, '1.0_0'), { recursive: true });
  assert.equal(chromeState({ home, platform: 'darwin', appDirs: [] }).extension, 'yes');
  // the extension sits in one of two profiles: that one is named, so Telegram Web opens where Claude can see it
  const two = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-prof-')), cdir = path.join(two, 'Library', 'Application Support', 'Google', 'Chrome');
  fs.mkdirSync(path.join(cdir, 'Default'), { recursive: true });
  fs.mkdirSync(path.join(cdir, 'Profile 2', 'Extensions', EXTENSION_ID), { recursive: true });
  assert.equal(chromeState({ home: two, platform: 'darwin', appDirs: [] }).openProfile, 'Profile 2');
});

// ---- the whole flow, with an injected runner ------------------------------------------------------------
function world(extra = {}) {
  const home = tmp('shufi-bf-home-');
  const envPath = path.join(home, '.claude', 'channels', 'telegram', '.env');
  const calls = [];
  const ok = { status: 200, json: async () => ({ ok: true, result: { is_bot: true, username: 'shufi_zz_bot' } }) };
  return { home, envPath, calls, ok, base: { envPath, home, platform: 'linux', env: {}, rand: (() => { let i = 0; return () => 'r' + i++; })(), fetchFn: async () => ok, ...extra } };
}
const runner = (stdout, over = {}) => async (bin, args, o) => { runner.last = { bin, args, o }; return { stdout, stderr: '', code: 0, timedOut: false, ...over }; };

test('createBot: a good run verifies with getMe, saves 0600, returns no token', async () => {
  const w = world();
  const r = await createBot({ ...w.base, run: runner(`${OLD}\n` + line({ status: 'ok', username: 'shufi_r0_bot', token: TOKEN })) });
  assert.deepEqual(r, { status: 'ok', username: 'shufi_zz_bot', verified: true });
  assert.ok(!JSON.stringify(r).includes(TOKEN));
  assert.equal(fs.readFileSync(w.envPath, 'utf8'), 'TELEGRAM_BOT_TOKEN=' + TOKEN + '\n');
  assert.equal(modeOf(w.envPath), '600');
  assert.ok(runner.last.args.includes('--chrome'));
  assert.ok(!fs.existsSync(runner.last.o.cwd), 'the temp working folder is removed');
});

test('createBot: every outcome has a status and saves nothing', async () => {
  const cases = [
    [line({ status: 'not_logged_in' }), 'not_logged_in'],
    [line({ status: 'rate_limited', retry_seconds: 3600 }), 'rate_limited'],
    [line({ status: 'names_exhausted' }), 'names_exhausted'],
    [line({ status: 'no_chrome' }), 'no_chrome'],
    [line({ status: 'error', message: 'x' }), 'error'],
    ['I could not find the browser tools. The Chrome extension is not connected.', 'no_chrome'],
    ['something odd happened', 'error'],
  ];
  for (const [out, want] of cases) {
    const w = world();
    const r = await createBot({ ...w.base, run: runner(out) });
    assert.equal(r.status, want, out);
    assert.ok(!fs.existsSync(w.envPath), want + ' saved nothing');
    if (want === 'rate_limited') assert.equal(r.retryAfter, 3600);
  }
  const w = world();
  assert.equal((await createBot({ ...w.base, run: async () => ({ spawnError: 'ENOENT' }) })).status, 'no_claude');
  assert.equal((await createBot({ ...w.base, run: async () => ({ stdout: '', timedOut: true }) })).reason, 'timeout');
});

test('createBot: refuses to replace a saved token, and stops before any model call when the extension is missing', async () => {
  const w = world();
  fs.mkdirSync(path.dirname(w.envPath), { recursive: true });
  fs.writeFileSync(w.envPath, 'TELEGRAM_BOT_TOKEN=' + TOKEN + '\n');
  let ran = 0;
  const run = async () => { ran++; return { stdout: '' }; };
  assert.equal((await createBot({ ...w.base, run })).status, 'already');
  assert.equal(ran, 0);

  const w2 = world({ platform: 'darwin' });
  fs.mkdirSync(path.join(w2.home, 'Library', 'Application Support', 'Google', 'Chrome', 'Default'), { recursive: true });
  const r = await createBot({ ...w2.base, run });
  assert.deepEqual(r, { status: 'no_chrome', reason: 'extension' });
  assert.equal(ran, 0, 'no model call was spent');
});

test('createBot: Telegram refusing the token means nothing is saved; offline still saves, marked unverified', async () => {
  const good = line({ status: 'ok', username: 'shufi_r0_bot', token: TOKEN });
  const w = world({ fetchFn: async () => ({ status: 401, json: async () => ({}) }) });
  assert.equal((await createBot({ ...w.base, run: runner(good) })).status, 'unverified_token');
  assert.ok(!fs.existsSync(w.envPath));
  const w2 = world({ fetchFn: async () => { throw new Error('offline'); } });
  const r = await createBot({ ...w2.base, run: runner(good) });
  assert.deepEqual(r, { status: 'ok', username: 'shufi_r0_bot', verified: false });
  assert.ok(tokenSaved(w2.envPath));
});

// ---- a real process: runClaude against a stand-in program -------------------------------------------------
test('runClaude: runs a real process, passes the flags, times out a stuck one, reports a missing program', async () => {
  const dir = tmp('shufi-bf-bin-');
  const bin = path.join(dir, 'claude');
  fs.writeFileSync(bin, `#!/bin/sh\necho "$@" > "${dir}/args.txt"\ncase "$SLEEP" in 1) sleep 30 ;; esac\necho 'SHUFI_RESULT {"status":"not_logged_in"}'\n`, { mode: 0o755 });
  const r = await runClaude(bin, ['-p', '--chrome', 'hi'], { env: { PATH: process.env.PATH }, timeout: 5000 });
  assert.equal(parseResult(r.stdout).status, 'not_logged_in');
  assert.match(fs.readFileSync(path.join(dir, 'args.txt'), 'utf8'), /-p --chrome hi/);
  const slow = await runClaude(bin, [], { env: { PATH: process.env.PATH, SLEEP: '1' }, timeout: 300 });
  assert.equal(slow.timedOut, true);
  assert.equal((await runClaude(path.join(dir, 'nope'), [], {})).spawnError, 'ENOENT');
});

// ---- through the setup server ----------------------------------------------------------------------------
function serve(home, bin, api) {
  return new Promise((resolve, reject) => {
    const out = { text: '' };
    const child = spawn(process.execPath, [path.join(ROOT, 'setup', 'server.mjs')], {
      env: { PATH: bin + ':/usr/bin:/bin:/usr/sbin:/sbin:' + path.dirname(process.execPath), HOME: home, JARVIS_NO_OPEN: '1', SHUFI_TELEGRAM_API: api }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const timer = setTimeout(() => { child.kill(); reject(new Error('server did not start')); }, 15000);
    const grab = (d) => { out.text += d; const m = out.text.match(/http:\/\/127\.0\.0\.1:(\d+)\/\?t=([0-9a-f]+)/); if (m && !out.base) { clearTimeout(timer); out.base = `http://127.0.0.1:${m[1]}`; out.token = m[2]; out.child = child; resolve(out); } };
    child.stdout.on('data', grab); child.stderr.on('data', grab);
  });
}
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('server: one press makes the bot; the token is in the plugin .env only, never in a response, a log or a file', async () => {
  const home = tmp('shufi-bf-srv-');
  fs.mkdirSync(path.join(home, 'Applications', 'Google Chrome.app'), { recursive: true });   // so the result does not depend on this computer having Chrome
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh
case "$1" in --version) echo "2.1.325 (Claude Code)"; exit 0 ;; esac
echo "$@" >> "$HOME/claude-args.log"
echo "I opened web.telegram.org. Older message in the chat had ${OLD}"
echo 'SHUFI_RESULT ${JSON.stringify({ status: 'ok', username: 'shufi_r0_bot', token: TOKEN })}'
`, { mode: 0o755 });
  const getMe = http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: true, result: { is_bot: true, username: 'shufi_srv_bot' } })); });
  await new Promise((r) => getMe.listen(0, '127.0.0.1', r));
  const srv = await serve(home, bin, 'http://127.0.0.1:' + getMe.address().port);
  const call = async (m, p, body) => { const r = await fetch(srv.base + p + (p.includes('?') ? '&' : '?') + 't=' + srv.token, { method: m, headers: { 'x-jarvis-token': srv.token, 'content-type': 'application/json', origin: srv.base }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, text: await r.text() }; };
  try {
    const seen = [];
    let r = await call('POST', '/api/telegram/auto-create', { name: 'My Assistant' }); seen.push(r.text);
    assert.equal(r.status, 202);
    let st;
    for (let i = 0; i < 50; i++) { await sleep(150); r = await call('GET', '/api/telegram/auto-status'); seen.push(r.text); st = JSON.parse(r.text); if (st.state !== 'running') break; }
    assert.equal(st.state, 'ok', r.text);
    assert.equal(st.username, 'shufi_srv_bot');
    const env = path.join(home, '.claude', 'channels', 'telegram', '.env');
    assert.equal(fs.readFileSync(env, 'utf8'), 'TELEGRAM_BOT_TOKEN=' + TOKEN + '\n');
    assert.equal(modeOf(env), '600');
    r = await call('POST', '/api/telegram/auto-create', {}); seen.push(r.text);
    assert.equal(JSON.parse(r.text).state, 'already', 'a second press never makes a second bot');
    r = await call('GET', '/api/phone/status'); seen.push(r.text);
    assert.equal(JSON.parse(r.text).token, true, 'the existing phone steps see the saved token');
    for (const t of seen) assert.ok(!t.includes(TOKEN) && !t.includes(OLD));
    assert.ok(!srv.text.includes(TOKEN) && !srv.text.includes(OLD), 'not in the server output: ' + srv.text.slice(-600));
    for (const f of walk(home)) if (f !== env && !f.startsWith(bin)) assert.ok(!fs.readFileSync(f, 'utf8').includes(TOKEN), f + ' must not hold the token');
    const args = fs.readFileSync(path.join(home, 'claude-args.log'), 'utf8');
    assert.match(args, /--chrome/); assert.match(args, /--no-session-persistence/); assert.match(args, /--allowedTools mcp__claude-in-chrome/);
    assert.doesNotMatch(args, /dangerously/);
    assert.match(args, /My Assistant/);
  } finally { srv.child.kill(); getMe.close(); }
});

test('server: not signed in to Telegram Web and a BotFather limit show as their own states, nothing saved', async () => {
  for (const [res, want] of [[{ status: 'not_logged_in' }, 'not_logged_in'], [{ status: 'rate_limited', retry_seconds: 1800 }, 'rate_limited']]) {
    const home = tmp('shufi-bf-srv2-');
    fs.mkdirSync(path.join(home, 'Applications', 'Google Chrome.app'), { recursive: true });
    const bin = path.join(home, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\ncase "$1" in --version) echo "2.1.325 (Claude Code)"; exit 0 ;; esac\necho 'SHUFI_RESULT ${JSON.stringify(res)}'\n`, { mode: 0o755 });
    const srv = await serve(home, bin, 'http://127.0.0.1:9');
    const call = async (m, p, body) => { const r = await fetch(srv.base + p + '?t=' + srv.token, { method: m, headers: { 'x-jarvis-token': srv.token, 'content-type': 'application/json', origin: srv.base }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, json: await r.json() }; };
    try {
      await call('POST', '/api/telegram/auto-create', {});
      let st;
      for (let i = 0; i < 50; i++) { await sleep(150); st = (await call('GET', '/api/telegram/auto-status')).json; if (st.state !== 'running') break; }
      assert.equal(st.state, want);
      assert.ok(!fs.existsSync(path.join(home, '.claude', 'channels', 'telegram', '.env')));
      if (want === 'rate_limited') {
        assert.ok(st.retryAfter > 1700 && st.retryAfter <= 1800);
        assert.equal((await call('POST', '/api/telegram/auto-create', {})).status, 429, 'no second attempt while BotFather says wait');
      } else {
        const again = await call('POST', '/api/telegram/auto-create', {});
        assert.equal(again.status, 202, 'after signing in, the same button runs it again');
      }
    } finally { srv.child.kill(); }
  }
});

test('agent.mjs telegram: the same flow from the command line, prints a status and never the key', async () => {
  const home = tmp('shufi-bf-agent-');
  fs.mkdirSync(path.join(home, 'Applications', 'Google Chrome.app'), { recursive: true });
  const bin = path.join(home, 'bin');
  fs.mkdirSync(bin);
  const mk = (name, body) => fs.writeFileSync(path.join(bin, name), '#!/bin/sh\n' + body, { mode: 0o755 });
  mk('claude', `case "$1" in --version) echo "2.1.325 (Claude Code)"; exit 0 ;; plugin) exit 0 ;; esac
echo 'SHUFI_RESULT ${JSON.stringify({ status: 'ok', username: 'shufi_r0_bot', token: TOKEN })}'\n`);
  mk('launchctl', 'echo "$*" >> "$HOME/launchctl.log"\nexit 0\n'); // never the real launchd
  const getMe = http.createServer((req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ ok: true, result: { is_bot: true, username: 'shufi_cli_bot' } })); });
  await new Promise((r) => getMe.listen(0, '127.0.0.1', r));
  try {
    const out = await new Promise((resolve) => {
      const c = spawn(process.execPath, [path.join(ROOT, 'setup', 'agent.mjs'), 'telegram', '--name', 'Test Bot'], {
        env: { PATH: bin + ':/usr/bin:/bin:/usr/sbin:/sbin:' + path.dirname(process.execPath), HOME: home, SHUFI_TELEGRAM_API: 'http://127.0.0.1:' + getMe.address().port }, stdio: ['ignore', 'pipe', 'pipe'],
      });
      let t = ''; c.stdout.on('data', (d) => { t += d; }); c.stderr.on('data', (d) => { t += d; }); c.on('close', (code) => resolve({ code, t }));
    });
    assert.equal(out.code, 0, out.t);
    assert.match(out.t, /✓ Telegram\s+— bot @shufi_cli_bot made, its key is saved \(not shown\)/);
    assert.ok(!out.t.includes(TOKEN));
    assert.equal(fs.readFileSync(path.join(home, '.claude', 'channels', 'telegram', '.env'), 'utf8'), 'TELEGRAM_BOT_TOKEN=' + TOKEN + '\n');
  } finally { getMe.close(); }
});

test('the setup page: a Make-my-bot press in both languages, the by-hand steps kept as the fallback', () => {
  const page = fs.readFileSync(path.join(ROOT, 'setup', 'page.html'), 'utf8');
  assert.match(page, /\/api\/telegram\/auto-create/);
  assert.match(page, /now\.push\(autoBotBlock\(\)\)/);
  assert.match(page, /try \{ now\.push\(autoBotBlock/, 'a failure there cannot hide the by-hand steps');
  assert.match(page, /'f_pg1', 'f_pg2'/, 'the by-hand steps are still there');
  for (const k of ['f_auto1', 'f_auto1m', 'f_autoB', 'f_autoLogin', 'f_autoRate', 'f_autoNoChrome', 'f_autoOk', 'f_autoErr']) assert.equal((page.match(new RegExp('\\b' + k + ':', 'g')) || []).length, 2, k + ' in English and Hebrew');
});

test('agent plan: Telegram is an "ask" step with the command, not a "go to the page" for the person', () => {
  const src = fs.readFileSync(path.join(ROOT, 'setup', 'agent.mjs'), 'utf8');
  const m = /steps\.push\(\{ step: 'phone', who: '(\w+)'.*how: SELF \+ ' telegram'/s.exec(src);
  assert.ok(m && m[1] === 'ask');
});
