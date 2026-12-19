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

test('browser-image and Higgsfield are options: off, no key, never in the one-yes or a bundle', () => {
  const goals = JSON.parse(fs.readFileSync(path.join(ROOT, 'setup', 'goal-bundles.json'), 'utf8')).goals;
  for (const id of ['browser-image', 'higgsfield']) {
    const s = byId(id);
    assert.ok(s, id);
    assert.equal(s.default, false);
    assert.ok(!s.quick, id + ' needs an account, so never quick');
    assert.ok(!(s.requires || []).length, id + ' has no key field');
    assert.ok(goals.every((g) => !g.items.includes('skill:' + id)), id + ' is in no bundle');
    assert.ok(s.warn && s.warn.en && s.warn.he);
  }
  assert.ok(fs.existsSync(path.join(ROOT, 'optional-skills', 'browser-image', 'SKILL.md')));
  assert.ok(!fs.existsSync(path.join(ROOT, 'skills', 'browser-image')));
  const h = byId('higgsfield');
  assert.deepEqual(h.install, ['claude plugin marketplace add higgsfield-ai/skills', 'claude plugin install higgsfield@higgsfield']);
  assert.ok(!fs.existsSync(path.join(ROOT, 'optional-skills', 'higgsfield')) && !fs.existsSync(path.join(ROOT, 'skills', 'higgsfield')), 'external, not bundled');
  assert.match(h.note, /MIT/);
  assert.doesNotMatch(JSON.stringify(h.install), /curl|\| *sh|sudo/);
});

test('browser-image says its limits, never types a password, has a fallback', () => {
  const t = fs.readFileSync(path.join(ROOT, 'optional-skills', 'browser-image', 'SKILL.md'), 'utf8');
  for (const re of [/Claude in Chrome/, /signed in/i, /terms/i, /Never ask for or type a password/, /Fallback/, /claude -p --chrome/, /one image at a time/i]) assert.match(t, re);
  const page = fs.readFileSync(path.join(ROOT, 'setup', 'page.html'), 'utf8');
  assert.match(page, /'skill:browser-image': \[/);
  assert.match(page, /'skill:higgsfield': \[/);
});
