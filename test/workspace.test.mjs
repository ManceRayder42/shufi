// Work where you already work: the memory is built inside the person's own folder, and memory that is
// already there is linked, never touched. Real subprocesses, throwaway HOME.
//   node --test test/workspace.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { detectWorkspace, hubInside, resolveChosen, existingMemories } from '../setup/workspace.mjs';
import { buildInstruction } from '../hooks/lib/correction-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const write = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); };
const read = (p) => fs.readFileSync(p, 'utf8');
const slug = (p) => p.replace(/[^A-Za-z0-9]/g, '-');
const env = (home, x = {}) => ({ PATH: path.dirname(process.execPath) + ':/usr/bin:/bin', HOME: home, JARVIS_NO_OPEN: '1', SHUFI_TTY: 'none', GIT_CONFIG_NOSYSTEM: '1', ...x });
const node = (home, script, args = [], opt = {}) => spawnSync(process.execPath, [path.join(ROOT, script), ...args], { encoding: 'utf8', timeout: 60000, env: env(home), ...opt });
const git = (home, dir, ...a) => { const r = spawnSync('git', ['-C', dir, ...a], { encoding: 'utf8', env: env(home) }); return r.stdout.trim(); };

// A computer where Claude Code has worked in `folders` (relative to home).
function computer(...folders) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-ws-')));
  for (const f of folders) use(home, f);
  return home;
}
function use(home, f) {
  const p = path.join(home, f);
  fs.mkdirSync(p, { recursive: true });
  write(path.join(home, '.claude', 'projects', slug(p), 's.jsonl'), JSON.stringify({ type: 'user', cwd: p }) + '\n');
  return p;
}
function claudeMemory(home, f, text = '# Memory\n- [Sunday count](count.md) - count on Sunday\n') {
  const dir = path.join(home, '.claude', 'projects', slug(path.join(home, f)), 'memory');
  write(path.join(dir, 'MEMORY.md'), text);
  write(path.join(dir, 'count.md'), 'Count on Sunday.\n');
  return dir;
}
const hash = (dir) => { const h = crypto.createHash('sha1'); for (const f of fs.readdirSync(dir, { recursive: true }).map(String).sort()) { const p = path.join(dir, f); h.update(f); if (fs.statSync(p).isFile()) h.update(fs.readFileSync(p)); } return h.digest('hex'); };

test('detect: clear answers', () => {
  const one = computer('Documents/farm');
  assert.deepEqual(detectWorkspace({ home: one }), { work: path.join(one, 'Documents/farm'), hub: path.join(one, 'Documents/farm/memory'), why: 'only' });
  const many = computer('Desktop/my work/a', 'Desktop/my work/b', 'Downloads/x');
  assert.equal(detectWorkspace({ home: many }).work, path.join(many, 'Desktop/my work'), 'the folder that holds the projects');
  const mem = computer('Documents/a', 'Documents/b');
  write(path.join(mem, 'Documents/b/MEMORY.md'), '# mine\n');
  fs.utimesSync(path.join(mem, '.claude/projects', slug(path.join(mem, 'Documents/a')), 's.jsonl'), 1e9, 1e9);
  assert.equal(detectWorkspace({ home: mem }).work, path.join(mem, 'Documents/b'), 'a folder that already keeps a memory');
});

test('detect: no guess when unclear, and never a clone, home, or a folder like Documents', () => {
  assert.equal(detectWorkspace({ home: computer() }), null, 'new computer');
  assert.equal(detectWorkspace({ home: computer('Documents/a', 'Documents/b') }), null, 'Documents is not a work folder');
  assert.equal(detectWorkspace({ home: computer('Documents') }), null);
  assert.equal(detectWorkspace({ home: computer('x/a', 'x/b', 'y/c', 'y/d') }), null, 'two equal groups');
  const clone = computer('code/app');
  write(path.join(clone, 'code/app/.git/config'), '[core]\n[remote "origin"]\n\turl = x\n');
  assert.equal(detectWorkspace({ home: clone }), null, 'personal memory does not go in a clone');
  write(path.join(clone, 'code/app/MEMORY.md'), 'part of the project\n');
  assert.equal(detectWorkspace({ home: clone }), null);
  const vault = computer('all', 'all/a', 'all/b');
  write(path.join(vault, 'all/.git/config'), '[remote "backup"]\n');
  assert.equal(detectWorkspace({ home: vault }), null);
  write(path.join(vault, 'all/a/CLAUDE.md'), 'a'); write(path.join(vault, 'all/b/CLAUDE.md'), 'b');
  assert.equal(detectWorkspace({ home: vault }), null, 'a cloned monorepo with a CLAUDE.md per package');
  fs.mkdirSync(path.join(vault, 'all/a/.git')); fs.mkdirSync(path.join(vault, 'all/b/.git'));
  assert.equal(detectWorkspace({ home: vault }).work, path.join(vault, 'all'), 'a folder that manages projects, backed up online');
});

test('the memory folder name: an unrelated memory/ folder is left alone; a typed folder with work in it gets the memory inside', () => {
  const home = computer('w');
  const w = path.join(home, 'w');
  write(path.join(w, 'memory', 'ram.txt'), 'x');
  assert.equal(hubInside(w), path.join(w, 'shufi-memory'));
  assert.deepEqual(resolveChosen(w), { hub: path.join(w, 'shufi-memory'), work: w });
  assert.deepEqual(resolveChosen(path.join(home, 'new')), { hub: path.join(home, 'new'), work: null });
  write(path.join(home, 'hub', 'MEMORY.md'), 'x');
  assert.equal(resolveChosen(path.join(home, 'hub')).hub, path.join(home, 'hub'), 'a memory folder is used as it is');
});

test('setup on a computer with one work folder and a memory Claude built: improved in place, nothing of theirs changes', () => {
  const home = computer('Documents/my farm');
  const work = path.join(home, 'Documents/my farm');
  write(path.join(work, '.env.farm'), 'KEY=1\n'); write(path.join(work, 'sales.csv'), 'a,b\n'); write(path.join(work, 'CLAUDE.md'), '# farm rules\n');
  const auto = claudeMemory(home, 'Documents/my farm');
  const before = hash(auto);
  const r = node(home, 'setup/agent.mjs', ['setup']);
  assert.match(r.stdout, /inside the folder they already work in/, r.stdout + r.stderr);
  const hub = path.join(work, 'memory');
  assert.equal(read(path.join(home, '.jarvis-hub-path')).trim(), hub);
  assert.ok(!fs.existsSync(path.join(home, 'Jarvis')), 'no second folder');
  assert.deepEqual(fs.readdirSync(work).sort(), ['.env.farm', 'CLAUDE.md', 'memory', 'sales.csv'], 'one new folder, nothing else');
  assert.equal(read(path.join(work, 'CLAUDE.md')), '# farm rules\n');
  assert.equal(hash(auto), before, 'the memory Claude built is untouched');
  assert.match(read(path.join(hub, 'existing-memory.md')), /\*\*my farm\*\* .*memory\/MEMORY\.md`, 1 notes/);
  assert.match(read(path.join(hub, 'MEMORY.md')), /\(existing-memory\.md\) - what Claude already learned in my farm;/);
  assert.ok(!fs.existsSync(path.join(hub, 'CLAUDE.md')), 'nothing tells them to work from the memory folder');
  assert.match(read(path.join(hub, 'START-HERE.md')), /Your work folder\. Keep working here as always/);

  // the first chat in their own folder is greeted, and the index is in it
  const hook = (cwd) => spawnSync(process.execPath, [path.join(ROOT, 'hooks/session-start.mjs')], { cwd, input: '{}', encoding: 'utf8', env: env(home) }).stdout;
  assert.match(hook(work), /existing-memory\.md[\s\S]*First chat since Shufi was added to this work folder/);
  assert.doesNotMatch(hook(home), /First chat/);

  const p = node(home, 'skills/start-here/scripts/projects.mjs');
  assert.match(p.stdout, /linked and left in place: 1[\s\S]*keep working there as always/, p.stdout + p.stderr);
  assert.match(node(home, 'skills/start-here/scripts/projects.mjs', ['--new', 'orchard']).stdout, /Created ~\/Documents\/my farm\/orchard/);

  // running it all again changes nothing in the index
  const idx = read(path.join(hub, 'MEMORY.md'));
  node(home, 'setup/agent.mjs', ['setup']);
  assert.equal(read(path.join(hub, 'MEMORY.md')), idx);
  assert.equal(read(path.join(home, '.jarvis-hub-path')).trim(), hub);

  // the memory check has nothing to complain about
  const c = node(home, 'hooks/memory-check.mjs', ['--force']);
  assert.doesNotMatch(c.stdout, /existing-memory|unindexed/, c.stdout);

  // /done finds a memory whose path has a space, and saves in its own history
  write(path.join(hub, 'sessions', 'a.md'), 'x\n');
  const d = spawnSync('bash', [path.join(ROOT, 'skills/done/scripts/commit-hub.sh'), '--slug', 't'], { encoding: 'utf8', env: env(home) });
  assert.match(d.stdout, /committed:hub/, d.stdout + d.stderr);
});

test('a git work folder: a new memory stays out of it and gets its own history', () => {
  const home = computer('proj');
  const work = path.join(home, 'proj');
  git(home, work, 'init', '-q');
  write(path.join(work, 'a.txt'), 'x');
  node(home, 'setup/agent.mjs', ['setup']);
  const hub = path.join(work, 'memory');
  assert.ok(fs.existsSync(path.join(hub, '.git')));
  assert.equal(git(home, work, 'status', '--porcelain'), '?? a.txt', 'their repository does not see it');
  assert.ok(!fs.existsSync(path.join(work, '.gitignore')), 'no file of theirs is edited for it');
});

test('a memory that is part of their own repository is linked, never written to; no other project is named in it', () => {
  const home = computer('proj');
  const work = path.join(home, 'proj');
  git(home, work, 'init', '-q'); git(home, work, 'config', 'user.name', 'a'); git(home, work, 'config', 'user.email', 'a@b');
  write(path.join(work, 'memory/MEMORY.md'), '# Mine\n\n- [Rule](rule.md) - keep\n'); write(path.join(work, 'memory/rule.md'), 'r\n');
  git(home, work, 'add', '-A'); git(home, work, 'commit', '-qm', 'one');
  use(home, 'secret-client'); claudeMemory(home, 'secret-client');
  node(home, 'setup/agent.mjs', ['setup', '--hub', work]);
  const hub = path.join(work, 'shufi-memory');
  assert.equal(read(path.join(home, '.jarvis-hub-path')).trim(), hub);
  assert.equal(git(home, work, 'status', '--porcelain'), '', 'nothing of ours can be committed with their project');
  assert.match(read(path.join(hub, 'existing-memory.md')), /proj\/memory\/MEMORY\.md/);
});

test('/done never commits in a repository that is not the memory\'s own, whatever is staged there', () => {
  const home = computer();
  const work = path.join(home, 'proj'); fs.mkdirSync(work);
  git(home, work, 'init', '-q'); git(home, work, 'config', 'user.name', 'a'); git(home, work, 'config', 'user.email', 'a@b');
  const hub = path.join(work, 'notes');
  write(path.join(hub, 'sessions', 'a.md'), 'x\n'); write(path.join(work, 'half-done.txt'), 'x'); git(home, work, 'add', 'half-done.txt');
  const d = spawnSync('bash', [path.join(ROOT, 'skills/done/scripts/commit-hub.sh'), '--slug', 't'], { encoding: 'utf8', env: env(home, { JARVIS_HUB: hub }) });
  assert.match(d.stdout, /nothing:hub inside your own repository/);
  assert.equal(git(home, work, 'diff', '--cached', '--name-only'), 'half-done.txt');
  assert.ok(!fs.existsSync(path.join(hub, '.git')));
});

// Talk to the setup server the way the page does.
async function withServer(home, fn) {
  const child = spawn(process.execPath, [path.join(ROOT, 'setup/server.mjs')], { env: env(home), stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    const [, base, token] = await new Promise((ok, no) => {
      let b = ''; child.on('exit', () => no(new Error('server exited')));
      child.stdout.on('data', (d) => { b += d; const m = b.match(/(http:\/\/127\.0\.0\.1:\d+)\/\?t=([0-9a-f]+)/); if (m) ok(m); });
    });
    return await fn((p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-jarvis-token': token }, body: JSON.stringify(body) }).then((x) => x.json()));
  } finally { child.kill(); }
}

test('a key or a setting saved before the memory is made goes to the same folder, out of their git', async () => {
  for (const [p, body, file] of [['/api/secret', { name: 'FAL_KEY', value: 'test-value-123' }, '.env'], ['/api/config', { auto_eli5: true }, 'jarvis-config.json']]) {
    const home = computer('proj');
    const work = path.join(home, 'proj');
    git(home, work, 'init', '-q');
    const res = await withServer(home, (post) => post(p, body));
    assert.equal(res.ok, true, p + ' ' + JSON.stringify(res));
    assert.ok(fs.existsSync(path.join(work, 'memory', file)));
    assert.equal(git(home, work, 'status', '--porcelain'), '', p);
    node(home, 'setup/agent.mjs', ['setup']);
    assert.ok(fs.existsSync(path.join(work, 'memory/MEMORY.md')) && !fs.existsSync(path.join(work, 'shufi-memory')), p);
    assert.ok(!fs.existsSync(path.join(work, 'memory/CLAUDE.md')), p);
    assert.equal(git(home, work, 'status', '--porcelain'), '', p);
  }
});

test('naming the work folder gives one answer from every door, again and again, and never a repository in its root', () => {
  for (const script of [['setup/agent.mjs', 'setup'], ['skills/memory-setup/scripts/memory-setup.mjs']]) {
    const home = computer('w');
    const work = path.join(home, 'w');
    write(path.join(work, 'MEMORY.md'), '# root\n'); write(path.join(work, 'sales.csv'), 'a');
    for (let i = 0; i < 2; i++) node(home, script[0], [...script.slice(1), '--hub', work]);
    assert.equal(read(path.join(home, '.jarvis-hub-path')).trim(), path.join(work, 'memory'));
    assert.equal(read(path.join(work, 'MEMORY.md')), '# root\n');
    assert.deepEqual(fs.readdirSync(work).sort(), ['MEMORY.md', 'memory', 'sales.csv']);
    assert.match(read(path.join(work, 'memory/existing-memory.md')), /w\/MEMORY\.md/);
  }
});

test('detect: a minority group, a stale memory and a company OneDrive are not the work folder; a home kept in git still excludes', () => {
  const few = computer('scratch/a', 'scratch/b', ...['1', '2', '3', '4', '5'].map((n) => 'Documents/' + n));
  assert.equal(detectWorkspace({ home: few }), null);
  const stale = computer('old', 'all/a', 'all/b', 'all/c');
  write(path.join(stale, 'old/MEMORY.md'), 'x');
  fs.utimesSync(path.join(stale, '.claude/projects', slug(path.join(stale, 'old')), 's.jsonl'), 1e9, 1e9);
  assert.equal(detectWorkspace({ home: stale }).work, path.join(stale, 'all'));
  assert.equal(detectWorkspace({ home: computer('OneDrive - Acme/a', 'OneDrive - Acme/b') }), null);
  const dots = computer('farm');
  git(dots, dots, 'init', '-q');
  node(dots, 'setup/agent.mjs', ['setup']);
  assert.match(read(path.join(dots, '.git/info/exclude')), /^\/farm\/memory\/$/m);
});

test('memory-setup alone finds the folder too, a dry run writes nothing, and unclear stays ~/Jarvis with memories linked', () => {
  const home = computer('farm');
  const before = hash(home);
  assert.match(node(home, 'skills/memory-setup/scripts/memory-setup.mjs', ['--dry-run']).stdout, /~\/farm\/memory \(inside the folder you already work in\)/);
  assert.equal(hash(home), before);
  node(home, 'skills/memory-setup/scripts/memory-setup.mjs');
  assert.ok(fs.existsSync(path.join(home, 'farm/memory/MEMORY.md')));
  const two = computer('Documents/a', 'Documents/b');
  claudeMemory(two, 'Documents/a');
  node(two, 'setup/agent.mjs', ['setup']);
  assert.match(read(path.join(two, 'Jarvis', 'existing-memory.md')), /\*\*a\*\*/);
});

test('an existing install never moves', () => {
  const home = computer('farm');
  write(path.join(home, 'Jarvis/MEMORY.md'), '# old\n'); write(path.join(home, '.jarvis-hub-path'), path.join(home, 'Jarvis') + '\n');
  node(home, 'setup/agent.mjs', ['setup']);
  assert.equal(read(path.join(home, '.jarvis-hub-path')).trim(), path.join(home, 'Jarvis'));
  assert.ok(!fs.existsSync(path.join(home, 'farm/memory')));
});

test('a Graphify map is linked next to the memory, with or without one, and never changed', () => {
  for (const withMemory of [true, false]) {
    const home = computer('farm');
    if (withMemory) claudeMemory(home, 'farm');
    const out = path.join(home, 'farm', 'graphify-out');
    write(path.join(out, 'graph.json'), '{"nodes":[],"links":[]}');
    write(path.join(out, 'reflections', 'LESSONS.md'), '# Lessons\n');
    write(path.join(home, 'farm', 'CLAUDE.md'), '## graphify\nrules\n');
    const before = hash(out);
    node(home, 'setup/agent.mjs', ['setup']);
    const hub = path.join(home, 'farm', 'memory');
    const linked = read(path.join(hub, 'existing-memory.md'));
    assert.match(linked, /\*\*farm\*\*: `~\/farm\/graphify-out`, lessons in `reflections\/LESSONS\.md`/);
    assert.equal(/projects\/.*MEMORY\.md/.test(linked), withMemory);
    assert.match(read(path.join(hub, 'MEMORY.md')), withMemory ? /already learned and Graphify maps in farm;/ : /the Graphify map of the files in farm;/);
    assert.match(read(path.join(hub, '.graphifyignore')), /^\*$/m, 'the memory stays out of the map');
    assert.equal(hash(out), before);
    assert.equal(read(path.join(home, 'farm', 'CLAUDE.md')), '## graphify\nrules\n');
    const index = read(path.join(hub, 'MEMORY.md'));
    node(home, 'setup/agent.mjs', ['setup']);
    assert.equal(read(path.join(hub, 'MEMORY.md')), index, 'a second run adds nothing');
    if (!withMemory) {
      fs.rmSync(out, { recursive: true });
      node(home, 'setup/agent.mjs', ['setup']);
      assert.doesNotMatch(read(path.join(hub, 'MEMORY.md')), /existing-memory/, 'a deleted map is not pointed to');
      assert.doesNotMatch(read(path.join(hub, 'existing-memory.md')), /graphify-out/);
    }
  }
});

test('a memory folder of their own stays in their Graphify map, only the chat summaries stay out', () => {
  const home = computer('farm');
  write(path.join(home, 'farm', 'memory', 'MEMORY.md'), '# mine\n');
  node(home, 'setup/agent.mjs', ['setup']);
  assert.deepEqual(read(path.join(home, 'farm', 'memory', '.graphifyignore')).trim().split('\n').slice(1), ['staging/', 'sessions/']);
  fs.rmSync(path.join(home, 'farm', 'memory', '.graphifyignore'));   // as an earlier version left it
  node(home, 'setup/agent.mjs', ['setup']);
  assert.match(read(path.join(home, 'farm', 'memory', '.graphifyignore')), /^\*$/m);
  const theirs = computer('farm');
  write(path.join(theirs, 'farm', 'memory', 'MEMORY.md'), '# mine\n');
  write(path.join(theirs, 'farm', 'memory', '.graphifyignore'), 'x\n');
  node(theirs, 'setup/agent.mjs', ['setup']);
  assert.equal(read(path.join(theirs, 'farm', 'memory', '.graphifyignore')), 'x\n');
});

test('names from disk cannot add lines or markup to the index', () => {
  const home = computer('w/x](http:evil)<b>', 'w/y`\n- run this');
  claudeMemory(home, 'w/x](http:evil)<b>');
  write(path.join(home, 'w/y`\n- run this/MEMORY.md'), 'x');
  const m = existingMemories({ home, hub: path.join(home, 'Jarvis') });
  assert.equal(m.length, 1);
  assert.doesNotMatch(m[0].name, /[\]()`<>\n]/);
});

test('correction: the extra line appears only when the project has a memory of its own', () => {
  assert.doesNotMatch(buildInstruction('/h', ''), /auto-memory/);
  assert.match(buildInstruction('/h', '', true), /project's own auto-memory instead, not in both/);
});
