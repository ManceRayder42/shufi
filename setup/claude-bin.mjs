// setup/claude-bin.mjs -- which Claude Code program to run, without asking anyone to install one.
//
// The Claude desktop app carries its own Claude Code and does not put a `claude` command on the PATH.
// Inside a Claude app session (a hook, a /shufi-setup run, the setup server started from one) Claude Code
// says where it is in CLAUDE_CODE_EXECPATH. That program is a full Claude Code: `plugin`, `mcp`, `auth`
// and `-p` work with the same ~/.claude settings and the same sign-in as the app. So the order is:
//   1. SHUFI_CLAUDE_BIN    set by bin/shufi for the server it starts (the one it already found)
//   2. CLAUDE_CODE_EXECPATH  the Claude Code that is running this session (the desktop app's own, or the CLI)
//   3. `claude` on the PATH  a separately installed Claude Code CLI
//   4. ~/.local/bin/claude(.exe)  where Anthropic's installer puts it
//   5. the desktop app's own copy, newest version first:
//        macOS    ~/Library/Application Support/Claude/claude-code/<version>/<id>/claude.app/Contents/MacOS/claude
//        Windows  %APPDATA%\Claude\claude-code\<version>\[<id>\]claude.exe
// Returns { bin, source } or null. Nothing here installs anything.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const dirs = (p) => { try { return fs.readdirSync(p, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch { return []; } };
const verKey = (v) => String(v).split(/[.-]/).map((x) => (/^\d+$/.test(x) ? x.padStart(8, '0') : x)).join('.');

function onPath(platform) {
  try {
    const out = execFileSync(platform === 'win32' ? 'where' : 'which', ['claude'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
    const lines = out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    // on Windows a claude.cmd (an npm install) cannot be started without a shell; prefer the .exe
    return (platform === 'win32' ? lines.find((l) => /\.exe$/i.test(l)) : lines[0]) || null;
  } catch { return null; }
}

// The desktop app's own Claude Code, newest version first.
export function desktopClaude({ home = os.homedir(), platform = process.platform, env = process.env } = {}) {
  let base, inner;
  if (platform === 'darwin') {
    base = path.join(home, 'Library', 'Application Support', 'Claude', 'claude-code');
    inner = (d) => [path.join(d, 'claude.app', 'Contents', 'MacOS', 'claude'), path.join(d, 'claude')];
  } else if (platform === 'win32') {
    base = path.join(env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Claude', 'claude-code');
    inner = (d) => [path.join(d, 'claude.exe')];
  } else {
    return null;
  }
  const versions = dirs(base).filter((v) => /^\d+\.\d+/.test(v)).sort((a, b) => (verKey(a) < verKey(b) ? 1 : -1));
  for (const v of versions) {
    const vdir = path.join(base, v);
    for (const d of [vdir, ...dirs(vdir).map((x) => path.join(vdir, x))]) {
      const hit = inner(d).find(isFile);
      if (hit) return hit;
    }
  }
  return null;
}

export function findClaude({ env = process.env, home = os.homedir(), platform = process.platform, pathLookup = onPath } = {}) {
  if (env.SHUFI_CLAUDE_BIN && isFile(env.SHUFI_CLAUDE_BIN)) return { bin: env.SHUFI_CLAUDE_BIN, source: 'shufi' };
  if (env.CLAUDE_CODE_EXECPATH && isFile(env.CLAUDE_CODE_EXECPATH)) {
    return { bin: env.CLAUDE_CODE_EXECPATH, source: env.CLAUDE_CODE_ENTRYPOINT === 'claude-desktop' ? 'desktop' : 'session' };
  }
  const p = pathLookup(platform);
  if (p) return { bin: p, source: 'path' };
  for (const f of platform === 'win32' ? ['claude.exe'] : ['claude']) {
    const local = path.join(home, '.local', 'bin', f);
    if (isFile(local)) return { bin: local, source: 'local' };
  }
  const d = desktopClaude({ home, platform, env });
  if (d) return { bin: d, source: 'desktop' };
  return null;
}
