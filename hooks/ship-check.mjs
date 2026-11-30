#!/usr/bin/env node
// shufi: UserPromptSubmit hook. An opt-in security reminder at the moment you ship.
//
// OFF unless you turned it on. When it is on and your message says you are about to ship (English
// first: "deploy it", "ship it", "merge the PR", "push to prod", "go live"; Hebrew too: "להעלות
// לאוויר", "תעשה דיפלוי"), it adds ONE short line to
// that turn: offer a quick security check first (the security-check skill, or /security-review),
// and carry on if you say no. Once per session. It never blocks and never runs a check by itself.
//
// On:  an empty file ~/.shufi/security-check.on (the security-check skill creates it when you say
//      "remind me before every deploy" / "תזכיר לי לבדוק אבטחה לפני כל העלאה"), or env JARVIS_SECURITY_CHECK=1.
// Off: delete that file, or env JARVIS_SECURITY_CHECK=0 (wins over the file).
//
// Safe by construction: model-free, no network, no subprocess, fails open (always exit 0). When it
// is off it only checks one env var and one file, before reading the prompt.
// Detection rules: hooks/lib/ship-core.mjs

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

function done() { process.exit(0); }
setTimeout(done, 2500).unref(); // never hang a prompt

const STATE_MAX_AGE_MS = 7 * 24 * 3600 * 1000;

function optedIn() {
  const v = (process.env.JARVIS_SECURITY_CHECK || '').trim().toLowerCase();
  if (v === '0' || v === 'off' || v === 'false') return false;
  if (v === '1' || v === 'on' || v === 'true') return true;
  try { return fs.statSync(path.join(os.homedir(), '.shufi', 'security-check.on')).isFile(); } catch (e) { return false; }
}

function readStdin() {
  return new Promise((resolve) => {
    let data = '';
    const t = setTimeout(() => resolve(data), 1500);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (c) => { data += c; if (data.length > 2e6) { clearTimeout(t); resolve(data); } });
    process.stdin.on('end', () => { clearTimeout(t); resolve(data); });
    process.stdin.on('error', () => { clearTimeout(t); resolve(data); });
  });
}

function stateDir() {
  const uid = typeof process.getuid === 'function' ? process.getuid() : 'u';
  return process.env.JARVIS_STATE_DIR || path.join(os.tmpdir(), 'shufi-' + uid);
}

// Once per session: a marker file per session id. Returns true the first time only.
function firstInSession(sid) {
  const dir = stateDir();
  // no session id (not sent by Claude Code, but by other callers): one reminder per day, not one per week
  const key = String(sid || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || 'nosession-' + new Date().toISOString().slice(0, 10);
  const file = path.join(dir, 'ship-' + key);
  try {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(file, '', { flag: 'wx' });
  } catch (e) {
    return !(e && e.code === 'EEXIST'); // unwritable state dir: still remind, once per prompt is better than never
  }
  try {
    const cutoff = Date.now() - STATE_MAX_AGE_MS;
    for (const n of fs.readdirSync(dir)) {
      if (!n.startsWith('ship-')) continue;
      const p = path.join(dir, n);
      try { if (fs.statSync(p).mtimeMs < cutoff) fs.rmSync(p, { force: true }); } catch (e) { /* skip */ }
    }
  } catch (e) { /* best effort */ }
  return true;
}

async function main() {
  if (!optedIn()) return;
  const { unwrapPrompt } = await import('./lib/correction-core.mjs');
  const { detectShip, asksSecurity, buildShipInstruction } = await import('./lib/ship-core.mjs');
  let input = {};
  try { input = JSON.parse(await readStdin()) || {}; } catch (e) { return; }
  const text = unwrapPrompt(input.prompt);
  if (!text || asksSecurity(text) || !detectShip(text)) return;
  if (!firstInSession(input.session_id)) return;
  const root = process.env.CLAUDE_PLUGIN_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const skillOn = fs.existsSync(path.join(root, 'skills', 'security-check', 'SKILL.md'));
  process.stdout.write(buildShipInstruction({ skillOn }));
}

try { await main(); } catch (e) { /* fail open */ }
done();
