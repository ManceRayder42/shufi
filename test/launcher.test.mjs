// The launcher (bin/shufi), the Node.js resolver shim (bin/shufi-node) and install.sh.
//
//   node --test test/
//
// Everything here is offline: the "Node.js download" is a tiny fake tarball served from a
// file:// mirror, and every command runs with a PATH that has no node (and no git) on it, so
// the tests exercise exactly the situation of a computer that has never had Node.js.
// The real download from nodejs.org is exercised by test/start-e2e.sh (manual, needs network).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHUFI = path.join(ROOT, 'bin', 'shufi');
const SHIM = path.join(ROOT, 'bin', 'shufi-node');
const INSTALL = path.join(ROOT, 'install.sh');
const COMMAND = path.join(ROOT, 'Install Shufi.command');

const OS = process.platform === 'darwin' ? 'darwin' : 'linux';
const ARCH = process.arch === 'arm64' ? 'arm64' : 'x64';
const PINNED = 'v26.13.1'; // keep in step with PINNED_NODE_VERSION in bin/shufi

function tmp(label = 'shufi-l') { return fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), label + '-')); }
function write(file, text, mode) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text, mode ? { mode } : undefined); }

// A PATH of symlinks to the system tools the scripts need, and deliberately not node, git or claude.
const TOOLS = ['sh', 'bash', 'env', 'uname', 'curl', 'wget', 'tar', 'gzip', 'mkdir', 'mv', 'rm', 'cat', 'grep', 'sed', 'awk', 'find',
  'date', 'ln', 'chmod', 'dirname', 'basename', 'mktemp', 'tr', 'cut', 'head', 'tail', 'sort', 'touch', 'ls', 'cp', 'id', 'wc',
  'readlink', 'shasum', 'sha256sum', 'openssl', 'sysctl', 'ldd', 'sleep', 'kill', 'nohup', 'printf', 'test', 'perl', 'unzip'];
function farm(extra = {}) {
  const dir = tmp('farm');
  for (const t of TOOLS) {
    for (const d of ['/usr/bin', '/bin', '/usr/sbin', '/sbin']) {
      if (fs.existsSync(path.join(d, t))) { fs.symlinkSync(path.join(d, t), path.join(dir, t)); break; }
    }
  }
  for (const [name, body] of Object.entries(extra)) write(path.join(dir, name), body, 0o755);
  return dir;
}
const fakeNode = (version) => `#!/bin/sh\ncase "$1" in -v|--version) echo ${version};; *) echo "fake-node ${version} $*"; cat;; esac\n`;

function run(cmd, args, { env = {}, input, cwd } = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', env, input, cwd, timeout: 60000 });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}

// A file:// stand-in for nodejs.org/dist: <dist>/<version>/node-<version>-<os>-<arch>.tar.gz + SHASUMS256.txt
function mirror(version, { tamper = false, omitShasum = false } = {}) {
  const dist = tmp('dist');
  const base = `node-${version}-${OS}-${ARCH}`;
  const stage = tmp('stage');
  write(path.join(stage, base, 'bin', 'node'), fakeNode(version), 0o755);
  const vdir = path.join(dist, version);
  fs.mkdirSync(vdir, { recursive: true });
  const tgz = path.join(vdir, base + '.tar.gz');
  const r = spawnSync('tar', ['-czf', tgz, '-C', stage, base]);
  assert.equal(r.status, 0, 'tar built the fake release');
  const hash = crypto.createHash('sha256').update(fs.readFileSync(tgz)).digest('hex');
  if (!omitShasum) write(path.join(vdir, 'SHASUMS256.txt'), `${hash}  ${base}.tar.gz\n`);
  else write(path.join(vdir, 'SHASUMS256.txt'), `${'0'.repeat(64)}  some-other-file.tar.gz\n`);
  if (tamper) fs.appendFileSync(tgz, 'tampered after the checksum was published');
  return { url: 'file://' + dist, hash, tgz };
}

// SHUFI_TTY=none: nobody to ask. Without it a test run from a real Terminal would find /dev/tty and prompt.
// SHUFI_LANG=en: explicit English (the default anyway; the OS locale is never read).
// A key set to undefined is dropped, so a test can leave it unset.
function launcherEnv(home, pathDir, extra = {}) {
  const env = { PATH: pathDir, HOME: home, SHELL: '/bin/zsh', SHUFI_TTY: 'none', SHUFI_LANG: 'en', ...extra };
  for (const k of Object.keys(env)) if (env[k] === undefined) delete env[k];
  return env;
}
// Replace a tool in a farm (the farm's entries are symlinks into /usr/bin: writing through one would overwrite the real tool).
function stubTool(dir, name, body) {
  fs.rmSync(path.join(dir, name), { force: true });
  write(path.join(dir, name), body, 0o755);
}
const runtimeDirs = (home) => { try { return fs.readdirSync(path.join(home, '.shufi', 'runtime')); } catch { return []; } };

// ---------------------------------------------------------------- syntax

test('scripts: bin/shufi, bin/shufi-node, install.sh and the double-click installer parse under sh (and dash when present)', () => {
  for (const f of [SHUFI, SHIM, INSTALL, COMMAND]) {
    assert.equal(run('sh', ['-n', f]).status, 0, f);
    if (fs.existsSync('/bin/dash')) assert.equal(run('/bin/dash', ['-n', f]).status, 0, 'dash ' + f);
    assert.ok(fs.statSync(f).mode & 0o111, f + ' is executable');
  }
});

test('plugin: every hook and every command that runs a script goes through the shim, none through a bare node', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, '.claude-plugin', 'plugin.json'), 'utf8'));
  const cmds = [];
  for (const groups of Object.values(manifest.hooks)) for (const g of groups) for (const h of g.hooks) cmds.push(h.command);
  assert.equal(cmds.length, 6);
  for (const c of cmds) assert.match(c, /^sh "\$\{CLAUDE_PLUGIN_ROOT\}\/bin\/shufi-node" --hook "\$\{CLAUDE_PLUGIN_ROOT\}\/hooks\/[a-z-]+\.mjs"$/, c);

  const docs = [path.join(ROOT, 'commands', 'shufi-setup.md')];
  for (const d of ['skills', 'optional-skills']) for (const s of fs.readdirSync(path.join(ROOT, d))) {
    const f = path.join(ROOT, d, s, 'SKILL.md');
    if (fs.existsSync(f)) docs.push(f);
  }
  for (const f of docs) {
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      assert.doesNotMatch(line, /(^|[`\s!])node "/, `${path.relative(ROOT, f)} runs a bare node: ${line.trim()}`);
    }
  }
  assert.match(fs.readFileSync(path.join(ROOT, 'commands', 'shufi-setup.md'), 'utf8'), /allowed-tools:\n {2}- Bash\(sh:\*\)/);
});

// ---------------------------------------------------------------- the shim

test('shim: uses node from PATH when it is 18 or newer, and passes arguments and stdin through', () => {
  const bin = farm({ node: fakeNode('v20.1.0') });
  const r = run('sh', [SHIM, 'a.mjs', 'two words'], { env: { PATH: bin, HOME: tmp() }, input: 'from-stdin' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /fake-node v20\.1\.0 a\.mjs two words/);
  assert.match(r.stdout, /from-stdin/);
});

test('shim: skips a PATH node older than 18 and uses the private runtime copy', () => {
  const home = tmp();
  write(path.join(home, '.shufi', 'runtime', 'node-v99.0.0', 'bin', 'node'), fakeNode('v99.0.0'), 0o755);
  const bin = farm({ node: fakeNode('v16.20.0') });
  const r = run('sh', [SHIM, 'x.mjs'], { env: { PATH: bin, HOME: home } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /fake-node v99\.0\.0 x\.mjs/);
});

test('shim: PATH node wins over the runtime copy when both are good', () => {
  const home = tmp();
  write(path.join(home, '.shufi', 'runtime', 'node-v99.0.0', 'bin', 'node'), fakeNode('v99.0.0'), 0o755);
  const bin = farm({ node: fakeNode('v22.0.0') });
  assert.match(run('sh', [SHIM, 'x.mjs'], { env: { PATH: bin, HOME: home } }).stdout, /fake-node v22\.0\.0/);
});

test('shim: no node anywhere. A hook exits 0 and says "shufi start" (stdout only once a day); a command exits 1', () => {
  const home = tmp();
  const bin = farm();
  const env = { PATH: bin, HOME: home };
  assert.equal(run('sh', ['-c', 'command -v node'], { env }).status, 1, 'precondition: there really is no node on this PATH');
  const first = run('sh', [SHIM, '--hook', 'x.mjs'], { env });
  assert.equal(first.status, 0);
  assert.match(first.stderr, /Run: ~\/\.local\/bin\/shufi start/);
  assert.match(first.stdout, /Run: ~\/\.local\/bin\/shufi start/);
  const second = run('sh', [SHIM, '--hook', 'x.mjs'], { env });
  assert.equal(second.status, 0);
  assert.match(second.stderr, /Run: ~\/\.local\/bin\/shufi start/);
  assert.equal(second.stdout, '', 'the context-injecting stdout nudge is rate limited');
  const cmd = run('sh', [SHIM, 'x.mjs'], { env });
  assert.equal(cmd.status, 1);
  assert.match(cmd.stderr, /Run: ~\/\.local\/bin\/shufi start/);
  assert.equal(cmd.stdout, '');
});

test('shim: a real hook runs through it on a PATH with no node, using only the private runtime', () => {
  const home = tmp();
  const rt = path.join(home, '.shufi', 'runtime', 'node-v99.0.0', 'bin');
  fs.mkdirSync(rt, { recursive: true });
  fs.symlinkSync(process.execPath, path.join(rt, 'node'));
  const bin = farm();
  const env = { PATH: bin, HOME: home };
  assert.equal(run('sh', ['-c', 'command -v node'], { env }).status, 1);
  const t0 = performance.now();
  const r = run('sh', [SHIM, '--hook', path.join(ROOT, 'hooks', 'session-start.mjs')], { env, input: '{}' });
  const ms = performance.now() - t0;
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\[shufi\] Not set up yet/);
  assert.ok(ms < 3000, `hook through the shim finished in ${ms.toFixed(0)}ms (hook timeout is 3 to 5 s)`);
});

// ---------------------------------------------------------------- the launcher: Node.js runtime

test('launcher: `shufi node` downloads the runtime, verifies the checksum, installs it, and does not download twice', () => {
  const home = tmp();
  const bin = farm();
  const m = mirror('v99.0.0');
  const env = launcherEnv(home, bin, { SHUFI_NODE_VERSION: 'v99.0.0', SHUFI_NODE_DIST_URL: m.url });
  const a = run('sh', [SHUFI, 'node'], { env });
  assert.equal(a.status, 0, a.stderr);
  assert.match(a.stderr, /Download checked/);
  assert.match(a.stderr, /about 60 MB, roughly 1 to 3 minutes/);
  assert.doesNotMatch(a.stderr.split('\n').filter((l) => /Downloading/.test(l)).join('\n'), /runtime|SHA-256/i, 'the main download line has no jargon');
  assert.ok(a.stderr.includes(m.hash), 'prints the sha256 it verified');
  assert.equal(a.stdout.trim(), path.join(home, '.shufi', 'runtime', 'node-v99.0.0', 'bin', 'node'));
  assert.deepEqual(runtimeDirs(home), ['node-v99.0.0']);
  assert.deepEqual(fs.readdirSync(path.join(home, '.shufi')).filter((n) => n.startsWith('tmp.')), [], 'no scratch left behind');
  // second run: the mirror is gone, nothing is fetched
  const b = run('sh', [SHUFI, 'node'], { env: { ...env, SHUFI_NODE_DIST_URL: 'file:///nonexistent' } });
  assert.equal(b.status, 0, b.stderr);
  assert.equal(b.stdout.trim(), a.stdout.trim());
  assert.doesNotMatch(b.stderr, /Downloading/);
});

test('launcher: a tampered tarball fails closed (exit 4, nothing installed, no scratch left)', () => {
  const home = tmp();
  const m = mirror('v99.0.0', { tamper: true });
  const r = run('sh', [SHUFI, 'node'], { env: launcherEnv(home, farm(), { SHUFI_NODE_VERSION: 'v99.0.0', SHUFI_NODE_DIST_URL: m.url }) });
  assert.equal(r.status, 4);
  assert.match(r.stderr, /CHECKSUM MISMATCH/);
  assert.deepEqual(runtimeDirs(home), []);
  assert.deepEqual(fs.readdirSync(path.join(home, '.shufi')).filter((n) => n.startsWith('tmp.')), []);
});

test('launcher: the pinned hash is enforced even when the mirror\'s SHASUMS256.txt agrees with a swapped tarball', () => {
  const home = tmp();
  const m = mirror(PINNED); // a self-consistent fake of the pinned release: SHASUMS matches the tarball, the pin does not
  const r = run('sh', [SHUFI, 'node'], { env: launcherEnv(home, farm(), { SHUFI_NODE_DIST_URL: m.url }) });
  assert.equal(r.status, 4);
  assert.match(r.stderr, /pinned in this launcher/);
  assert.deepEqual(runtimeDirs(home), []);
});

test('launcher: a release whose SHASUMS256.txt has no entry for the tarball is refused', () => {
  const home = tmp();
  const m = mirror('v99.0.0', { omitShasum: true });
  const r = run('sh', [SHUFI, 'node'], { env: launcherEnv(home, farm(), { SHUFI_NODE_VERSION: 'v99.0.0', SHUFI_NODE_DIST_URL: m.url }) });
  assert.equal(r.status, 4);
  assert.match(r.stderr, /no entry/);
  assert.deepEqual(runtimeDirs(home), []);
});

test('launcher: a download that fails exits 4 and installs nothing', () => {
  const home = tmp();
  const r = run('sh', [SHUFI, 'node'], { env: launcherEnv(home, farm(), { SHUFI_NODE_VERSION: 'v99.0.0', SHUFI_NODE_DIST_URL: 'file:///nonexistent-mirror' }) });
  assert.equal(r.status, 4);
  assert.match(r.stderr, /download failed/);
  assert.deepEqual(runtimeDirs(home), []);
});

test('launcher: uses node from PATH when it is good (no download), and uninstall-runtime removes only ~/.shufi/runtime', () => {
  const home = tmp();
  write(path.join(home, '.shufi', 'runtime', 'node-v99.0.0', 'bin', 'node'), fakeNode('v99.0.0'), 0o755);
  write(path.join(home, '.shufi', 'keep.txt'), 'x');
  const bin = farm({ node: fakeNode('v22.1.0') });
  const env = launcherEnv(home, bin);
  const r = run('sh', [SHUFI, 'node'], { env });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), path.join(bin, 'node'));
  const u = run('sh', [SHUFI, 'uninstall-runtime'], { env });
  assert.equal(u.status, 0);
  assert.equal(fs.existsSync(path.join(home, '.shufi', 'runtime')), false);
  assert.equal(fs.existsSync(path.join(home, '.shufi', 'keep.txt')), true);
});

test('launcher: help exits 0, an unknown command exits 2, doctor with nothing installed exits 1 and names the fix', () => {
  const env = launcherEnv(tmp(), farm());
  assert.equal(run('sh', [SHUFI, 'help'], { env }).status, 0);
  assert.equal(run('sh', [SHUFI, 'frobnicate'], { env }).status, 2);
  const d = run('sh', [SHUFI, 'doctor'], { env });
  assert.equal(d.status, 1);
  assert.match(d.stdout, /node\s+MISSING/);
  assert.match(d.stdout, /Fix: ~\/\.local\/bin\/shufi doctor --fix/);
});

test('launcher start: with no Claude Code and the installer skipped it stops with exit 5 after the Node.js step', () => {
  const home = tmp();
  const m = mirror('v99.0.0');
  const r = run('sh', [SHUFI, 'start'], { env: launcherEnv(home, farm(), { SHUFI_NODE_VERSION: 'v99.0.0', SHUFI_NODE_DIST_URL: m.url, SHUFI_SKIP_CLAUDE_INSTALL: '1' }) });
  assert.equal(r.status, 5, r.stderr);
  assert.match(r.stderr, /Claude Code is not installed/);
  assert.deepEqual(runtimeDirs(home), ['node-v99.0.0']);
});

test('launcher start: no terminal and Claude Code not signed in stops with exit 3 (never blocks) and says what to do', () => {
  const home = tmp();
  const bin = farm({
    node: fakeNode('v22.0.0'),
    claude: '#!/bin/sh\nif [ "$1" = auth ]; then echo \'{ "loggedIn": false }\'; exit 1; fi\necho "claude should not be reached: $*"; exit 9\n',
  });
  const r = run('sh', [SHUFI, 'start'], { env: launcherEnv(home, bin) });
  assert.equal(r.status, 3, r.stderr);
  assert.match(r.stderr, /not signed in/);
  assert.match(r.stderr, /Claude Pro or Max/);
  assert.match(r.stderr, /Run: claude/);
  assert.match(r.stderr, /~\/\.local\/bin\/shufi start/);
  assert.doesNotMatch(r.stderr, /should not be reached/);
});

// ---------------------------------------------------------------- shufi start with a fake `claude`

// Prints its URL, with &lang=<SHUFI_LANG> after the token when the launcher exported one (it exports only an explicit choice).
const SERVER_STUB = "const l = /^(he|en)$/.test(process.env.SHUFI_LANG || '') ? '&lang=' + process.env.SHUFI_LANG : ''; console.log('Shufi setup is running:\\n  http://127.0.0.1:1234/?t=abc' + l); setTimeout(() => {}, 1500);\n";
// Records every call; keeps "installed" state in $FAKE_STATE; `plugin list` reports $FAKE_ROOT.
const FAKE_CLAUDE = `#!/bin/sh
echo "$*" >> "$FAKE_STATE/calls.log"
case "$1 $2 $3" in
  "auth status "*) echo '{ "loggedIn": true }' ;;
  "plugin list --json") if [ -f "$FAKE_STATE/installed" ]; then printf '[{"id":"shufi@shufi","installPath":"%s"}]\\n' "$FAKE_ROOT"; else echo '[]'; fi ;;
  "plugin install shufi@shufi") touch "$FAKE_STATE/installed"; echo installed ;;
  "plugin marketplace list") echo '[]' ;;
  *) echo ok ;;
esac
`;

// What `agent.mjs setup` leaves behind, in the one place the launcher checks: the Jarvis folder and the pointer.
const AGENT_STUB = `import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const hub = path.join(os.homedir(), 'Jarvis');
fs.mkdirSync(path.join(hub, 'knowledge'), { recursive: true });
fs.writeFileSync(path.join(hub, 'MEMORY.md'), '# m\\n'); fs.writeFileSync(path.join(hub, 'knowledge', 'index.md'), '# k\\n');
fs.writeFileSync(path.join(os.homedir(), '.jarvis-hub-path'), hub + '\\n');
console.log('✓ Building your second brain');
`;

function startFixture({ withGit = false, fakeBin = {}, noClaude = false } = {}) {
  const home = tmp();
  const state = tmp('state');
  const bin = farm(noClaude ? fakeBin : { claude: FAKE_CLAUDE, ...fakeBin });
  fs.symlinkSync(process.execPath, path.join(bin, 'node')); // plugin_info parses JSON with node
  if (withGit) write(path.join(bin, 'git'), '#!/bin/sh\nexit 0\n', 0o755);
  const root = tmp('plugin-root');
  write(path.join(root, 'setup', 'server.mjs'), SERVER_STUB);
  write(path.join(root, 'setup', 'agent.mjs'), AGENT_STUB);
  fs.mkdirSync(path.join(root, 'bin'), { recursive: true });
  fs.copyFileSync(SHIM, path.join(root, 'bin', 'shufi-node')); // doctor runs a hook through it
  write(path.join(root, 'hooks', 'session-start.mjs'), "console.log('[shufi] ok');\n");
  // what the "download Shufi" fallback unpacks
  const par = tmp('apppar');
  write(path.join(par, 'shufi-main', '.claude-plugin', 'marketplace.json'), '{}');
  write(path.join(par, 'shufi-main', 'setup', 'server.mjs'), SERVER_STUB);
  const tgz = path.join(par, 'app.tgz');
  assert.equal(spawnSync('tar', ['-czf', tgz, '-C', par, 'shufi-main']).status, 0);
  const env = (extra = {}) => launcherEnv(home, bin, { FAKE_STATE: state, FAKE_ROOT: root, SHUFI_SOURCE_URL: 'file://' + tgz, ...extra });
  const calls = () => { try { return fs.readFileSync(path.join(state, 'calls.log'), 'utf8').trim().split('\n'); } catch { return []; } };
  return { home, state, bin, root, env, calls };
}

test('launcher start: no git. The plugin comes from a downloaded copy in ~/.shufi/app, installed once, and the setup server URL is printed', () => {
  const f = startFixture();
  const r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env() });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /git is not available/);
  assert.match(r.stdout, /Setup screen: http:\/\/127\.0\.0\.1:1234\/\?t=abc/);
  assert.ok(r.stdout.includes('Plugin root: ' + f.root));
  const app = path.join(f.home, '.shufi', 'app');
  assert.ok(fs.existsSync(path.join(app, 'setup', 'server.mjs')), 'unpacked the downloaded copy');
  assert.ok(f.calls().includes('plugin marketplace add ' + app), f.calls().join(' | '));
  assert.ok(f.calls().includes('plugin install shufi@shufi'));
  // the second start does not add or install again; it updates
  const again = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env() });
  assert.equal(again.status, 0, again.stderr);
  assert.equal(f.calls().filter((c) => c.startsWith('plugin marketplace add')).length, 1);
  assert.equal(f.calls().filter((c) => c === 'plugin install shufi@shufi').length, 1);
  assert.ok(f.calls().includes('plugin update shufi@shufi'));
});

test('launcher start: with git it adds the GitHub marketplace, and SHUFI_SKIP_UPDATE skips the update on a later start', () => {
  const f = startFixture({ withGit: true });
  const r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env() });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(f.calls().includes('plugin marketplace add ManceRayder42/shufi'), f.calls().join(' | '));
  assert.equal(fs.existsSync(path.join(f.home, '.shufi', 'app')), false, 'no downloaded copy needed');
  run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env({ SHUFI_SKIP_UPDATE: '1' }) });
  assert.equal(f.calls().filter((c) => c.startsWith('plugin update')).length, 0);
});

test('launcher start: on a Mac whose /usr/bin/git is the developer-tools stub, it does not use git', { skip: !(process.platform === 'darwin' && fs.existsSync('/usr/bin/git')) }, () => {
  const f = startFixture({ fakeBin: { 'xcode-select': '#!/bin/sh\nexit 2\n' } });
  const env = f.env();
  env.PATH = f.bin + ':/usr/bin'; // /usr/bin/git is now the first git on PATH, and xcode-select says there are no tools
  const r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /git is not available/);
  assert.ok(f.calls().includes('plugin marketplace add ' + path.join(f.home, '.shufi', 'app')));
});

test('launcher start: if adding from GitHub fails it falls back to the downloaded copy', () => {
  const f = startFixture({ withGit: true });
  // a claude that refuses the GitHub source but accepts a folder
  write(path.join(f.bin, 'claude'), FAKE_CLAUDE.replace('  *) echo ok ;;', '  "plugin marketplace add") if [ "$4" = ManceRayder42/shufi ]; then echo "clone failed" >&2; exit 1; fi; echo ok ;;\n  *) echo ok ;;'), 0o755);
  const r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env() });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /trying a downloaded copy/);
  assert.ok(f.calls().includes('plugin marketplace add ' + path.join(f.home, '.shufi', 'app')), f.calls().join(' | '));
});

test('server: a machine with no browser opener (no open, no xdg-open) still serves the page', async () => {
  const { spawn } = await import('node:child_process');
  const child = spawn(process.execPath, [path.join(ROOT, 'setup', 'server.mjs')], { env: { PATH: farm(), HOME: tmp() }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  try {
    for (let i = 0; i < 50 && !/http:\/\/127\.0\.0\.1:\d+\/\?t=\w+/.test(out); i++) await new Promise((r) => setTimeout(r, 100));
    const url = out.match(/http:\/\/127\.0\.0\.1:\d+\/\?t=\w+/)?.[0];
    assert.ok(url, 'printed its URL: ' + out + err);
    await new Promise((r) => setTimeout(r, 700)); // the failed opener reports ENOENT asynchronously
    assert.equal(child.exitCode, null, 'still running: ' + err);
    assert.equal((await fetch(url)).status, 200);
  } finally {
    child.kill('SIGTERM');
  }
});

// ---------------------------------------------------------------- install.sh

test('install.sh: installs the launcher, adds ~/.local/bin to PATH once, touches nothing else, and a second run changes nothing', () => {
  const home = tmp();
  const bin = farm();
  const env = launcherEnv(home, bin, { SHUFI_NO_START: '1' });
  write(path.join(home, '.zshrc'), '# mine\nexport FOO=1\n');
  const a = run('sh', [INSTALL], { env });
  assert.equal(a.status, 0, a.stderr);
  const launcher = path.join(home, '.local', 'bin', 'shufi');
  assert.ok(fs.statSync(launcher).mode & 0o100, 'launcher is executable');
  assert.equal(fs.readFileSync(launcher, 'utf8'), fs.readFileSync(SHUFI, 'utf8'));
  assert.match(a.stdout, /created .*\.local\/bin/);
  assert.match(a.stdout, /appended one PATH line to .*\.zshrc/);
  const rc1 = fs.readFileSync(path.join(home, '.zshrc'), 'utf8');
  assert.match(rc1, /^# mine\nexport FOO=1\n/);
  assert.equal(rc1.match(/\.local\/bin/g).length, 1);

  const b = run('sh', [INSTALL], { env });
  assert.equal(b.status, 0, b.stderr);
  assert.match(b.stdout, /already mentions ~\/\.local\/bin/);
  assert.equal(fs.readFileSync(path.join(home, '.zshrc'), 'utf8'), rc1, 'rc file unchanged on the second run');
  // nothing outside ~/.local/bin and the one rc file appeared in HOME
  assert.deepEqual(fs.readdirSync(home).sort(), ['.local', '.zshrc']);
});

test('install.sh: leaves shell startup files alone when ~/.local/bin is already on PATH; picks the file by shell', () => {
  const home = tmp();
  const bin = farm();
  const onPath = run('sh', [INSTALL], { env: { PATH: bin + ':' + path.join(home, '.local', 'bin'), HOME: home, SHELL: '/bin/zsh', SHUFI_NO_START: '1' } });
  assert.equal(onPath.status, 0, onPath.stderr);
  assert.match(onPath.stdout, /already on your PATH/);
  assert.deepEqual(fs.readdirSync(home), ['.local'], 'no rc file was created');

  const h2 = tmp();
  run('sh', [INSTALL, '--no-start'], { env: { PATH: bin, HOME: h2, SHELL: '/usr/bin/fish' } });
  assert.match(fs.readFileSync(path.join(h2, '.config', 'fish', 'config.fish'), 'utf8'), /fish_add_path -g "\$HOME\/\.local\/bin"/);
  const h3 = tmp();
  run('sh', [INSTALL, '--no-start'], { env: { PATH: bin, HOME: h3, SHELL: '/bin/bash' } });
  assert.ok(fs.existsSync(path.join(h3, process.platform === 'darwin' ? '.bash_profile' : '.bashrc')));
});

test('install.sh: refuses a download that is not the launcher and installs nothing', () => {
  const home = tmp();
  const raw = tmp('raw');
  write(path.join(raw, 'bin', 'shufi'), '#!/bin/sh\necho hello\n');
  // run it detached from the checkout so it fetches (from a file:// "raw" base) instead of copying
  const lone = tmp('lone');
  fs.copyFileSync(INSTALL, path.join(lone, 'piped.sh'));
  const r = run('sh', [path.join(lone, 'piped.sh')], { env: launcherEnv(home, farm(), { SHUFI_NO_START: '1', SHUFI_RAW_BASE: 'file://' + raw }) });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /not the Shufi launcher/);
  assert.equal(fs.existsSync(path.join(home, '.local', 'bin', 'shufi')), false);
});

// ---------------------------------------------------------------- language, URL with &lang, sign-in, consent, doctor --fix

const DEFAULTS_STUB = (...langs) => `#!/bin/sh\nprintf '(\\n${langs.map((l) => `    "${l}"`).join(',\\n')}\\n)\\n'\n`;

function startLang(env, fakeBin = {}) {
  const f = startFixture({ withGit: true, fakeBin });
  const r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env(env) });
  return { f, r, url: (r.stdout.match(/^Setup screen: (.*)$/m) || [])[1] };
}

test('language: English by default, never from the OS locale; Hebrew only with --he or SHUFI_LANG=he', () => {
  const HE = /[֐-׿]/;
  // a Hebrew Mac (AppleLanguages and LANG) with nothing asked: English, and nothing exported to the server
  let x = startLang({ SHUFI_LANG: undefined, LANG: 'he_IL.UTF-8', LC_ALL: 'he_IL.UTF-8' }, { defaults: DEFAULTS_STUB('he-IL', 'en-IL') });
  assert.equal(x.r.status, 0, x.r.stderr);
  assert.equal(x.url, 'http://127.0.0.1:1234/?t=abc', 'no &lang: the page opens in English');
  assert.doesNotMatch(x.r.stderr + x.r.stdout, HE, 'no Hebrew on a Hebrew Mac unless asked');
  x = startLang({ SHUFI_LANG: undefined });
  assert.equal(x.url, 'http://127.0.0.1:1234/?t=abc', 'nothing set: English');
  // asked for: --he (also before the command), or SHUFI_LANG=he; the whole URL with &lang is captured
  const f = startFixture({ withGit: true });
  let r = run('sh', [SHUFI, 'start', '--background', '--no-open', '--he'], { env: f.env({ SHUFI_LANG: undefined }) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^Setup screen: http:\/\/127\.0\.0\.1:1234\/\?t=abc&lang=he$/m);
  assert.match(r.stderr, HE);
  r = run('sh', [SHUFI, '--he', 'start', '--background', '--no-open'], { env: f.env({ SHUFI_LANG: undefined }) });
  assert.match(r.stdout, /^Setup screen: http:\/\/127\.0\.0\.1:1234\/\?t=abc&lang=he$/m);
  x = startLang({ SHUFI_LANG: 'he' }, { defaults: DEFAULTS_STUB('en-US') });
  assert.equal(x.url, 'http://127.0.0.1:1234/?t=abc&lang=he');
  // an explicit English stays explicit; an invalid value is ignored (English, nothing exported)
  x = startLang({ SHUFI_LANG: 'en', LANG: 'he_IL.UTF-8' }, { defaults: DEFAULTS_STUB('he-IL') });
  assert.equal(x.url, 'http://127.0.0.1:1234/?t=abc&lang=en');
  x = startLang({ SHUFI_LANG: 'fr', LANG: 'he_IL.UTF-8' });
  assert.equal(x.url, 'http://127.0.0.1:1234/?t=abc', 'fr is not a choice, and the OS locale is not read');
});

test('language: doctor and install.sh are English on a Hebrew Mac, Hebrew with --he', () => {
  const HE = /[֐-׿]/;
  const heMac = farm();
  stubTool(heMac, 'defaults', DEFAULTS_STUB('he-IL'));
  const env = launcherEnv(tmp(), heMac, { SHUFI_LANG: undefined, LANG: 'he_IL.UTF-8' });
  const d = run('sh', [SHUFI, 'doctor'], { env });
  assert.doesNotMatch(d.stdout + d.stderr, HE);
  assert.match(d.stdout, /something needs fixing/);
  const dh = run('sh', [SHUFI, 'doctor', '--he'], { env });
  assert.match(dh.stdout, /משהו דורש תיקון/);
  const i = run('sh', [INSTALL, '--no-start'], { env: launcherEnv(tmp(), heMac, { SHUFI_LANG: undefined, LANG: 'he_IL.UTF-8' }) });
  assert.equal(i.status, 0, i.stderr);
  assert.doesNotMatch(i.stdout + i.stderr, HE);
  assert.match(i.stdout, /Shufi launcher installed/);
  const ih = run('sh', [INSTALL, '--no-start', '--he'], { env: launcherEnv(tmp(), heMac, { SHUFI_LANG: undefined }) });
  assert.equal(ih.status, 0, ih.stderr);
  assert.match(ih.stdout, /שופי הותקן/);
});

test('language: Hebrew user messages, with no jargon in the main lines; machine lines stay English', () => {
  const f = startFixture();
  const r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env({ SHUFI_LANG: 'he' }) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /שופי/);
  assert.match(r.stderr, /מורידים את שופי/);
  assert.match(r.stdout, /^Setup screen: http/m);
  assert.doesNotMatch(r.stderr.split('\n').filter((l) => /[֐-׿]/.test(l)).join('\n'), /Node\.js|hub|nest|Bun|SHA/);
});

test('launcher: the Node.js download message is in Hebrew too, in plain words with size and time', () => {
  const home = tmp();
  const m = mirror('v99.0.0');
  const r = run('sh', [SHUFI, 'node'], { env: launcherEnv(home, farm(), { SHUFI_LANG: 'he', SHUFI_NODE_VERSION: 'v99.0.0', SHUFI_NODE_DIST_URL: m.url }) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /כ-60 מגה, בערך 1 עד 3 דקות/);
  assert.match(r.stderr, /ההורדה נבדקה/);
});

// A claude that is signed out until `auth login` (or, in the old-CLI variant, a bare `claude`) runs.
const SIGNIN_CLAUDE = (mode) => `#!/bin/sh
echo "$*" >> "$FAKE_STATE/calls.log"
case "$1 $2 $3" in
  "auth status "*) if [ -f "$FAKE_STATE/in" ]; then echo '{ "loggedIn": true }'; else echo '{ "loggedIn": false }'; exit 1; fi ;;
  "auth login --help") ${mode === 'old' ? 'exit 1' : 'echo login'} ;;
  "auth login "*|"auth login") ${mode === 'fails' ? 'echo "login cancelled" >&2; exit 1' : 'touch "$FAKE_STATE/in"'} ;;
  "plugin list --json") if [ -f "$FAKE_STATE/installed" ]; then printf '[{"id":"shufi@shufi","installPath":"%s"}]\\n' "$FAKE_ROOT"; else echo '[]'; fi ;;
  "plugin install shufi@shufi") touch "$FAKE_STATE/installed" ;;
  "plugin marketplace list") echo '[]' ;;
  "  ") ${mode === 'old' ? 'touch "$FAKE_STATE/in"' : 'echo "bare claude"; exit 9'} ;;
  *) echo ok ;;
esac
`;
const answerFile = (text) => { const f = path.join(tmp('tty'), 'answers'); write(f, text); return f; };

test('sign-in: signed out with a terminal: explains, launches `claude auth login`, re-checks, and carries on without a re-run', () => {
  const f = startFixture({ withGit: true, fakeBin: { claude: SIGNIN_CLAUDE('login') } });
  const r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env({ SHUFI_TTY: answerFile('\n') }) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /not signed in yet/);
  assert.match(r.stderr, /Claude Pro or Max/);
  assert.match(r.stderr, /Signed in\. Carrying on/);
  assert.ok(f.calls().includes('auth login'), f.calls().join(' | '));
  assert.ok(f.calls().includes('plugin install shufi@shufi'), 'the same run went on to install the plugin');
  assert.match(r.stdout, /^Setup screen: /m);
});

test('sign-in: an older Claude Code without `auth login` is launched itself, and the user is told how to leave it', () => {
  const f = startFixture({ withGit: true, fakeBin: { claude: SIGNIN_CLAUDE('old') } });
  const r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env({ SHUFI_TTY: answerFile('\n') }) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /\/exit/);
  assert.match(r.stderr, /Ctrl\+C twice/);
  assert.ok(f.calls().includes(''), 'bare claude was launched: ' + JSON.stringify(f.calls()));
  assert.ok(f.calls().includes('plugin install shufi@shufi'));
});

test('sign-in: a "no" stops with exit 3 and launches nothing; a sign-in that does not take also ends in exit 3', () => {
  let f = startFixture({ withGit: true, fakeBin: { claude: SIGNIN_CLAUDE('login') } });
  let r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env({ SHUFI_TTY: answerFile('n\n') }) });
  assert.equal(r.status, 3, r.stderr);
  assert.ok(!f.calls().some((c) => c.startsWith('auth login') && c !== 'auth login --help'), f.calls().join(' | '));
  f = startFixture({ withGit: true, fakeBin: { claude: SIGNIN_CLAUDE('fails') } });
  r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env({ SHUFI_TTY: answerFile('\n') }) });
  assert.equal(r.status, 3, r.stderr);
  assert.match(r.stderr, /Still not signed in/);
  assert.ok(!f.calls().includes('plugin install shufi@shufi'));
});

test('sign-in: SHUFI_TTY=none (an agent) never prompts or launches a sign-in, whatever the real terminal is', () => {
  const f = startFixture({ withGit: true, fakeBin: { claude: SIGNIN_CLAUDE('login') } });
  const r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env({ SHUFI_TTY: 'none' }) });
  assert.equal(r.status, 3, r.stderr);
  assert.equal(f.calls().filter((c) => c === 'auth login').length, 0);
});

// A curl that answers Anthropic's installer URL with a script that drops a fake claude, and logs the call; everything else goes to the real curl.
function installerCurl(fakeClaudeBody) {
  return `#!/bin/sh
case "$*" in
  *claude.ai/install.sh*)
    echo installer >> "$FAKE_STATE/installer.log"
    cat <<'SCRIPT'
mkdir -p "$HOME/.local/bin"
cat > "$HOME/.local/bin/claude" <<'FAKE'
${fakeClaudeBody}
FAKE
chmod +x "$HOME/.local/bin/claude"
SCRIPT
    ;;
  *) exec /usr/bin/curl "$@" ;;
esac
`;
}
const installerRan = (f) => fs.existsSync(path.join(f.state, 'installer.log'));

test('consent: no Claude Code and nobody to ask, no --yes: exit 5, Anthropic\'s installer is NOT run', () => {
  const f = startFixture({ withGit: true, noClaude: true, fakeBin: {} });
  stubTool(f.bin, 'curl', installerCurl(FAKE_CLAUDE));
  const r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env() });
  assert.equal(r.status, 5, r.stderr);
  assert.match(r.stderr, /will not install it without a yes/);
  assert.match(r.stderr, /start --yes/);
  assert.equal(installerRan(f), false, 'the installer must not run');
  assert.equal(fs.existsSync(path.join(f.home, '.local', 'bin', 'claude')), false);
});

test('consent: --yes or SHUFI_ASSUME_YES=1 allows the installer, and the same run goes on to finish', () => {
  for (const how of ['flag', 'env']) {
    const f = startFixture({ withGit: true, noClaude: true });
    stubTool(f.bin, 'curl', installerCurl(FAKE_CLAUDE));
    const args = ['start', '--background', '--no-open', ...(how === 'flag' ? ['--yes'] : [])];
    const r = run('sh', [SHUFI, ...args], { env: f.env(how === 'env' ? { SHUFI_ASSUME_YES: '1' } : {}) });
    assert.equal(r.status, 0, how + ': ' + r.stderr);
    assert.equal(installerRan(f), true, how);
    assert.match(r.stderr, /official installer/);
    assert.ok(f.calls().includes('plugin install shufi@shufi'), how);
  }
});

test('consent: with a terminal it asks first (explains, mentions the developer-tools popup); a no installs nothing', () => {
  let f = startFixture({ withGit: true, noClaude: true });
  stubTool(f.bin, 'curl', installerCurl(FAKE_CLAUDE));
  let r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env({ SHUFI_TTY: answerFile('n\n') }) });
  assert.equal(r.status, 5, r.stderr);
  assert.match(r.stderr, /Anthropic's own official installer/);
  assert.match(r.stderr, /install developer tools/);
  assert.match(r.stderr, /Install Claude Code now\?/);
  assert.equal(installerRan(f), false);
  f = startFixture({ withGit: true, noClaude: true });
  stubTool(f.bin, 'curl', installerCurl(FAKE_CLAUDE));
  r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env({ SHUFI_TTY: answerFile('y\n') }) });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(installerRan(f), true);
  // an empty answer file (nothing typed, end of input) is a no
  f = startFixture({ withGit: true, noClaude: true });
  stubTool(f.bin, 'curl', installerCurl(FAKE_CLAUDE));
  r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env({ SHUFI_TTY: answerFile('') }) });
  assert.equal(r.status, 5);
  assert.equal(installerRan(f), false);
});

test('consent: without git the downloaded-copy message tells the user to ignore a developer-tools popup', () => {
  const f = startFixture();
  const r = run('sh', [SHUFI, 'start', '--background', '--no-open'], { env: f.env() });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /press Cancel: it is not needed/);
});

test('doctor: translated when SHUFI_LANG=he, and says how to fix', () => {
  const env = launcherEnv(tmp(), farm(), { SHUFI_LANG: 'he' });
  const d = run('sh', [SHUFI, 'doctor'], { env });
  assert.equal(d.status, 1);
  assert.match(d.stdout, /רכיב עזר: חסר/);
  assert.match(d.stdout, /doctor --fix/);
  assert.match(d.stdout, /משהו דורש תיקון/);
  assert.match(d.stdout, /לפי חלקים:/);
  assert.match(d.stdout, /\d מוכנים, \d להגדיר, \d שבורים/, 'the part-by-part totals');
});

test('doctor --fix: runs the start flow for what is missing, then reports all good; plain doctor changes nothing', () => {
  const f = startFixture({ withGit: true });
  const plain = run('sh', [SHUFI, 'doctor'], { env: f.env() });
  assert.equal(plain.status, 1, plain.stdout);
  assert.match(plain.stdout, /plugin\s+not installed/);
  assert.match(plain.stdout, /doctor --fix/);
  assert.equal(f.calls().filter((c) => c.startsWith('plugin install')).length, 0, 'doctor alone installs nothing');
  const fixed = run('sh', [SHUFI, 'doctor', '--fix'], { env: f.env({ SHUFI_SKIP_UPDATE: '1' }) });
  assert.equal(fixed.status, 0, fixed.stdout + fixed.stderr);
  assert.ok(f.calls().includes('plugin install shufi@shufi'), f.calls().join(' | '));
  assert.match(fixed.stdout, /all good/);
  assert.match(fixed.stdout, /hook\s+ok/);
  assert.match(fixed.stdout, /Part by part:[\s\S]*Brain \(Claude Code\): ready[\s\S]*\d ready, \d to set up, \d broken/);
  assert.doesNotMatch(fixed.stdout + fixed.stderr, /Setup screen/, 'repairs only: no server is started');
});

test('doctor --fix: reaches the same gates as start (missing Claude Code is exit 5, signed out with nobody to ask is exit 3)', () => {
  const home = tmp();
  const m = mirror('v99.0.0');
  const r = run('sh', [SHUFI, 'doctor', '--fix'], { env: launcherEnv(home, farm(), { SHUFI_NODE_VERSION: 'v99.0.0', SHUFI_NODE_DIST_URL: m.url, SHUFI_SKIP_CLAUDE_INSTALL: '1' }) });
  assert.equal(r.status, 5, r.stdout + r.stderr);
  assert.deepEqual(runtimeDirs(home), ['node-v99.0.0'], 'it fixed the first missing piece (Node.js) before hitting the gate');
  const f = startFixture({ withGit: true, fakeBin: { claude: SIGNIN_CLAUDE('login') } });
  const s = run('sh', [SHUFI, 'doctor', '--fix'], { env: f.env() });
  assert.equal(s.status, 3, s.stdout + s.stderr);
});

test('doctor and start reject unknown options', () => {
  const env = launcherEnv(tmp(), farm());
  assert.equal(run('sh', [SHUFI, 'doctor', '--bogus'], { env }).status, 2);
  assert.equal(run('sh', [SHUFI, 'start', '--bogus'], { env }).status, 2);
});

// ---------------------------------------------------------------- the double-click installer and install.sh messages

test('Install Shufi.command: is executable, English first (Hebrew kept for SHUFI_LANG=he), and tells the user they can close the window', () => {
  assert.ok(fs.statSync(COMMAND).mode & 0o111, 'needs the exec bit to open on double-click (commit it as 100755)');
  const text = fs.readFileSync(COMMAND, 'utf8');
  assert.match(text, /^#!\/bin\/sh\n/);
  assert.ok(text.indexOf('What happens now') > 0, 'English text');
  assert.match(text, /You can close this window/);
  assert.match(text, /אפשר לסגור את החלון/, 'the Hebrew lines stay, for SHUFI_LANG=he');
});

test('Install Shufi.command: a "no" (or an empty input) installs nothing; a yes installs from this checkout and finishes with the close-window line', () => {
  const f = startFixture({ withGit: true });
  const env = f.env({ SHUFI_NO_DIALOG: '1', SHUFI_NO_OPEN: '1' });
  const no = run('sh', [COMMAND], { env, input: 'n\n' });
  assert.equal(no.status, 0, no.stderr);
  assert.match(no.stdout, /Nothing was installed/);
  assert.equal(fs.existsSync(path.join(f.home, '.local')), false);
  const eof = run('sh', [COMMAND], { env, input: '' });
  assert.equal(fs.existsSync(path.join(f.home, '.local')), false, 'end of input is not a yes');
  assert.equal(eof.status, 0);

  const yes = run('sh', [COMMAND], { env, input: '\n' });
  assert.equal(yes.status, 0, yes.stdout + yes.stderr);
  assert.ok(fs.statSync(path.join(f.home, '.local', 'bin', 'shufi')).mode & 0o100, 'launcher installed');
  assert.match(yes.stdout, /Done! I opened your Jarvis folder/);
  assert.match(yes.stdout, /You can close this window/);
  assert.doesNotMatch(yes.stdout, /[\u0590-\u05FF]/, 'English only by default');
  assert.match(yes.stdout, /Hub: .*\/Jarvis/, 'the second brain was built by the installer itself, with no page and no second click');
  assert.ok(fs.existsSync(path.join(f.home, 'Jarvis', 'knowledge', 'index.md')));
  assert.doesNotMatch(yes.stdout, /Setup screen:/, 'no browser page in the default path');
  assert.doesNotMatch(yes.stdout, /Next:/, 'no stray "Next" hint from install.sh');
  assert.ok(f.calls().includes('plugin install shufi@shufi'));
});

test('Install Shufi.command: a failing step ends with a plain failure message and its exit code, not the success line', () => {
  const f = startFixture({ withGit: true, noClaude: true });
  const r = run('sh', [COMMAND], { env: f.env({ SHUFI_NO_DIALOG: '1', SHUFI_SKIP_CLAUDE_INSTALL: '1' }), input: '\n' });
  assert.equal(r.status, 5);
  assert.match(r.stdout, /Something went wrong \(code 5\)/);
  assert.doesNotMatch(r.stdout, /Done!/);
  const he = run('sh', [COMMAND], { env: f.env({ SHUFI_NO_DIALOG: '1', SHUFI_SKIP_CLAUDE_INSTALL: '1', SHUFI_LANG: 'he' }), input: '\n' });
  assert.equal(he.status, 5);
  assert.match(he.stdout, /משהו השתבש \(קוד 5\)/);
});

test('install.sh: Hebrew when SHUFI_LANG=he, absolute path in the next step, and SHUFI_NO_NEXT_HINT hides it', () => {
  const home = tmp();
  const bin = farm();
  const he = run('sh', [INSTALL], { env: launcherEnv(home, bin, { SHUFI_NO_START: '1', SHUFI_LANG: 'he' }) });
  assert.equal(he.status, 0, he.stderr);
  assert.match(he.stdout, /שופי הותקן/);
  assert.ok(he.stdout.includes(`${path.join(home, '.local', 'bin')}/shufi start`), 'next step uses the absolute path');
  const quiet = run('sh', [INSTALL], { env: launcherEnv(tmp(), bin, { SHUFI_NO_START: '1', SHUFI_NO_NEXT_HINT: '1' }) });
  assert.doesNotMatch(quiet.stdout, /Next:/);
  assert.match(run('sh', [INSTALL], { env: launcherEnv(tmp(), bin, { SHUFI_NO_START: '1' }) }).stdout, /Next: .*\/\.local\/bin\/shufi start/);
});

test('launcher start --quick: builds the Jarvis folder with no setup page, prints Hub:, and fails with code 6 when the folder was not built', () => {
  const f = startFixture({ withGit: true });
  const ok = run('sh', [SHUFI, 'start', '--quick'], { env: f.env() });
  assert.equal(ok.status, 0, ok.stderr);
  assert.match(ok.stdout, /Hub: .*\/Jarvis\n/);
  assert.doesNotMatch(ok.stdout, /Setup screen/);
  const bad = startFixture({ withGit: true });
  fs.rmSync(path.join(bad.root, 'setup', 'agent.mjs'));
  const r = run('sh', [SHUFI, 'start', '--quick'], { env: bad.env() });
  assert.equal(r.status, 6);
  assert.match(r.stderr, /could not build the second brain/);
});

test('Install Shufi.command: `claude --desktop` in the Jarvis folder opens the Claude app; when that fails the folder opens in Finder instead', { skip: process.platform !== 'darwin' }, () => {
  const openStub = '#!/bin/sh\necho "open $*" >> "$FAKE_STATE/calls.log"\n';
  const f = startFixture({ withGit: true, fakeBin: { open: openStub } });
  const ok = run('sh', [COMMAND], { env: f.env({ SHUFI_NO_DIALOG: '1' }), input: '\n' });
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.ok(f.calls().includes('--desktop'), f.calls().join(' | '));
  assert.match(ok.stdout, /I opened the Claude app on your Jarvis folder/);
  assert.ok(!f.calls().some((c) => c.startsWith('open ')), 'no Finder window when the app opened');

  const g = startFixture({ withGit: true, fakeBin: { open: openStub } });
  write(path.join(g.bin, 'claude'), FAKE_CLAUDE.replace('case "$1 $2 $3" in', 'case "$1 $2 $3" in\n  "--desktop"*) exit 1 ;;'), 0o755);
  const bad = run('sh', [COMMAND], { env: g.env({ SHUFI_NO_DIALOG: '1' }), input: '\n' });
  assert.equal(bad.status, 0, bad.stdout + bad.stderr);
  assert.match(bad.stdout, /I opened your Jarvis folder\. In the Claude app click Code/);
  assert.ok(g.calls().some((c) => c.startsWith('open ') && c.endsWith('/Jarvis')), g.calls().join(' | '));
});

test('Install Shufi.command: the yes window\'s answers: Install, the Hebrew button, Not now, and giving up (checked with a stub osascript; the real window was displayed once by hand)', { skip: process.platform !== 'darwin' }, () => {
  const osa = '#!/bin/sh\necho "$FAKE_BTN"\n';
  const go = (btn, extra = {}) => {
    const f = startFixture({ withGit: true, fakeBin: { osascript: osa, open: '#!/bin/sh\nexit 0\n' } });
    const r = run('sh', [COMMAND], { env: f.env({ FAKE_BTN: btn, SHUFI_NO_OPEN: '1', ...extra }), input: 'n\n' });
    return { r, f };
  };
  const install = go('button returned:Install, gave up:false');
  assert.match(install.r.stdout, /Starting\. Progress shows here/);
  assert.ok(!/[\u0590-\u05FF]/.test(install.r.stdout.split('Starting.')[1]), 'English install');
  const he = go('button returned:עברית, gave up:false');
  assert.match(he.r.stdout, /סיימנו!/, 'Hebrew button: the whole install runs in Hebrew');
  const no = go('execution error: User canceled. (-128)');
  assert.match(no.r.stdout, /Nothing was installed/);
  assert.equal(fs.existsSync(path.join(no.f.home, '.local')), false);
  const gaveUp = go('button returned:, gave up:true');
  assert.match(gaveUp.r.stdout, /Nothing was installed/, 'giving up is not a yes (falls to the Terminal prompt, answered n)');
});


// ---------------------------------------------------------------- bun (the Telegram plugin runs on it)
// A file:// stand-in for github.com/oven-sh/bun/releases/download: <dist>/<tag>/bun-darwin-<arch>.zip + SHASUMS256.txt.
// The zip holds a stand-in `bun`. A version other than the pinned one is checked only against SHASUMS256.txt.
const BUN_ARCH = process.arch === 'arm64' ? 'aarch64' : 'x64';
const mac = process.platform === 'darwin';
function bunMirror(tag, { tamper = false, version = tag.replace(/^bun-v/, '') } = {}) {
  const dist = tmp('bundist');
  const stage = tmp('bunstage');
  const dir = `bun-darwin-${BUN_ARCH}`;
  write(path.join(stage, dir, 'bun'), `#!/bin/sh\ncase "$1" in --version) echo ${version};; *) echo "fake-bun $*";; esac\n`, 0o755);
  const vdir = path.join(dist, tag);
  fs.mkdirSync(vdir, { recursive: true });
  const zip = path.join(vdir, dir + '.zip');
  assert.equal(spawnSync('zip', ['-q', '-r', zip, dir], { cwd: stage }).status, 0, 'zip built the fake release');
  const hash = crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex');
  write(path.join(vdir, 'SHASUMS256.txt'), `${hash}  ${dir}.zip\n`);
  if (tamper) fs.appendFileSync(zip, 'tampered after the checksum was published');
  return { url: 'file://' + dist, hash };
}
const bunEnv = (home, bin, m, extra = {}) => launcherEnv(home, bin, { SHUFI_BUN_DIST_URL: m.url, SHUFI_BUN_NO_SYSTEM: '1', ...extra });

test('bun: `shufi bun` downloads the release, checks the SHA-256, unpacks it into ~/.shufi/bun/bin and does not download twice', { skip: !mac }, () => {
  const home = tmp(); const bin = farm();
  const m = bunMirror('bun-v0.0.7');
  const env = bunEnv(home, bin, m, { SHUFI_BUN_VERSION: 'bun-v0.0.7' });
  const a = run('sh', [SHUFI, 'bun'], { env });
  assert.equal(a.status, 0, a.stderr);
  assert.equal(a.stdout.trim(), path.join(home, '.shufi', 'bun', 'bin', 'bun'));
  assert.equal(run(a.stdout.trim(), ['--version']).stdout.trim(), '0.0.7');
  assert.match(a.stderr, /Downloading one more small helper for Telegram/);
  assert.deepEqual(fs.readdirSync(path.join(home, '.shufi')).filter((n) => n.startsWith('tmp.')), [], 'no scratch left');
  const b = run('sh', [SHUFI, 'bun'], { env: { ...env, SHUFI_BUN_DIST_URL: 'file:///does/not/exist' } });
  assert.equal(b.status, 0, 'second run: already there, no download needed');
  assert.doesNotMatch(b.stderr, /Downloading/);
});

test('bun: a tampered zip, a pinned-hash mismatch and a failed download all fail closed (nothing installed, nothing thrown at the caller)', { skip: !mac }, () => {
  const bin = farm();
  const t = bunMirror('bun-v0.0.7', { tamper: true });
  const home1 = tmp();
  const r1 = run('sh', [SHUFI, 'bun'], { env: bunEnv(home1, bin, t, { SHUFI_BUN_VERSION: 'bun-v0.0.7' }) });
  assert.equal(r1.status, 1); assert.match(r1.stderr, /REFUSED/);
  assert.ok(!fs.existsSync(path.join(home1, '.shufi', 'bun', 'bin', 'bun')));
  // the PINNED version: even a mirror whose SHASUMS256.txt agrees with a swapped zip is refused by the value built into the launcher
  const pinned = bunMirror('bun-v1.4.5', { version: '1.4.5' });
  const home2 = tmp();
  const r2 = run('sh', [SHUFI, 'bun'], { env: bunEnv(home2, bin, pinned) });
  assert.equal(r2.status, 1); assert.match(r2.stderr, /REFUSED.*pinned value is 'b5d6bc2e|REFUSED.*pinned value is 'a4972e77/);
  assert.ok(!fs.existsSync(path.join(home2, '.shufi', 'bun', 'bin', 'bun')));
  const home3 = tmp();
  const r3 = run('sh', [SHUFI, 'bun'], { env: launcherEnv(home3, bin, { SHUFI_BUN_DIST_URL: 'file:///does/not/exist', SHUFI_BUN_NO_SYSTEM: '1' }) });
  assert.equal(r3.status, 1); assert.match(r3.stderr, /download failed/i);
});

test('bun: the pinned release is bun-v1.4.5 with the SHA-256 values read from its SHASUMS256.txt, and the Hebrew lines have no jargon', () => {
  const text = fs.readFileSync(SHUFI, 'utf8');
  assert.match(text, /PINNED_BUN_VERSION="bun-v1\.4\.5"/);
  assert.match(text, /bun-v1\.4\.5\/bun-darwin-aarch64\.zip\) echo b5d6bc2e13caf14e57c89661e89efd073ff16165b41bfe43882616410609cd10/);
  assert.match(text, /bun-v1\.4\.5\/bun-darwin-x64\.zip\) +echo a4972e778cce4b6a194d7d289f326aa61576d71d80b7a53e9da2f3739566e5fd/);
  const bunPart = text.slice(text.indexOf('find_bun() {'), text.indexOf('# ---------------------------------------------------------------- Claude Code'));
  assert.ok(bunPart.length > 500);
  assert.doesNotMatch(bunPart.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n'), /\|\s*(ba)?sh\b|\bsudo\b|\bbrew\b/, 'bun: never piped into a shell, no sudo, no Homebrew');
  const he = text.split('\n').filter((l) => /say2 .*[֐-׿]/.test(l) && /helper|bun/i.test(l)).join('\n');
  assert.doesNotMatch(he.split('"').filter((x) => /[֐-׿]/.test(x)).join(' '), /Bun|bun|SHA|Node/);
});

// ---------------------------------------------------------------- Telegram inside Install-all
// A stand-in setup server that records what the launcher sends it (the real one is tested in test/telegram-install-all.test.mjs).
const RECORDING_SERVER = `import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const rec = path.join(process.env.HOME, 'server-requests.log');
const srv = http.createServer((req, res) => { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => {
  fs.appendFileSync(rec, JSON.stringify({ method: req.method, url: req.url, token: req.headers['x-jarvis-token'], body: b, step: process.env.SHUFI_OPEN_STEP || '' }) + '\\n');
  res.setHeader('content-type', 'application/json'); res.end('{"ok":true}'); }); });
srv.listen(0, '127.0.0.1', () => { console.log('Shufi setup is running:\\n  http://127.0.0.1:' + srv.address().port + '/?t=tok123'); setTimeout(() => process.exit(0), 6000); });
`;
const withExtension = (home) => fs.mkdirSync(path.join(home, 'Library', 'Application Support', 'Google', 'Chrome', 'Default', 'Extensions', 'fcoeoabgfenejglbffodgkkbkcdhcgfn'), { recursive: true });
const requests = (home) => { try { return fs.readFileSync(path.join(home, 'server-requests.log'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };

test('start --quick --telegram: bun first, then the setup server on the phone step gets one install_all request; Hub: and exit 0 do not depend on it', { skip: !mac }, () => {
  const f = startFixture({ withGit: true });
  write(path.join(f.root, 'setup', 'server.mjs'), RECORDING_SERVER);
  const m = bunMirror('bun-v0.0.7');
  const r = run('sh', [SHUFI, 'start', '--quick', '--telegram'], { env: f.env({ SHUFI_BUN_DIST_URL: m.url, SHUFI_BUN_VERSION: 'bun-v0.0.7', SHUFI_BUN_NO_SYSTEM: '1', SHUFI_NO_OPEN: '1' }) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Hub: .*\/Jarvis\n/);
  assert.match(r.stdout, /Telegram: http:\/\/127\.0\.0\.1:\d+\/\?t=tok123/);
  assert.ok(fs.existsSync(path.join(f.home, '.shufi', 'bun', 'bin', 'bun')), 'bun is in Shufi\'s own folder');
  const q = requests(f.home);
  assert.equal(q.length, 1, JSON.stringify(q));
  assert.equal(q[0].method, 'POST'); assert.equal(q[0].url, '/api/telegram/auto-create'); assert.equal(q[0].token, 'tok123');
  assert.deepEqual(JSON.parse(q[0].body), { install_all: true });
  assert.equal(q[0].step, 'phone', 'the page opens on the phone step');
});

test('start --quick --telegram: bun that cannot be installed, or a server that does not answer, ends in one line and exit 0 (Telegram never blocks the install)', { skip: !mac }, () => {
  const f = startFixture({ withGit: true });
  const r = run('sh', [SHUFI, 'start', '--quick', '--telegram'], { env: f.env({ SHUFI_BUN_DIST_URL: 'file:///does/not/exist', SHUFI_BUN_NO_SYSTEM: '1' }) });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Hub: /);
  assert.match(r.stderr, /Telegram was not set up now\. You can finish it later on the setup page/);
  const g = startFixture({ withGit: true });   // bun is there, the server stub never listens on its printed port
  const m = bunMirror('bun-v0.0.7');
  const r2 = run('sh', [SHUFI, 'start', '--quick', '--telegram'], { env: g.env({ SHUFI_BUN_DIST_URL: m.url, SHUFI_BUN_VERSION: 'bun-v0.0.7', SHUFI_BUN_NO_SYSTEM: '1', SHUFI_NO_OPEN: '1' }) });
  assert.equal(r2.status, 0, r2.stderr);
  assert.match(r2.stderr, /Telegram was not set up now/);
});

test('start --quick without --telegram never touches bun or a server', { skip: !mac }, () => {
  const f = startFixture({ withGit: true });
  const r = run('sh', [SHUFI, 'start', '--quick'], { env: f.env({ SHUFI_BUN_DIST_URL: 'file:///does/not/exist', SHUFI_BUN_NO_SYSTEM: '1' }) });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(r.stderr + r.stdout, /Telegram|bun/i);
  assert.ok(!fs.existsSync(path.join(f.home, '.shufi', 'bun')));
});

test('Install Shufi.command: the yes window and the list mention the Telegram bot only when Chrome has the Claude extension; the same yes starts it', { skip: !mac }, () => {
  const osa = '#!/bin/sh\nwhile [ $# -gt 0 ]; do if [ "$1" = -- ]; then printf "%s\\n" "$2" > "$HOME/dialog.txt"; fi; shift; done\necho "button returned:Install, gave up:false"\n';
  const go = (ext) => {
    const f = startFixture({ withGit: true, fakeBin: { osascript: osa, open: '#!/bin/sh\nexit 0\n' } });
    write(path.join(f.root, 'setup', 'server.mjs'), RECORDING_SERVER);
    if (ext) withExtension(f.home);
    const m = bunMirror('bun-v0.0.7');
    const r = run('sh', [COMMAND], { env: f.env({ SHUFI_BUN_DIST_URL: m.url, SHUFI_BUN_VERSION: 'bun-v0.0.7', SHUFI_BUN_NO_SYSTEM: '1', SHUFI_NO_OPEN: '1' }), input: 'n\n' });
    return { f, r, dialog: fs.existsSync(path.join(f.home, 'dialog.txt')) ? fs.readFileSync(path.join(f.home, 'dialog.txt'), 'utf8') : '' };
  };
  const yes = go(true);
  assert.equal(yes.r.status, 0, yes.r.stdout + yes.r.stderr);
  assert.match(yes.dialog, /creates a Telegram bot for you, using your Telegram in Chrome/);
  assert.match(yes.r.stdout, /3\. A Telegram bot is created for you/);
  assert.equal(requests(yes.f.home).length, 1, 'one install_all request after the one yes');
  assert.match(yes.r.stdout, /Finish Telegram on the page that opened in your browser/);
  const no = go(false);
  assert.equal(no.r.status, 0, no.r.stdout + no.r.stderr);
  assert.doesNotMatch(no.dialog, /Telegram/i);
  assert.doesNotMatch(no.r.stdout.split('Starting.')[0], /Telegram/i, 'the list before the yes says nothing about Telegram');
  assert.match(no.r.stdout.split('Starting.')[1], /A Telegram bot can be added later on the setup page \(needs Chrome with the Claude in Chrome extension\)/, 'one line at the end, for later');
  assert.doesNotMatch(no.r.stdout, /Finish Telegram/);
  assert.equal(requests(no.f.home).length, 0);
  assert.ok(!fs.existsSync(path.join(no.f.home, '.shufi', 'bun')), 'no Chrome extension: no Telegram, no bun download');
  assert.ok(yes.dialog.split(/\s+/).length <= 60, 'the yes window stays short');
});

test('Install Shufi.command: a bot key that is already saved is not offered again; a Telegram step that could not start does not say "finish Telegram on the page"', { skip: !mac }, () => {
  const osa = '#!/bin/sh\nwhile [ $# -gt 0 ]; do if [ "$1" = -- ]; then printf "%s\\n" "$2" > "$HOME/dialog.txt"; fi; shift; done\necho "button returned:Install, gave up:false"\n';
  const f = startFixture({ withGit: true, fakeBin: { osascript: osa, open: '#!/bin/sh\nexit 0\n' } });
  withExtension(f.home);
  write(path.join(f.home, '.claude', 'channels', 'telegram', '.env'), 'TELEGRAM_BOT_TOKEN=123456789:AAFAKEFAKEFAKEFAKEFAKEFAKEFAKE\n');
  const r = run('sh', [COMMAND], { env: f.env({ SHUFI_NO_OPEN: '1', SHUFI_BUN_NO_SYSTEM: '1' }), input: 'n\n' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.doesNotMatch(fs.readFileSync(path.join(f.home, 'dialog.txt'), 'utf8'), /Telegram/);
  assert.doesNotMatch(r.stdout, /Finish Telegram/);
  // offered, but bun cannot be had: the launcher says so on its own line, the installer still finishes and does not claim a page is waiting
  const g = startFixture({ withGit: true, fakeBin: { osascript: osa, open: '#!/bin/sh\nexit 0\n' } });
  withExtension(g.home);
  const r2 = run('sh', [COMMAND], { env: g.env({ SHUFI_NO_OPEN: '1', SHUFI_BUN_NO_SYSTEM: '1', SHUFI_BUN_DIST_URL: 'file:///does/not/exist' }), input: 'n\n' });
  assert.equal(r2.status, 0, r2.stdout + r2.stderr);
  assert.match(r2.stdout, /Done!/);
  assert.match(r2.stderr + r2.stdout, /Telegram was not set up now/);
  assert.doesNotMatch(r2.stdout, /Finish Telegram/);
});
