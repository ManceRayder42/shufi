import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildGuide, writeGuide } from '../setup/guide.mjs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-guide-'));
const read = (f) => fs.readFileSync(f, 'utf8');
const none = () => false;

test('lists every installed skill with what to say, and only installed tools', () => {
  const page = buildGuide(tmp(), { isInstalled: (t) => t.id === 'git' });
  const catalog = JSON.parse(read(new URL('../setup/skills-catalog.json', import.meta.url))).skills;
  for (const s of catalog.filter((x) => !x.install && x.say && fs.existsSync(new URL(`../skills/${x.id}/SKILL.md`, import.meta.url)))) {
    assert.ok(page.includes(s.say.en[0].replace(/\|/g, '\\|')), s.id);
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
