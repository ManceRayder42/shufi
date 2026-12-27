// shufi session-recall: shared helpers (hub resolution, opt-in check,
// secret redaction, transcript parsing). No dependencies.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function expandHome(p) {
  if (!p) return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return p;
}

// JARVIS_HUB -> ~/.jarvis-hub-path -> null (same order as the rest of the plugin).
export function resolveHub() {
  const fromEnv = process.env.JARVIS_HUB;
  if (fromEnv && fromEnv.trim()) return expandHome(fromEnv.trim());
  try {
    const pointer = path.join(os.homedir(), '.jarvis-hub-path');
    if (fs.lstatSync(pointer).isFile()) {
      const raw = fs.readFileSync(pointer, 'utf8').trim();
      if (raw) return expandHome(raw);
    }
  } catch (e) { /* not configured */ }
  return null;
}

// Opt-in: JARVIS_SESSION_RECALL=1 turns it on, =0 forces it off; otherwise a
// flag file <hub>/.session-recall turns it on.
export function isOptedIn(hub) {
  const env = (process.env.JARVIS_SESSION_RECALL || '').trim();
  if (env === '0' || env.toLowerCase() === 'false') return false;
  if (env === '1' || env.toLowerCase() === 'true') return true;
  try {
    return fs.lstatSync(path.join(hub, '.session-recall')).isFile();
  } catch (e) {
    return false;
  }
}

export function stagingDir(hub) {
  return path.join(hub, 'staging', 'session-notes');
}

// Bookkeeping of the automatic summary, one small file per session: <hub>/staging/.recall/<session>.json
export function stateDir(hub) {
  return path.join(hub, 'staging', '.recall');
}

export function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { return {}; }
}

export function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(value) + '\n');
  fs.renameSync(tmp, file);
}

// A session that ran inside the hub itself (memory upkeep, setup) is never summarized.
export function insideHub(hub, cwd) {
  if (!cwd) return false;
  const rel = path.relative(path.resolve(hub), path.resolve(String(cwd)));
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel));
}

export function claudeProjectsDir() {
  const base = process.env.CLAUDE_CONFIG_DIR ? expandHome(process.env.CLAUDE_CONFIG_DIR) : path.join(os.homedir(), '.claude');
  return path.join(base, 'projects');
}

// Claude Code names a project's transcript folder after its cwd with every
// non-alphanumeric character replaced by "-".
export function projectDirFor(cwd) {
  return path.join(claudeProjectsDir(), String(cwd).replace(/[^A-Za-z0-9]/g, '-'));
}

// Session ids are used in file names: keep only safe characters.
export function safeId(s) {
  return String(s || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
}

// Key shapes live in hooks/lib/secrets.mjs, shared with the memory checker. ./vendor/ holds a byte-identical
// copy so this skill still loads when its folder is copied on its own (Cursor installs). redact() also
// removes hidden characters first, so a key split by a zero-width space is still caught.
export { redact } from './vendor/secrets.mjs';

export function clip(text, n) {
  const t = String(text).trim();
  return t.length <= n ? t : t.slice(0, n - 1) + '…';
}

export function blocks(content) {
  if (typeof content === 'string') return [{ type: 'text', text: content }];
  return Array.isArray(content) ? content.filter((b) => b && typeof b === 'object') : [];
}

export function isNoise(text) {
  const t = String(text).trimStart();
  return !t || ['<system-reminder>', '<task-notification>', '<command-name>', '<local-command', 'Caveat:', '[Request interrupted']
    .some((p) => t.startsWith(p));
}

// Rows typed as "user" that no person wrote: a compaction summary, hook and image notes, messages from
// background tasks and other sessions. A Telegram or other channel message is a person's.
export function isSyntheticUser(row) {
  const kind = row.origin && typeof row.origin === 'object' ? row.origin.kind : row.origin;
  if (kind === 'channel') return false;
  return Boolean(row.isCompactSummary || row.isMeta) || ['task-notification', 'peer', 'auto-continuation'].includes(kind);
}

// Yield parsed JSON rows from a .jsonl file, skipping unparsable lines.
export function* readJsonl(file) {
  const data = fs.readFileSync(file, 'utf8');
  for (const line of data.split('\n')) {
    if (!line) continue;
    try { yield JSON.parse(line); } catch (e) { /* skip */ }
  }
}
