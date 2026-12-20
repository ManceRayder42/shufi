// Windows support: install.ps1, Install Shufi.cmd, the Git Bash paths of bin/shufi and bin/shufi-node,
// and the WSL guard. Runs on any OS (the Windows-only behaviour is exercised for real by
// .github/workflows/windows.yml on a Windows runner).
//
//   node --test test/windows.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const win = process.platform === 'win32';
const tmp = () => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'shufi-w-'));
const SYS_PATH = ['/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(':');
const run = (args, env) => spawnSync('sh', args, { encoding: 'utf8', env, timeout: 60000 });

test('install.ps1: ASCII only (Windows PowerShell 5.1 reads a BOM-less file as ANSI) and the steps in order', () => {
  const ps = read('install.ps1');
  assert.ok(!/[^\x09\x0a\x0d\x20-\x7e]/.test(ps), 'install.ps1 has a non-ASCII character');
  const git = ps.indexOf('# 1. Git for Windows');
  const claude = ps.indexOf('# 2. Claude Code');
  const launcher = ps.indexOf('# 3. The launcher');
  assert.ok(git > 0 && git < claude && claude < launcher, 'Git, then Claude Code, then the launcher');
  assert.match(ps, /irm https:\/\/claude\.ai\/install\.ps1 \| iex/, "Anthropic's official Windows installer");
  assert.match(ps, /'Git\.Git'/, 'Git for Windows through winget');
  assert.match(ps, /CLAUDE_CODE_GIT_BASH_PATH/);
  assert.ok(!/\s&&\s/.test(ps.replace(/^#.*$/gm, '')), 'no && (not valid in Windows PowerShell 5.1)');
});

test('Install Shufi.cmd: CRLF line endings, runs install.ps1 with -ExecutionPolicy Bypass, keeps the window open', () => {
  const raw = fs.readFileSync(path.join(ROOT, 'Install Shufi.cmd'), 'utf8');
  assert.ok(raw.split('\n').slice(0, -1).every((l) => l.endsWith('\r')), 'every line ends in CRLF');
  assert.match(raw, /-ExecutionPolicy Bypass -File "%~dp0install\.ps1"/);
  assert.match(raw, /install\.ps1 \| iex/);
  assert.match(raw, /^pause\r$/m);
});

test('.gitattributes: text files are checked out with LF on Windows too (shell scripts break with CRLF)', () => {
  const ga = read('.gitattributes');
  assert.match(ga, /^\* text=auto eol=lf$/m);
  assert.match(ga, /^\*\.cmd text eol=crlf$/m);
  const r = spawnSync('git', ['check-attr', 'eol', '--', 'bin/shufi', 'bin/shufi-node', 'hooks/session-start.mjs', 'Install Shufi.cmd'], { cwd: ROOT, encoding: 'utf8' });
  if (r.status !== 0) return; // not a git checkout (a downloaded copy): the file above is the check
  assert.match(r.stdout, /bin\/shufi: eol: lf/);
  assert.match(r.stdout, /bin\/shufi-node: eol: lf/);
  assert.match(r.stdout, /Install Shufi\.cmd: eol: crlf/);
});

test('launcher: the pinned Windows Node.js zips carry the SHA-256 values of nodejs.org/dist/v26.13.1/SHASUMS256.txt', () => {
  const s = read('bin/shufi');
  assert.match(s, /node-v26\.13\.1-win-x64\.zip\) +echo e2edda75bfb089654705cf65a13b58933bfd5f57148e8ebda916f58a2474f1f7/);
  assert.match(s, /node-v26\.13\.1-win-arm64\.zip\) +echo 181ebe431b90787113a9e4fc80d38ce86d37888a353a0386de44d2872e48cb97/);
  assert.match(s, /MINGW\* \| MSYS\* \| CYGWIN\*\) P_OS=win/);
});

test('no message tells a Windows user to use WSL any more', () => {
  for (const f of ['bin/shufi', 'install.sh', 'docs/onboarding.md', 'README.md']) {
    assert.ok(!/(use|can use) WSL|on Windows, WSL|Windows use WSL/i.test(read(f)), f);
  }
});

test('WSL: `shufi start` stops with exit 7 and the PowerShell line, before installing anything', { skip: win }, () => {
  const home = tmp();
  const r = run([path.join(ROOT, 'bin', 'shufi'), 'start'], { PATH: SYS_PATH, HOME: home, SHUFI_TTY: 'none', WSL_DISTRO_NAME: 'Ubuntu' });
  assert.equal(r.status, 7, r.stderr);
  assert.match(r.stderr, /This is WSL/);
  assert.match(r.stderr, /irm https:\/\/raw\.githubusercontent\.com\/ManceRayder42\/shufi\/master\/install\.ps1 \| iex/);
  assert.ok(!fs.existsSync(path.join(home, '.shufi')), 'nothing was written');
});

test('WSL: SHUFI_ALLOW_WSL=1 goes on as on Linux (here: to the Claude Code step)', { skip: win }, () => {
  const home = tmp();
  const env = { PATH: path.dirname(process.execPath) + ':' + SYS_PATH, HOME: home, SHUFI_TTY: 'none', WSL_DISTRO_NAME: 'Ubuntu', SHUFI_ALLOW_WSL: '1', SHUFI_SKIP_CLAUDE_INSTALL: '1' };
  const r = run([path.join(ROOT, 'bin', 'shufi'), 'start'], env);
  assert.equal(r.status, 5, r.stderr);
  assert.doesNotMatch(r.stderr, /This is WSL/);
});

test('WSL: install.sh stops with exit 7 and the PowerShell line, and writes no launcher', { skip: win }, () => {
  const home = tmp();
  const r = run([path.join(ROOT, 'install.sh'), '--no-start'], { PATH: SYS_PATH, HOME: home, SHELL: '/bin/sh', WSL_DISTRO_NAME: 'Ubuntu' });
  assert.equal(r.status, 7, r.stderr);
  assert.match(r.stderr, /install\.ps1 \| iex/);
  assert.ok(!fs.existsSync(path.join(home, '.local', 'bin', 'shufi')));
  const he = run([path.join(ROOT, 'install.sh'), '--no-start'], { PATH: SYS_PATH, HOME: home, SHELL: '/bin/sh', WSL_DISTRO_NAME: 'Ubuntu', SHUFI_LANG: 'he' });
  assert.equal(he.status, 7);
  assert.match(he.stderr, /PowerShell/);
});

test('shim: finds the private Node.js at node-v*/node.exe (the Windows zip layout)', { skip: win }, () => {
  const home = tmp();
  const exe = path.join(home, '.shufi', 'runtime', 'node-v26.13.1', 'node.exe');
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  fs.writeFileSync(exe, '#!/bin/sh\ncase "$1" in -v) echo v26.13.1;; *) echo "win-node $*";; esac\n', { mode: 0o755 });
  const r = run([path.join(ROOT, 'bin', 'shufi-node'), 'x.mjs'], { PATH: SYS_PATH, HOME: home });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /win-node x\.mjs/);
});

test('WSL: SHUFI_ALLOW_WSL=1 is remembered, so a later start is not stopped again', { skip: win }, () => {
  const home = tmp();
  const env = { PATH: path.dirname(process.execPath) + ':' + SYS_PATH, HOME: home, SHUFI_TTY: 'none', WSL_DISTRO_NAME: 'Ubuntu', SHUFI_SKIP_CLAUDE_INSTALL: '1' };
  assert.equal(run([path.join(ROOT, 'bin', 'shufi'), 'start'], { ...env, SHUFI_ALLOW_WSL: '1' }).status, 5);
  assert.ok(fs.existsSync(path.join(home, '.shufi', '.allow-wsl')));
  assert.equal(run([path.join(ROOT, 'bin', 'shufi'), 'start'], env).status, 5, 'not 7 the second time');
});

test('install.ps1: shufi.cmd for PowerShell and CMD, a sign-in check that cannot throw, and the plugin version moved on', () => {
  const ps = read('install.ps1');
  assert.match(ps, /function Write-ShufiCmd/);
  assert.match(ps, /%~dp0shufi" %\*/);
  assert.match(ps, /function Get-LoginState[\s\S]*?ErrorActionPreference = 'Continue'/);
  const v = JSON.parse(read('.claude-plugin/plugin.json')).version;
  assert.notEqual(v, '0.7.0', 'a pinned plugin version keeps existing installs on the old files');
  assert.equal(JSON.parse(read('.claude-plugin/marketplace.json')).plugins[0].version, v);
});
