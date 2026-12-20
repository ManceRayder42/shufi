// Phone link (Telegram) that stays on with no Terminal open.
// Real: the background script (with a stand-in `claude`, real `script`, real process tree), the server's
// endpoints and the pairing file changes. Stubbed: `launchctl` and `claude plugin ...` (no network, no bot).
//   node --test test/phone.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mac = process.platform === 'darwin';
const TOKEN = '123456789:AAFAKEFAKEFAKEFAKEFAKEFAKEFAKE';

function fixture() {
  const mark = String(500000 + Math.floor(Math.random() * 400000)); // a unique sleep length: how this test tells its own process from any other
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-phone-'));
  const bin = path.join(home, '.local', 'bin'); // where the real claude lives; the script puts this folder on its PATH
  fs.mkdirSync(bin, { recursive: true });
  fs.mkdirSync(path.join(home, 'Jarvis'));
  fs.mkdirSync(path.join(home, '.shufi', 'bun', 'bin'), { recursive: true }); fs.writeFileSync(path.join(home, '.shufi', 'bun', 'bin', 'bun'), '#!/bin/sh\necho 1.4.5\n', { mode: 0o755 });
  fs.writeFileSync(path.join(home, '.jarvis-hub-path'), path.join(home, 'Jarvis') + '\n');
  // stand-in claude: plugin commands succeed; anything else is the "session" and just stays alive
  fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh
echo "$*" >> "$HOME/claude-calls.log"
case "$1" in plugin) exit 0 ;; --version) echo "2.1.325 (Claude Code)"; exit 0 ;; esac
echo "$* | cwd=$(pwd) | tty=$(test -t 0 && echo yes || echo no)" > "$HOME/session.txt"
exec sleep ${mark}
`, { mode: 0o755 });
  // stand-in launchctl: remembers what was loaded
  fs.writeFileSync(path.join(bin, 'launchctl'), `#!/bin/sh
echo "$*" >> "$HOME/launchctl.log"
case "$1" in
  bootstrap) touch "$HOME/.loaded" ;;
  bootout) rm -f "$HOME/.loaded" ;;
  print) [ -f "$HOME/.loaded" ] && { echo "state = running"; exit 0; } || exit 113 ;;
esac
exit 0
`, { mode: 0o755 });
  return { home, bin, mark, hub: path.join(home, 'Jarvis') };
}
const saveToken = (f) => {
  fs.mkdirSync(path.join(f.home, '.claude', 'channels', 'telegram'), { recursive: true });
  fs.writeFileSync(path.join(f.home, '.claude', 'channels', 'telegram', '.env'), 'TELEGRAM_BOT_TOKEN=' + TOKEN + '\n', { mode: 0o600 });
};
const alive = (re) => spawnSync('sh', ['-c', `ps -Ao pid=,command= | grep -E '${re}' | grep -v grep | wc -l`], { encoding: 'utf8' }).stdout.trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function serve(f) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'setup', 'server.mjs')], {
      env: { PATH: f.bin + ':/usr/bin:/bin:/usr/sbin:/sbin:' + path.dirname(process.execPath), HOME: f.home, JARVIS_NO_OPEN: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let buf = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('server did not start')); }, 15000);
    child.stdout.on('data', (d) => { buf += d; const m = buf.match(/http:\/\/127\.0\.0\.1:(\d+)\/\?t=([0-9a-f]+)/); if (m) { clearTimeout(timer); resolve({ child, base: `http://127.0.0.1:${m[1]}`, token: m[2] }); } });
  });
}
const call = (s, method, p, body) => fetch(s.base + p, { method, headers: { 'x-jarvis-token': s.token, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, ...(await r.json()) }));

test('phone script: runs claude with the Telegram channel in the memory folder, with a terminal, and a stop ends the whole tree', { skip: !mac }, async () => {
  const f = fixture(); saveToken(f);
  const env = { PATH: f.bin + ':/usr/bin:/bin:/usr/sbin:/sbin', HOME: f.home };
  const p = spawn('sh', [path.join(ROOT, 'bridge', 'shufi-phone.sh')], { env, stdio: 'ignore' });
  try {
    await sleep(3000);
    const s = fs.readFileSync(path.join(f.home, 'session.txt'), 'utf8');
    assert.match(s, /--channels plugin:telegram@claude-plugins-official/);
    assert.match(s, /--settings \{"enabledPlugins":\{"telegram@claude-plugins-official":true\}\}/);
    assert.ok(s.includes('cwd=' + f.hub) || s.includes('cwd=' + fs.realpathSync(f.hub)), s);
    assert.match(s, /tty=yes/, 'claude gets a terminal even though no window is open');
    assert.equal(alive('sleep ' + f.mark), '1');
  } catch (e) { p.kill('SIGTERM'); await sleep(1500); throw e; }
  p.kill('SIGTERM');
  await sleep(2000);
  assert.equal(alive('sleep ' + f.mark), '0', 'stop leaves nothing running');
  assert.match(fs.readFileSync(path.join(f.home, '.shufi', 'phone', 'phone.log'), 'utf8'), /stopped/);
});

test('phone script: no token, or the pause file, means it starts nothing and exits cleanly (launchd leaves it stopped)', { skip: !mac }, () => {
  const f = fixture();
  const env = { PATH: f.bin + ':/usr/bin:/bin:/usr/sbin:/sbin', HOME: f.home };
  const r = spawnSync('sh', [path.join(ROOT, 'bridge', 'shufi-phone.sh')], { env, encoding: 'utf8', timeout: 10000 });
  assert.equal(r.status, 0);
  assert.ok(!fs.existsSync(path.join(f.home, 'session.txt')));
  saveToken(f); fs.writeFileSync(path.join(f.hub, '.phone-off'), '');
  assert.equal(spawnSync('sh', [path.join(ROOT, 'bridge', 'shufi-phone.sh')], { env, timeout: 10000 }).status, 0);
  assert.ok(!fs.existsSync(path.join(f.home, 'session.txt')), 'paused: nothing started');
});

test('phone endpoints: start installs the connector and the LaunchAgent; pairing is one press; stop removes it', { skip: !mac }, async () => {
  const f = fixture();
  const s = await serve(f);
  try {
    const noTok = await call(s, 'POST', '/api/phone/start');
    assert.equal(noTok.status, 400, 'refuses until a token is saved');
    saveToken(f);
    const st0 = await call(s, 'GET', '/api/phone/status');
    assert.equal(st0.token, true); assert.equal(st0.launch.loaded, false);

    // a folder Claude Code does not trust would leave the hidden session stuck on "Trust this folder?": ask on the page first
    assert.equal(st0.trusted, false); assert.equal(st0.listening, false);
    const stuck = await call(s, 'POST', '/api/phone/start');
    assert.equal(stuck.status, 409); assert.equal(stuck.needsTrust, true);
    assert.ok(!fs.existsSync(path.join(f.home, 'Library', 'LaunchAgents', 'ai.shufi.phone.plist')), 'nothing started before the answer');
    const stateFile = path.join(f.home, '.claude.json');
    fs.writeFileSync(stateFile, '{broken');
    assert.equal((await call(s, 'POST', '/api/phone/trust', {})).status, 500);
    assert.equal(fs.readFileSync(stateFile, 'utf8'), '{broken', 'an unreadable file is never overwritten');
    fs.writeFileSync(stateFile, JSON.stringify({ theme: 'light', mcpServers: { a: 1 }, projects: { '/other': { x: 1 } } }));
    assert.equal((await call(s, 'POST', '/api/phone/trust', {})).ok, true);
    const cs = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.deepEqual([cs.theme, cs.mcpServers, cs.projects['/other'], cs.hasCompletedOnboarding], ['light', { a: 1 }, { x: 1 }, true], 'the rest of the file stays');
    const trusted = Object.keys(cs.projects).filter((k) => cs.projects[k].hasTrustDialogAccepted);
    const hubNow = (await call(s, 'GET', '/api/phone/status')).hub;
    assert.ok(trusted.length && trusted.every((k) => fs.realpathSync(k) === fs.realpathSync(hubNow)), 'only the memory folder');

    const r = await call(s, 'POST', '/api/phone/start');
    assert.equal(r.ok, true, JSON.stringify(r));
    const plistPath = path.join(f.home, 'Library', 'LaunchAgents', 'ai.shufi.phone.plist');
    const plist = fs.readFileSync(plistPath, 'utf8');
    assert.match(plist, /<key>RunAtLoad<\/key><true\/>/);
    assert.match(plist, /<key>KeepAlive<\/key><dict><key>SuccessfulExit<\/key><false\/><\/dict>/);
    assert.ok(plist.includes(path.join(f.home, '.shufi', 'phone', 'shufi-phone.sh')), 'points at a stable copy, not at a versioned plugin folder');
    assert.ok(fs.existsSync(path.join(f.home, '.shufi', 'phone', 'shufi-phone.sh')));
    assert.equal(spawnSync('plutil', ['-lint', plistPath], { encoding: 'utf8' }).status, 0, 'macOS accepts the plist');
    const calls = fs.readFileSync(path.join(f.home, 'claude-calls.log'), 'utf8');
    assert.match(calls, /plugin install telegram@claude-plugins-official/);
    assert.match(fs.readFileSync(path.join(f.home, 'launchctl.log'), 'utf8'), /bootstrap gui\/\d+ .*ai\.shufi\.phone\.plist/);
    assert.equal((await call(s, 'GET', '/api/phone/status')).launch.running, true);
    const again = await call(s, 'POST', '/api/phone/start');
    assert.equal(again.ok, true, 'pressing twice is fine');

    // nobody has written to the bot yet
    assert.equal((await call(s, 'POST', '/api/phone/approve', { code: 'abc123' })).status, 404);
    // the plugin's own state file after someone sends /start
    const dir = path.join(f.home, '.claude', 'channels', 'telegram');
    fs.writeFileSync(path.join(dir, 'access.json'), JSON.stringify({ dmPolicy: 'pairing', allowFrom: ['111'], groups: {}, pending: {
      abc123: { senderId: '555', chatId: '555', createdAt: Date.now(), expiresAt: Date.now() + 60000, replies: 1 },
      old999: { senderId: '777', chatId: '777', createdAt: 1, expiresAt: 2, replies: 1 },
    } }));
    const st = await call(s, 'GET', '/api/phone/status');
    assert.deepEqual(st.pending, [{ code: 'abc123', sender_id: '555' }], 'expired codes are not offered');
    assert.equal((await call(s, 'POST', '/api/phone/approve', { code: 'old999' })).status, 404, 'an expired code cannot be approved');
    assert.equal((await call(s, 'POST', '/api/phone/approve', { code: 'zzzzzz' })).status, 404, 'an unknown code cannot be approved');
    const ok = await call(s, 'POST', '/api/phone/approve', { code: 'abc123' });
    assert.equal(ok.ok, true);
    const a = JSON.parse(fs.readFileSync(path.join(dir, 'access.json'), 'utf8'));
    assert.deepEqual(a.allowFrom, ['111', '555']);
    assert.equal(a.pending.abc123, undefined);
    assert.equal(fs.readFileSync(path.join(dir, 'approved', '555'), 'utf8'), '555', 'the file the plugin watches to send "you are in"');
    assert.equal(a.dmPolicy, 'pairing', 'the policy is left as it was');

    const stop = await call(s, 'POST', '/api/phone/stop');
    assert.equal(stop.ok, true);
    assert.ok(!fs.existsSync(plistPath));
    assert.equal((await call(s, 'GET', '/api/phone/status')).launch.loaded, false);
  } finally { s.child.kill(); }
});

test('phone: the page never approves anything by itself, and no chat message can (the approve call needs the page token)', { skip: !mac }, async () => {
  const f = fixture(); const s = await serve(f);
  try {
    const r = await fetch(s.base + '/api/phone/approve', { method: 'POST', body: JSON.stringify({ code: 'abc123' }) });
    assert.ok(r.status === 401 || r.status === 403, 'status ' + r.status);
  } finally { s.child.kill(); }
  const page = fs.readFileSync(path.join(ROOT, 'setup', 'page.html'), 'utf8');
  const polled = page.slice(page.indexOf('const poll = async'), page.indexOf('look.addEventListener'));
  assert.ok(!/phone\/approve/.test(polled), 'polling only looks; approval is the button press');
});

test('phone script: when the session ends by itself it exits 1 (so launchd starts it again) instead of hanging', { skip: !mac }, () => {
  const f = fixture(); saveToken(f);
  fs.writeFileSync(path.join(f.bin, 'claude'), '#!/bin/sh\nsleep 1\nexit 3\n', { mode: 0o755 });
  const r = spawnSync('sh', [path.join(ROOT, 'bridge', 'shufi-phone.sh')], { env: { PATH: f.bin + ':/usr/bin:/bin:/usr/sbin:/sbin', HOME: f.home }, encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 1, 'exit 1 = launchd restarts it (KeepAlive SuccessfulExit false)');
  assert.match(fs.readFileSync(path.join(f.home, '.shufi', 'phone', 'phone.log'), 'utf8'), /session ended \(code 3\)/);
  assert.equal(alive('tail -f /dev/null.*' + f.home.slice(-6)), '0');
});
