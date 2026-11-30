// English by default, everywhere (Or, 2026-11-30): Hebrew only when the user asks for it.
// These checks guard the repo shape; the behaviour checks live next to each part (launcher, page, memory-setup).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HE = /[\u0590-\u05FF]/;
const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);

test('one installer: no tracked file name has Hebrew in it', () => {
  assert.deepEqual(files.filter((f) => HE.test(f)), []);
  assert.deepEqual(files.filter((f) => f.endsWith('.command')), ['Install Shufi.command']);
});

test('every SKILL.md: English description first, Hebrew only as triggers after it, English body', () => {
  const skills = files.filter((f) => f.endsWith('SKILL.md'));
  assert.ok(skills.length > 10, 'found the skills');
  for (const f of skills) {
    const s = fs.readFileSync(path.join(ROOT, f), 'utf8');
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(s);
    assert.ok(fm, f + ': frontmatter');
    const name = /^name: (.+)$/m.exec(fm[1]);
    assert.ok(name && !HE.test(name[1]), f + ': English name');
    const d = /^description: (.+)$/m.exec(fm[1]);
    if (d) {
      const firstHe = d[1].search(HE);
      if (firstHe >= 0) assert.ok(firstHe > 40 && /[A-Za-z]{3}/.test(d[1].slice(0, firstHe)), f + ': description starts in English');
    }
    assert.doesNotMatch(s.slice(fm[0].length), HE, f + ': body has Hebrew');
  }
});

test('README: no Hebrew above the "## עברית" section at the bottom', () => {
  const r = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
  const i = r.indexOf('\n## עברית\n');
  assert.ok(i > 0, 'the Hebrew section exists');
  assert.doesNotMatch(r.slice(0, i), HE);
  assert.ok(r.indexOf('\n## More') > i, 'only the More / License tail follows it');
  assert.doesNotMatch(r.slice(r.indexOf('\n## More')), HE);
});

test('catalog JSON: every Hebrew string is a "he" value with an English sibling', () => {
  for (const f of files.filter((x) => /^setup\/.*\.json$/.test(x))) {
    const walk = (v, where) => {
      if (typeof v === 'string') { assert.doesNotMatch(v, HE, `${f} ${where}: Hebrew outside a "he" key`); return; }
      if (Array.isArray(v)) { v.forEach((x, i) => walk(x, where + '[' + i + ']')); return; }
      if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) {
        if (k === 'he') { assert.ok('en' in v, `${f} ${where}.he has no en sibling`); continue; }
        walk(x, where + '.' + k);
      }
    };
    walk(JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8')), '');
  }
});
