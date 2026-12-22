import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildGuide, writeGuide } from '../setup/guide.mjs';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-guide-'));
const read = (f) => fs.readFileSync(f, 'utf8');
const none = () => false;

test('lists every installed skill with what to say, and only installed tools', () => {
  const page = buildGuide(tmp(), { isInstalled: (t) => t.id === 'git' });
  const catalog = JSON.parse(read(new URL('../setup/skills-catalog.json', import.meta.url))).skills;
  for (const s of catalog.filter((x) => !x.install && x.say && fs.existsSync(new URL(`../skills/${x.id}/SKILL.md`, import.meta.url)))) {
    assert.ok(page.includes('`' + s.say.en[0].replace(/\|/g, '\\|') + '`'), s.id);
  }
  assert.match(page, /\| git \|/);
  assert.doesNotMatch(page, /Playwright browser/);
});

test('a new project shows up as a place to work, and the person\'s own text stays', () => {
  const hub = tmp();
  writeGuide(hub, { isInstalled: none });
  const file = path.join(hub, 'START-HERE.md');
  fs.appendFileSync(file, '\nmy own note\n');
  const home = tmp();
  const script = fileURLToPath(new URL('../skills/start-here/scripts/projects.mjs', import.meta.url));
  execFileSync(process.execPath, [script, '--new', 'Client Shop', '--hub', hub], { env: { ...process.env, HOME: home, USERPROFILE: home } });
  assert.match(read(file), /projects\/Client-Shop\//);
  assert.match(read(file), /my own note/);
});

test('second run changes nothing; a file without the marker is left alone', () => {
  const hub = tmp();
  assert.equal(writeGuide(hub, { lang: 'he', isInstalled: none }).status, 'created');
  assert.equal(writeGuide(hub, { isInstalled: none }).status, 'unchanged');
  const own = tmp();
  fs.writeFileSync(path.join(own, 'START-HERE.md'), 'mine\n');
  assert.equal(writeGuide(own, { isInstalled: none }).status, 'skipped');
  assert.equal(read(path.join(own, 'START-HERE.md')), 'mine\n');
});

test('projects outside the memory folder are listed as places to work', () => {
  const hub = tmp();
  fs.mkdirSync(path.join(hub, 'projects'));
  fs.writeFileSync(path.join(hub, 'projects', 'index.md'), '<!-- shufi-projects:begin -->\n- **shop**: ~/work/shop (last used 2026-12-01, has a CLAUDE.md)\n<!-- shufi-projects:end -->\n');
  assert.match(buildGuide(hub, { isInstalled: none }), /`~\/work\/shop`/);
});

test('a plain memory-setup rerun keeps a Hebrew page Hebrew', () => {
  const home = tmp();
  const script = fileURLToPath(new URL('../skills/memory-setup/scripts/memory-setup.mjs', import.meta.url));
  const env = { PATH: process.env.PATH, HOME: home, USERPROFILE: home };
  execFileSync(process.execPath, [script, '--lang', 'he'], { env });
  const file = path.join(home, 'Jarvis', 'START-HERE.md');
  const before = read(file);
  const out = execFileSync(process.execPath, [script], { env }).toString();
  assert.equal(read(file), before);
  assert.match(out, /Nothing to do/);
});

test('setup server: switching a skill on rewrites the page', async () => {
  const home = tmp();
  const hub = path.join(home, 'hub');
  fs.mkdirSync(hub);
  const child = spawn(process.execPath, [fileURLToPath(new URL('../setup/server.mjs', import.meta.url))], {
    env: { PATH: process.env.PATH, HOME: home, JARVIS_HUB: hub, JARVIS_NO_OPEN: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const [, base, token] = await new Promise((resolve, reject) => {
      let buf = '';
      const timer = setTimeout(() => reject(new Error('server did not start')), 15000);
      child.stdout.on('data', (d) => { buf += d; const m = buf.match(/(http:\/\/127\.0\.0\.1:\d+)\/\?t=([0-9a-f]+)/); if (m) { clearTimeout(timer); resolve(m); } });
    });
    await fetch(base + '/api/skills', { method: 'POST', headers: { 'x-jarvis-token': token, 'content-type': 'application/json' }, body: JSON.stringify({ id: 'done', enabled: true }) });
    const file = path.join(hub, 'START-HERE.md');
    for (let i = 0; i < 50 && !fs.existsSync(file); i++) await new Promise((r) => setTimeout(r, 100));
    assert.match(read(file), /# Start here/);
  } finally { child.kill(); }
});
