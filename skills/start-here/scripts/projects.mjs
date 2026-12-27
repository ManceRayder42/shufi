#!/usr/bin/env node
// shufi: start-here. Find the projects this person already works on, write an index into their own
// memory folder, and create new project folders. Node stdlib only, local only, never reads project
// files, never edits a project, never overwrites a file.
//
//   node projects.mjs [--hub <dir>] [--dry-run]       build or refresh projects/index.md
//   node projects.mjs --new "<name>" [--hub <dir>]    create projects/<name>/CLAUDE.md and list it
//
// Sources, both on this computer: the "projects" list in ~/.claude.json (folders Claude Code has
// worked in) and the "cwd" of the newest session file under ~/.claude/projects/<folder>/.
// Always exits 0 unless the usage is wrong: a helper that throws is worse than a plain message.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const BEGIN = '<!-- shufi-projects:begin -->';
const END = '<!-- shufi-projects:end -->';
const MAX = 60;

// Written by setup when the memory sits inside the folder the person already works in (<work>/memory).
export const WORKSPACE_MARK = '.shufi-workspace';

const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const expand = (p, home) => (p === '~' ? home : p.startsWith('~/') ? path.join(home, p.slice(2)) : p);

// Same order as the session-start hook: JARVIS_HUB, then ~/.jarvis-hub-path, then ~/Jarvis
// (an older ~/jarvis-hub that is already there stays the hub).
export function pickHub({ flag, env = process.env, home = os.homedir() } = {}) {
  if (flag) return path.resolve(expand(flag, home));
  const e = (env.JARVIS_HUB || '').trim();
  if (e) return expand(e, home);
  try { const p = fs.readFileSync(path.join(home, '.jarvis-hub-path'), 'utf8').trim(); if (p) return expand(p, home); } catch { /* none */ }
  const legacy = path.join(home, 'jarvis-hub'); const fresh = path.join(home, 'Jarvis');
  return exists(legacy) && !exists(fresh) ? legacy : fresh;
}

// The work folder around this memory, or null when the memory is a folder of its own.
export const workspaceOf = (hub) => (exists(path.join(hub, WORKSPACE_MARK)) ? path.dirname(path.resolve(hub)) : null);

const SYSTEM = /^\/(tmp|private|var|usr|opt|etc|bin|sbin|System|Library|Applications)(\/|$)/;
const NOISE = /(^|\/)(node_modules|\.[^/]+|Library)(\/|$)/;
export function wanted(p, home, hub) {
  if (!p || !path.isAbsolute(p) || p === '/' || p === home || p === hub || p.startsWith(hub + path.sep)) return false;
  const inHome = p.startsWith(home + path.sep);
  if (inHome ? NOISE.test(p.slice(home.length + 1)) : (SYSTEM.test(p) || NOISE.test(p))) return false;
  return isDir(p);
}

export function findProjects({ home = os.homedir(), hub }) {
  const found = new Map(); // path -> last used (ms)
  const note = (p, t) => { if (p) found.set(p, Math.max(found.get(p) || 0, t || 0)); };
  try {
    const j = JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8'));
    for (const p of Object.keys(j.projects || {})) note(p, 0);
  } catch { /* no file yet */ }
  const root = path.join(home, '.claude', 'projects');
  let dirs = [];
  try { dirs = fs.readdirSync(root); } catch { /* none */ }
  for (const d of dirs) {
    const dir = path.join(root, d);
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })); } catch { continue; }
    if (!files.length) continue;
    files.sort((a, b) => b.t - a.t);
    try {
      const head = fs.readFileSync(path.join(dir, files[0].f), 'utf8').slice(0, 20000).split('\n');
      for (const line of head) { if (!line.includes('"cwd"')) continue; try { const c = JSON.parse(line).cwd; if (c) { note(c, files[0].t); break; } } catch { /* partial line */ } }
    } catch { /* unreadable: skip */ }
  }
  // folders from ~/.claude.json have no time: use the folder's own modified time
  const rows = [];
  for (const [p, t] of found) {
    if (!wanted(p, home, hub)) continue;
    let when = t; if (!when) { try { when = fs.statSync(p).mtimeMs; } catch { when = 0; } }
    rows.push({ path: p, name: path.basename(p), when, claude: exists(path.join(p, 'CLAUDE.md')) });
  }
  rows.sort((a, b) => b.when - a.when);
  return rows.slice(0, MAX);
}

const day = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : 'unknown');
const short = (p, home) => (p.startsWith(home + path.sep) ? '~' + p.slice(home.length) : p);

export function renderBlock(rows, home) {
  const lines = [BEGIN, `_Refreshed ${day(Date.now())}. Folders Claude Code has worked in on this computer, newest first. Edit freely below the block; this block is rewritten._`, ''];
  if (!rows.length) lines.push('(none found yet)');
  for (const r of rows) lines.push(`- **${r.name}**: ${short(r.path, home)} (last used ${day(r.when)}${r.claude ? ', has a CLAUDE.md' : ''})`);
  lines.push(END);
  return lines.join('\n');
}

function writeIndex(hub, block) {
  const f = path.join(hub, 'projects', 'index.md');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  let cur = exists(f) ? fs.readFileSync(f, 'utf8') : '# Projects\n\nCreated here with "new project <name>" are listed under **Created here**. Add your own notes anywhere outside the block.\n\n';
  const a = cur.indexOf(BEGIN); const b = cur.indexOf(END);
  if (a >= 0 && b > a) cur = cur.slice(0, a) + block + cur.slice(b + END.length); else cur = cur.replace(/\s*$/, '\n\n') + block + '\n';
  fs.writeFileSync(f, cur);
  return f;
}

// One index line in MEMORY.md under "## Project", only when no line already points at the index.
function indexLine(hub) {
  const f = path.join(hub, 'MEMORY.md');
  if (!exists(f)) return 'no MEMORY.md; skipped';
  const s = fs.readFileSync(f, 'utf8');
  if (s.includes('projects/index.md')) return 'already listed';
  const line = '- [Projects](projects/index.md) - the projects this person works on and where they live';
  const m = /^## Project\s*$/m.exec(s);
  const out = m ? s.slice(0, m.index + m[0].length) + '\n' + line + s.slice(m.index + m[0].length) : s.replace(/\s*$/, '\n') + '\n## Project\n' + line + '\n';
  fs.writeFileSync(f, out);
  return 'added to MEMORY.md';
}

export function slugify(name) {
  return String(name).normalize('NFC').trim().replace(/[\\/:*?"<>|\0]/g, '').replace(/\s+/g, '-').replace(/^\.+/, '').slice(0, 60);
}

export function newProject(hub, name, home = os.homedir()) {
  const slug = slugify(name);
  if (!slug) throw new Error('give the project a name');
  // Their own work folder is where projects go; only a memory folder of its own keeps them in projects/.
  const work = workspaceOf(hub);
  const dir = work ? path.join(work, slug) : path.join(hub, 'projects', slug);
  if (exists(dir)) return { created: false, dir, slug };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), `# ${name.trim()}\n\nWhat this project is for: (not written yet)\n\nNotes for Claude: read this file first when working in this folder.\n`);
  const f = path.join(hub, 'projects', 'index.md');
  let cur = exists(f) ? fs.readFileSync(f, 'utf8') : '# Projects\n\n';
  const entry = `- **${slug}**: ${short(dir, home)} (created ${day(Date.now())})`;
  if (!/^## Created here\s*$/m.test(cur)) cur = cur.replace(/\s*$/, '\n\n') + '## Created here\n';
  cur = cur.replace(/\s*$/, '\n') + entry + '\n';
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, cur);
  indexLine(hub);
  return { created: true, dir, slug };
}

// Memory Claude already built in these projects: list it and link it (setup/workspace.mjs), never copy it.
async function linkExisting(hub, home) {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'setup', 'workspace.mjs');
  if (!exists(file)) return null;
  try { return (await import(pathToFileURL(file).href)).linkExistingMemory(hub, { home }); } catch (e) { console.error('existing memory: ' + e.message); return null; }
}

// Keep START-HERE.md current. It lives in the plugin, so a copy of this skill on its own goes without it.
async function refreshGuide(hub, home) {
  const file = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'setup', 'guide.mjs');
  if (!exists(file)) return;
  try { (await import(pathToFileURL(file).href)).writeGuide(hub, { home }); } catch (e) { console.error('start-here page: ' + e.message); }
}

async function main(argv) {
  const get = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
  const home = os.homedir();
  const hub = pickHub({ flag: get('--hub') });
  if (!isDir(hub)) { console.log(`Memory folder not found (${short(hub, home)}). Run the setup first: say "set up memory".`); return 0; }
  if (argv.includes('--new')) {
    const name = get('--new');
    if (!name) { console.error('usage: projects.mjs --new "<name>"'); return 2; }
    const r = newProject(hub, name, home);
    await refreshGuide(hub, home);
    console.log(r.created ? `Created ${short(r.dir, home)}` : `Already there, left as is: ${short(r.dir, home)}`);
    return 0;
  }
  const rows = findProjects({ home, hub });
  if (argv.includes('--dry-run')) { console.log(`Would list ${rows.length} project(s).`); rows.slice(0, 10).forEach((r) => console.log(`  ${r.name}  ${short(r.path, home)}`)); return 0; }
  writeIndex(hub, renderBlock(rows, home));
  const li = indexLine(hub);
  const linked = await linkExisting(hub, home);
  await refreshGuide(hub, home);
  fs.writeFileSync(path.join(hub, '.start-here-done'), day(Date.now()) + '\n');
  console.log(`Found ${rows.length} project(s). Index: ${short(path.join(hub, 'projects', 'index.md'), home)} (${li}).`);
  rows.slice(0, 5).forEach((r) => console.log(`  ${r.name}  ${short(r.path, home)}  last used ${day(r.when)}`));
  if (linked && linked.found.length) console.log(`Memory that already existed, linked and left in place: ${linked.found.length} (${short(path.join(hub, 'existing-memory.md'), home)}).`);
  if (workspaceOf(hub)) console.log(`They work in ${short(workspaceOf(hub), home)}: keep working there as always.`);
  return 0;
}

// Not `await main()`: the setup modules it loads import this file, and a top-level await would lock the two together.
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main(process.argv.slice(2)).then((c) => { process.exitCode = c; });
