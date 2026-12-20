// Shufi from the Claude desktop app, with no Claude Code CLI installed: the app's own Claude Code
// (CLAUDE_CODE_EXECPATH inside a session, or the app's copy on disk) is used and nothing is installed.
//
//   node --test test/desktop-claude.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findClaude, desktopClaude } from '../setup/claude-bin.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'shufi-d-'));
const put = (f, body = '#!/bin/sh\n', mode = 0o755) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, body, { mode }); return f; };
const noPath = () => null;
const macApp = (home, v, id = 'abc') => path.join(home, 'Library', 'Application Support', 'Claude', 'claude-code', v, id, 'claude.app', 'Contents', 'MacOS', 'claude');

test('findClaude: the session\'s own Claude Code first, marked "desktop" inside the Claude app', () => {
  const home = tmp();
  const exe = put(path.join(home, 'app', 'claude'));
  const local = put(path.join(home, '.local', 'bin', 'claude'));
  assert.deepEqual(findClaude({ env: { CLAUDE_CODE_EXECPATH: exe, CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' }, home, platform: 'darwin', pathLookup: noPath }), { bin: exe, source: 'desktop' });
  assert.deepEqual(findClaude({ env: { CLAUDE_CODE_EXECPATH: exe, CLAUDE_CODE_ENTRYPOINT: 'cli' }, home, platform: 'darwin', pathLookup: noPath }), { bin: exe, source: 'session' });
  assert.deepEqual(findClaude({ env: { SHUFI_CLAUDE_BIN: local, CLAUDE_CODE_EXECPATH: exe }, home, platform: 'darwin', pathLookup: noPath }).bin, local);
  assert.equal(findClaude({ env: { CLAUDE_CODE_EXECPATH: path.join(home, 'gone') }, home, platform: 'darwin', pathLookup: noPath }).bin, local, 'a stale path is skipped');
});

test('findClaude: PATH, then ~/.local/bin, then the app\'s own copy (newest version), else null', () => {
  const home = tmp();
  assert.equal(findClaude({ env: {}, home, platform: 'darwin', pathLookup: noPath }), null);
  put(macApp(home, '2.1.99'));
  const newest = put(macApp(home, '2.1.353', 'f00'));
  assert.deepEqual(findClaude({ env: {}, home, platform: 'darwin', pathLookup: noPath }), { bin: newest, source: 'desktop' });
  const local = put(path.join(home, '.local', 'bin', 'claude'));
  assert.equal(findClaude({ env: {}, home, platform: 'darwin', pathLookup: noPath }).bin, local);
  assert.deepEqual(findClaude({ env: {}, home, platform: 'darwin', pathLookup: () => '/usr/bin/claude' }), { bin: '/usr/bin/claude', source: 'path' });
});

test('desktopClaude: the Windows layout under %APPDATA%\\Claude\\claude-code', () => {
  const home = tmp();
  const appdata = path.join(home, 'Roaming');
  put(path.join(appdata, 'Claude', 'claude-code', '2.1.300', 'claude.exe'));
  const b = put(path.join(appdata, 'Claude', 'claude-code', '2.1.353', 'x1', 'claude.exe'));
  assert.equal(desktopClaude({ home, platform: 'win32', env: { APPDATA: appdata } }), b);
  assert.equal(desktopClaude({ home, platform: 'linux', env: {} }), null);
});

// A stand-in for the app's Claude Code: signed in, no plugins.
const FAKE = `#!/bin/sh
case "$1 $2" in
  "--version "*) echo "2.1.353 (Claude Code)";;
  "auth status") echo '{"loggedIn": true}';;
  "plugin list") echo '[]';;
  *) echo "fake-claude $*" >&2;;
esac
`;
const SYS = path.dirname(process.execPath) + ':/usr/bin:/bin:/usr/sbin:/sbin';

test('launcher: with only the Claude app (no claude command), doctor uses the app\'s copy and installs nothing', { skip: process.platform !== 'darwin' }, () => {
  const home = tmp();
  const app = put(macApp(home, '2.1.353'), FAKE);
  const r = spawnSync('sh', [path.join(ROOT, 'bin', 'shufi'), 'doctor'], { encoding: 'utf8', env: { PATH: SYS, HOME: home, SHUFI_TTY: 'none', SHUFI_LANG: 'en' } });
  assert.match(r.stdout, new RegExp('claude +2\\.1\\.353 \\(Claude Code\\) \\(' + app.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\)'));
  assert.match(r.stdout, /login +signed in/);
  assert.ok(!fs.existsSync(path.join(home, '.local', 'bin', 'claude')), 'no CLI was installed');
});

test('launcher: inside a Claude app session CLAUDE_CODE_EXECPATH is used, and start never runs Anthropic\'s installer', () => {
  const home = tmp();
  const app = put(path.join(home, 'ClaudeApp', 'claude'), FAKE);
  const env = { PATH: SYS, HOME: home, SHUFI_TTY: 'none', SHUFI_LANG: 'en', CLAUDE_CODE_EXECPATH: app, SHUFI_SKIP_CLAUDE_INSTALL: '1' };
  const r = spawnSync('sh', [path.join(ROOT, 'bin', 'shufi'), 'start', '--no-open'], { encoding: 'utf8', env, timeout: 60000 });
  assert.doesNotMatch(r.stderr, /Claude Code is not installed|SHUFI_SKIP_CLAUDE_INSTALL/, r.stderr);
  assert.match(r.stderr, /fake-claude plugin marketplace add/, 'the plugin goes in through the app\'s Claude Code');
});
