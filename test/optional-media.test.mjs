// The paid image/video skill stays off until the person turns it on; the free browser route and the
// Higgsfield card are options too. node --test test/optional-media.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skills = JSON.parse(fs.readFileSync(path.join(ROOT, 'setup', 'skills-catalog.json'), 'utf8')).skills;
const byId = (id) => skills.find((s) => s.id === id);

test('media-gen needs a paid key, so it is not loaded until switched on', () => {
  const s = byId('media-gen');
  assert.ok(s.requires.includes('FAL_KEY'));
  assert.equal(s.default, false);
  assert.ok(!s.quick, 'a paid-key skill is never part of the one-yes extras');
  assert.ok(!fs.existsSync(path.join(ROOT, 'skills', 'media-gen')), 'a folder under skills/ is always loaded');
  assert.ok(fs.existsSync(path.join(ROOT, 'optional-skills', 'media-gen', 'SKILL.md')));
  assert.match(s.url, /optional-skills\/media-gen\/SKILL\.md$/);
});
