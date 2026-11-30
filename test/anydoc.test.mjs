// AnyDoc (Office files to text): the recommended-extra card, its upload warning, and the
// office-docs skill that is switched on with it. The install press runs against a stub npm in a
// throwaway HOME and plugin copy: nothing here installs anything for real.
//   node --test test/anydoc.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const page = read('setup/page.html');
const skills = JSON.parse(read('setup/skills-catalog.json')).skills;
const tools = JSON.parse(read('setup/tools-catalog.json')).tools;
const goals = JSON.parse(read('setup/goal-bundles.json')).goals;

test('anydoc: a recommended extra installed with npm, never part of the basics', () => {
  const t = tools.find((x) => x.id === 'anydoc');
  assert.ok(t, 'anydoc in tools-catalog');
  assert.equal(t.kind, 'cli');
  assert.equal(t.recommended, true);
  assert.ok(!t.default && !t.featured, 'not in the one-button basics');
  assert.deepEqual(t.install.npm, ['install', '-g', '@firecrawl/anydoc']);
  assert.equal(t.detect.command, 'anydoc');
  assert.deepEqual(t.skills, ['office-docs']);
  assert.match(t.license, /^MIT \('Copyright \(c\) 2026 Sideguide Technologies Inc\.'\)/);
  assert.equal(t.secret, null);
});

test('anydoc: the card warns, in Hebrew and English, that --ocr hosted uploads the file', () => {
  const t = tools.find((x) => x.id === 'anydoc');
  for (const l of ['en', 'he']) {
    assert.match(t.warn[l], /--ocr hosted/);
    assert.match(t.warn[l], /Firecrawl/);
  }
  assert.match(t.warn.he, /[֐-׿]/);
  // rendered on the extras card, the tools-step card and the detail panel
  for (const where of ['function extraCard', 'function toolCard', 'function detailNodes']) {
    const i = page.indexOf(where);
    assert.ok(i > 0, where);
    assert.match(page.slice(i, page.indexOf('\n}\n', i)), /warnNode\(/, where + ' shows the warning');
  }
  assert.ok(/'tool:anydoc': \['[^']*[֐-׿]/.test(page), 'Hebrew name for the card');
});

test('office-docs: original skill, says "say -> what happens", runs anydoc and refuses hosted OCR by default', () => {
  const s = skills.find((x) => x.id === 'office-docs');
  assert.ok(s, 'office-docs in skills-catalog');
  assert.ok(!s.install && !s.default, 'ships here, off until switched on');
  assert.equal(s.author, 'Shufi project');
  const md = read('optional-skills/office-docs/SKILL.md');
  assert.match(md, /^---\nname: office-docs\n/);
  assert.match(md, /\| Say \| → What happens \|/);
  assert.doesNotMatch(md.replace(/^---\n[\s\S]*?\n---\n/, ''), /[\u0590-\u05FF]/, 'body is English');
  assert.match(md, /anydoc "/);
  assert.match(md, /Never upload a private file/);
  const fenced = (md.match(/```[\s\S]*?```/g) || []).join('\n');
  assert.match(fenced, /anydoc "/);
  assert.ok(!/--ocr/.test(fenced), 'no recipe runs hosted OCR');
});

test('page: a tool whose program is there but whose skill is off is not "installed" (one press finishes it)', () => {
  const i = page.indexOf('function itemState(it)');
  assert.match(page.slice(i, i + 600), /r\.state === 'ready'\) return toolSkillsOff\(r\) \? 'missing' : 'installed'/);
});

test('goal bundles: research and content carry the skill and the tool together', () => {
  for (const id of ['research', 'content']) {
    const g = goals.find((x) => x.id === id);
    assert.ok(g.items.includes('skill:office-docs') && g.items.includes('tool:anydoc'), id);
  }
});

function serve(root, bin, home) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, 'setup', 'server.mjs')], { env: { PATH: bin + ':/usr/bin:/bin', HOME: home, JARVIS_NO_OPEN: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let buf = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('server did not start')); }, 15000);
    child.stdout.on('data', (d) => { buf += d; const m = buf.match(/http:\/\/127\.0\.0\.1:(\d+)\/\?t=([0-9a-f]+)/); if (m) { clearTimeout(timer); resolve({ child, base: `http://127.0.0.1:${m[1]}`, token: m[2] }); } });
  });
}

test('anydoc press: npm runs the catalog args only, and office-docs is switched on with it', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-ad-'));
  for (const d of ['setup', 'skills', 'optional-skills']) fs.cpSync(path.join(ROOT, d), path.join(root, d), { recursive: true });
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-adh-'));
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-adb-'));
  fs.symlinkSync(process.execPath, path.join(bin, 'node'));
  // stub npm: logs its args and "installs" an anydoc command into the same bin dir
  fs.writeFileSync(path.join(bin, 'npm'), `#!/bin/sh\necho "$*" >> "$HOME/npm-calls.log"\nprintf '#!/bin/sh\\necho ok\\n' > "${bin}/anydoc"; chmod +x "${bin}/anydoc"\nexit 0\n`, { mode: 0o755 });
  const s = await serve(root, bin, home);
  const post = (p, body) => fetch(s.base + p, { method: 'POST', headers: { 'x-jarvis-token': s.token, 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());
  try {
    const r = await post('/api/tools/install', { id: 'anydoc' });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(r.skills_on, ['office-docs']);
    assert.ok(fs.existsSync(path.join(root, 'skills', 'office-docs', 'SKILL.md')), 'office-docs switched on');
    assert.equal(fs.readFileSync(path.join(home, 'npm-calls.log'), 'utf8').trim(), 'install -g @firecrawl/anydoc');
    // anydoc already there but the skill switched off (installed outside the page): the same press turns it on
    fs.rmSync(path.join(root, 'skills', 'office-docs'), { recursive: true, force: true });
    const again = await post('/api/tools/install', { id: 'anydoc' });
    assert.equal(again.detail, 'Already installed');
    assert.deepEqual(again.skills_on, ['office-docs']);
    assert.ok(fs.existsSync(path.join(root, 'skills', 'office-docs', 'SKILL.md')));
    assert.equal(fs.readFileSync(path.join(home, 'npm-calls.log'), 'utf8').trim().split('\n').length, 1, 'npm not run again');
  } finally { s.child.kill(); }
});
