// shufi: work where you already work.
//
// Shufi used to make a new folder (~/Jarvis) and ask people to open it. Most people who use Claude
// already have a folder their projects live in, and often a memory Claude built there. This module
// finds both, so setup can build the memory INSIDE that folder and link what is already known.
//
//   detectWorkspace()      the folder they work in, or null when there is no clear answer
//   hubInside(folder)      where the memory goes in it: <folder>/memory (or shufi-memory if that name is taken)
//   resolveChosen(folder)  the same answer for a folder a person named
//   prepareWorkspace()     marks the hub as "inside a work folder" and keeps it out of that folder's git
//   linkExistingMemory()   lists memories that already exist and adds one line to MEMORY.md
//
// Reads names and paths only. A memory that is part of the person's own repository is never written to: it is
// linked. One that is in no repository is built on, by adding files and index lines. Local, stdlib only.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { findProjects, wanted, workspaceOf, WORKSPACE_MARK } from '../skills/start-here/scripts/projects.mjs';

const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const short = (p, home) => (p.startsWith(home + path.sep) ? '~' + p.slice(home.length) : p);

// Folders everyone has. Projects may sit in them, but they are not "the folder I work in".
const GENERIC = new Set(['שולחן העבודה', 'מסמכים', 'הורדות', 'desktop', 'documents', 'downloads', 'my documents', 'onedrive', 'dropbox', 'google drive', 'icloud drive',
  'pictures', 'movies', 'videos', 'music', 'public', 'applications']);

const isGeneric = (p) => GENERIC.has(path.basename(p).toLowerCase()) || /^onedrive\b/i.test(path.basename(p));

// The nearest repository above (or at) a folder, read from disk so detection never runs git.
function repoOf(dir) {
  for (let d = path.resolve(dir); ; d = path.dirname(d)) {
    if (exists(path.join(d, '.git'))) return d;
    if (d === path.dirname(d)) return null;
  }
}
// A clone of something hosted elsewhere is easy to delete and fetch again, so personal memory does not go there.
function isClone(dir, home) {
  const repo = repoOf(dir);
  if (!repo || !repo.startsWith(home + path.sep)) return false;   // none, or a home folder kept in git (dotfiles)
  if (isFile(path.join(repo, '.git'))) return true;   // a linked worktree or a submodule
  try { return /^\s*\[remote /m.test(fs.readFileSync(path.join(repo, '.git', 'config'), 'utf8')); } catch { return true; }
}

const ownMemory = (dir) => [path.join(dir, 'memory', 'MEMORY.md'), path.join(dir, 'MEMORY.md')].filter(isFile);
const defaultHub = (home) => path.join(home, 'Jarvis');

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const ignored = (dir) => { try { git(dir, 'check-ignore', '-q', dir); return true; } catch { return false; } };

export function hubInside(folder) {
  const dir = path.join(folder, 'memory');
  const other = path.join(folder, 'shufi-memory');
  for (const d of [dir, other]) if (exists(path.join(d, WORKSPACE_MARK))) return d;   // chosen by an earlier run
  if (!exists(dir)) return dir;
  // Their own memory: build on it, unless it is part of a repository. What Shufi writes would then be committed
  // and pushed with their project, so that one is only linked and Shufi keeps its own next to it.
  if (isFile(path.join(dir, 'MEMORY.md'))) return repoOf(folder) && !ignored(dir) ? other : dir;
  try { if (isDir(dir) && fs.readdirSync(dir).filter((n) => n !== '.DS_Store').length === 0) return dir; } catch { /* unreadable: use the other name */ }
  return other;
}

// 1. the one used folder that keeps its own memory, when it is also the one used last or holds most of the
// projects; 2. the folder that holds more than half of the used projects; 3. the only folder they use.
// Anything less clear returns null: never guess.
export function detectWorkspace({ home = os.homedir(), projects } = {}) {
  const hub = defaultHub(home);
  const rows = projects || findProjects({ home, hub });
  const inHome = rows.filter((r) => r.path.startsWith(home + path.sep));
  // A folder that holds several repositories is a work folder even when it is backed up online; a cloned project,
  // whatever is in it, is not.
  const manages = (p) => inHome.filter((r) => r.path.startsWith(p + path.sep)
    && exists(path.join(r.path, '.git'))).length >= 2;
  const usable = (p) => p !== home && p.startsWith(home + path.sep) && wanted(p, home, hub)
    && !isGeneric(p) && (!isClone(p, home) || manages(p));
  const pick = (work, why) => ({ work, hub: hubInside(work), why });

  const holds = new Map();   // folder -> how many used projects are in it (or are it)
  for (const r of inHome) {
    for (let d = r.path; d !== home && d.startsWith(home + path.sep); d = path.dirname(d)) holds.set(d, (holds.get(d) || 0) + 1);
  }
  const most = (p) => holds.get(p) > inHome.length / 2;
  const withMemory = inHome.filter((r) => usable(r.path) && ownMemory(r.path).length);
  if (withMemory.length === 1) {
    const [m] = withMemory;
    if (most(m.path) || inHome.every((r) => r.when <= m.when)) return pick(m.path, 'memory');
  }
  const parents = [...holds].filter(([p, n]) => n >= 2 && most(p) && usable(p)).sort((a, b) => b[1] - a[1] || b[0].length - a[0].length);
  if (parents.length) return pick(parents[0][0], 'projects');
  return inHome.length === 1 && usable(inHome[0].path) ? pick(inHome[0].path, 'only') : null;
}

// A folder a person named: an existing folder with things in it is where they work, so the memory goes
// inside it. A new or empty folder, or one that is only a memory, is used as it is.
const HUB_ENTRY = /^\.|\.md$|^jarvis-config\.json$|^(archive|conventions|daily-notes|ideas|knowledge|learning|projects|raw|reports|research|sessions|staging|wiki)$/;
export function resolveChosen(folder) {
  if (!isDir(folder) || exists(path.join(folder, WORKSPACE_MARK))) return { hub: folder, work: workspaceOf(folder) };
  if (isFile(path.join(folder, 'jarvis-config.json'))) return { hub: folder, work: null };
  let names = [];
  try { names = fs.readdirSync(folder).filter((n) => n !== '.DS_Store'); } catch { return { hub: folder, work: null }; }
  if (names.includes('MEMORY.md') && names.every((n) => HUB_ENTRY.test(n))) return { hub: folder, work: null };
  return names.length ? { hub: hubInside(folder), work: folder } : { hub: folder, work: null };
}

// Is the hub part of somebody else's repository (tracked or trackable there)? Then it gets no repository of its own.
export function insideOtherRepo(hub) {
  try {
    if (fs.realpathSync(git(hub, 'rev-parse', '--show-toplevel')) === fs.realpathSync(hub)) return false;
  } catch { return false; }
  return !ignored(hub);
}

// Mark the hub, and when the work folder is in git, keep the new memory out of it through .git/info/exclude:
// a local file that is never committed. A memory that was already there is left exactly as they had it.
export function prepareWorkspace({ work, hub, hasGit = true }) {
  const isNew = !isFile(path.join(hub, 'MEMORY.md'));
  fs.mkdirSync(hub, { recursive: true });
  const mark = path.join(hub, WORKSPACE_MARK);
  const marked = exists(mark);
  if (!marked) fs.writeFileSync(mark, 'The memory of the folder above. Keep working there as always.\n');
  // Graphify maps every file in the folder, and maps get shared: keep the memory out. In a memory of their own, only the
  // chat summaries. A folder marked by an earlier version does not say whose it was: all of it stays out.
  const skip = path.join(hub, '.graphifyignore');
  if (!exists(skip)) fs.writeFileSync(skip, '# Shufi: personal memory, not part of a Graphify map\n' + (isNew || marked ? '*' : 'staging/\nsessions/') + '\n');
  if (!isNew || !hasGit || !repoOf(work)) return { excluded: false };
  try {
    const top = fs.realpathSync(git(work, 'rev-parse', '--show-toplevel'));
    const file = path.resolve(work, git(work, 'rev-parse', '--git-path', 'info/exclude'));
    const rule = '/' + path.relative(top, fs.realpathSync(hub)).split(path.sep).join('/').replace(/[\\*?[\]!#]/g, '\\$&') + '/';
    let cur = '';
    try { cur = fs.readFileSync(file, 'utf8'); } catch { /* none yet */ }
    if (cur.split(/\r?\n/).includes(rule)) return { excluded: true };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, cur + (cur && !cur.endsWith('\n') ? '\n' : '') + '# Shufi: personal memory, not part of this project\n' + rule + '\n');
    return { excluded: true };
  } catch { return { excluded: false }; }
}

// ---------------------------------------------------------------- memory that is already there
const BEGIN = '<!-- shufi-existing:begin -->';
const END = '<!-- shufi-existing:end -->';
const FILE = 'existing-memory.md';
const clean = (s) => String(s).replace(/[\u0000-\u001f`<>[\]()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

export function existingMemories({ home = os.homedir(), hub, env = process.env } = {}) {
  const projects = findProjects({ home, hub });
  const out = [];
  const add = (name, where, file) => {
    const dir = path.dirname(file);
    if (/[\u0000-\u001f`]/.test(file)) return;   // a path that could add its own lines to the list
    if (path.resolve(dir) === path.resolve(hub) || out.some((x) => x.file === file)) return;
    let notes = 0;
    try { notes = fs.readdirSync(dir).filter((n) => n.endsWith('.md') && n !== 'MEMORY.md').length; } catch { /* count is a nicety */ }
    out.push({ name: clean(name), where, file, notes: path.basename(dir) === 'memory' ? notes : null });
  };
  // Claude Code names each project's folder after its path, with everything but letters and digits as "-".
  const slug = (p) => p.replace(/[^A-Za-z0-9]/g, '-');
  const cfg = (env.CLAUDE_CONFIG_DIR || '').trim() || path.join(home, '.claude');
  const known = new Map(projects.map((p) => [slug(p.path), p]));
  let dirs = [];
  try { dirs = fs.readdirSync(path.join(cfg, 'projects')).sort(); } catch { /* none */ }
  for (const d of dirs) {
    const file = path.join(cfg, 'projects', d, 'memory', 'MEMORY.md');
    if (!isFile(file)) continue;
    const p = known.get(d);
    add(p ? p.name : d === slug(home) ? 'home folder' : d.replace(slug(home) + '-', ''), p ? p.path : null, file);
  }
  const work = workspaceOf(hub);
  const folders = projects.map((p) => p.path);
  if (work && !folders.includes(work)) folders.push(work);
  for (const f of folders) for (const file of ownMemory(f)) add(path.basename(f), f, file);
  return out;
}

// A Graphify map (graphify-out/) in a project they work in. It maps files, it is not a memory of what was decided, so it
// is named next to the memories: use it for its own questions, keep decisions here. Never built, updated or read by Shufi.
export function graphifyMaps({ home = os.homedir(), hub } = {}) {
  const folders = new Set(findProjects({ home, hub }).map((p) => p.path));
  const work = workspaceOf(hub);
  if (work) folders.add(work);
  return [...folders].filter((f) => !/[\u0000-\u001f`]/.test(f) && isFile(path.join(f, 'graphify-out', 'graph.json'))).sort()
    .map((f) => ({ name: clean(path.basename(f)), where: f, lessons: isFile(path.join(f, 'graphify-out', 'reflections', 'LESSONS.md')), answers: isDir(path.join(f, 'graphify-out', 'memory')) }));
}

export function linkExistingMemory(hub, { home = os.homedir(), env = process.env } = {}) {
  const found = existingMemories({ home, hub, env });
  const maps = graphifyMaps({ home, hub });
  const file = path.join(hub, FILE);
  const index = path.join(hub, 'MEMORY.md');
  const has = /^- \[[^\]\n]*\]\(existing-memory\.md\).*$/m;
  if (!isFile(index)) return { found, maps, status: 'none' };
  if (!found.length && !maps.length) {   // what was linked is gone: take the pointer out of the index
    const old = isFile(file) ? fs.readFileSync(file, 'utf8') : '';
    const a = old.indexOf(BEGIN); const b = old.indexOf(END);
    if (a >= 0 && b > a) {
      fs.writeFileSync(file, old.slice(0, a) + BEGIN + '\nNothing is linked now.\n' + old.slice(b));
      const mem = fs.readFileSync(index, 'utf8');
      fs.writeFileSync(index, mem.replace(new RegExp(has.source + '\\n?', 'm'), ''));
    }
    return { found, maps, status: 'none' };
  }
  const block = [BEGIN,
    'Memory that was here before Shufi. It stays where it is and stays in use: read the matching file before',
    'work on that project, update it there, and never copy it here. Facts that matter everywhere go in MEMORY.md.', '',
    ...found.map((m) => `- **${m.name}**${m.where ? ` (${clean(short(m.where, home))})` : ''}: \`${short(m.file, home)}\`${m.notes ? `, ${m.notes} notes` : ''}`),
    ...(maps.length ? ['', 'Graphify maps of project files. They stay as they are. For how files connect, use the map the way that project\'s CLAUDE.md',
      'or the graphify skill says. For what was decided or preferred, use the memory. If the map finds nothing, search the files.', '',
      ...maps.map((m) => `- **${m.name}**: \`${short(m.where, home)}/graphify-out\`${m.lessons ? ', lessons in `reflections/LESSONS.md`' : ''}${m.answers ? ', saved answers in `memory/`' : ''}`)] : []),
    END].join('\n');
  let cur = '# Memory that already exists\n\n' + block + '\n';
  if (exists(file)) {
    const old = fs.readFileSync(file, 'utf8');
    const a = old.indexOf(BEGIN); const b = old.indexOf(END);
    if (a < 0 || b < a) return { found, maps, status: 'skipped' };   // their own file of that name
    cur = old.slice(0, a) + block + old.slice(b + END.length);
  }
  const names = [...new Set([...found, ...maps].map((m) => m.name))];
  const line = `- [Memory that already exists](${FILE}) - ${found.length ? 'what Claude already learned' : 'the Graphify map of the files'}${found.length && maps.length ? ' and Graphify maps' : ''} in ${names.slice(0, 8).join(', ')}${names.length > 8 ? ` and ${names.length - 8} more` : ''}; ${found.length ? 'read it before work on them' : 'open this note to see how to use it'}`;
  const mem = fs.readFileSync(index, 'utf8');
  const head = /^## Project[^\S\n]*$/m.exec(mem);
  const next = has.test(mem) ? mem.replace(has, () => line)
    : head ? mem.slice(0, head.index + head[0].length) + '\n' + line + mem.slice(head.index + head[0].length)
      : mem.replace(/\s*$/, '\n') + '\n## Project\n' + line + '\n';
  let changed = false;
  if (!exists(file) || fs.readFileSync(file, 'utf8') !== cur) { fs.writeFileSync(file, cur); changed = true; }
  if (next !== mem) { fs.writeFileSync(index, next); changed = true; }
  return { found, maps, status: changed ? 'linked' : 'unchanged' };
}
