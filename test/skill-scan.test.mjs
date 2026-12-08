// Skill scan gate (scripts/scan-skills.mjs). SkillSpector itself is NOT needed to run these: the gate
// logic is tested on small sanitized reports, and the CLI against a fake `skillspector` script.
//   node --test test/skill-scan.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { blockingReason, evaluate, staleEntries, loadAllowlist, discoverSkills } from '../scripts/scan-skills.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'scripts', 'scan-skills.mjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-scan-'));

const issue = (id, severity = 'HIGH', fp = 'fp-' + id) => ({ id, severity, match_fingerprint: fp, finding: 'x', location: { file: 'SKILL.md', start_line: 1 } });
const report = (issues, extra = {}) => ({ execution_successful: true, risk_assessment: { score: 100, severity: 'CRITICAL' }, issues, ...extra });

test('gate: the high-signal families block, the noisy ones do not', () => {
  for (const id of ['YR1', 'YR12', 'P3', 'SC2', 'SC4', 'SSRF1']) assert.ok(blockingReason(issue(id)), id + ' blocks');
  // noisy rule ids from the first real scan: keywords in docs, credential names, partial coverage
  for (const id of ['AR1', 'AS1', 'AE1', 'E1', 'EA2', 'LP3', 'P4', 'PE3', 'RA2', 'RP1', 'SC1', 'SC3', 'TM1', 'TM2', 'TR2']) assert.equal(blockingReason(issue(id)), null, id + ' does not block');
  assert.equal(blockingReason(issue('TT2', 'MEDIUM')), null, 'tainted flow below CRITICAL is noise');
  assert.ok(blockingReason(issue('TT2', 'CRITICAL')), 'CRITICAL taint blocks');
  assert.equal(blockingReason(issue('TT2', 'HIGH')), null);
  assert.equal(blockingReason(null), null);
});

test('gate: a CRITICAL score alone never fails; a high-signal finding does', () => {
  const noisy = evaluate(report([issue('PE3'), issue('TM1'), issue('AE1')]), 'optional-skills/voice');
  assert.equal(noisy.ok, true);
  assert.equal(noisy.other.length, 3);
  const bad = evaluate(report([issue('P3')]), 'optional-skills/x');
  assert.equal(bad.ok, false);
  assert.equal(bad.blocking.length, 1);
});

test('gate: fails closed on a failed, malformed or missing report', () => {
  assert.equal(evaluate(report([], { execution_successful: false }), 's').ok, false);
  assert.equal(evaluate({ execution_successful: true }, 's').ok, false, 'no issues array');
  assert.equal(evaluate(null, 's').ok, false);
  assert.equal(evaluate('nope', 's').ok, false);
});

test('allowlist: matches skill + id + fingerprint only, and a changed finding comes back', () => {
  const allow = [{ skill: 'optional-skills/a', id: 'SC2', fingerprint: 'fp-1', reason: 'read it, it is a prohibition' }];
  assert.equal(evaluate(report([issue('SC2', 'HIGH', 'fp-1')]), 'optional-skills/a', allow).ok, true);
  assert.equal(evaluate(report([issue('SC2', 'HIGH', 'fp-1')]), 'optional-skills/a', allow).suppressed.length, 1);
  assert.equal(evaluate(report([issue('SC2', 'HIGH', 'fp-2')]), 'optional-skills/a', allow).ok, false, 'text changed: new fingerprint');
  assert.equal(evaluate(report([issue('SC2', 'HIGH', 'fp-1')]), 'optional-skills/b', allow).ok, false, 'another skill');
  assert.equal(evaluate(report([issue('P3', 'HIGH', 'fp-1')]), 'optional-skills/a', allow).ok, false, 'another rule');
  const results = [evaluate(report([issue('SC2', 'HIGH', 'fp-1')]), 'optional-skills/a', allow)];
  assert.equal(staleEntries(results, allow).length, 0);
  assert.equal(staleEntries([evaluate(report([]), 'optional-skills/a', allow)], allow).length, 1, 'an entry that matches nothing is reported');
});

test('allowlist file: every entry has a reason and a 64-char fingerprint, and points at a real skill', () => {
  const allow = loadAllowlist();
  const skills = new Set(discoverSkills());
  for (const e of allow) {
    assert.match(e.fingerprint, /^[0-9a-f]{64}$/);
    assert.ok(e.reason.length >= 30, 'a real reason: ' + e.skill);
    assert.ok(skills.has(e.skill), 'skill exists: ' + e.skill);
  }
  const bad = path.join(tmp(), 'a.json');
  fs.writeFileSync(bad, JSON.stringify({ allow: [{ skill: 's', id: 'SC2', fingerprint: 'f' }] }));
  assert.throws(() => loadAllowlist(bad), /needs skill, id, fingerprint and a reason/);
});

test('discovery: every shipped skill folder with a SKILL.md is scanned, both roots', () => {
  const found = discoverSkills();
  assert.ok(found.some((s) => s.startsWith('skills/')) && found.some((s) => s.startsWith('optional-skills/')));
  for (const d of fs.readdirSync(path.join(ROOT, 'skills'))) if (fs.existsSync(path.join(ROOT, 'skills', d, 'SKILL.md'))) assert.ok(found.includes('skills/' + d), d);
  for (const d of fs.readdirSync(path.join(ROOT, 'optional-skills'))) if (fs.existsSync(path.join(ROOT, 'optional-skills', d, 'SKILL.md'))) assert.ok(found.includes('optional-skills/' + d), d);
});

// SkillSpector reads the frontmatter as YAML. memory-setup once started its description with a quoted
// phrase followed by more text, which is not valid YAML: the scanner then reported the skill as
// "unknown" with 0% coverage and scanned nothing in it. No YAML parser ships with Node, so check the
// two shapes that break: a double-quoted scalar that does not end at its closing quote, and a plain
// scalar holding ": " or " #".
test('every SKILL.md frontmatter description is valid YAML (a skill with broken YAML is not scanned)', () => {
  for (const rel of discoverSkills()) {
    const text = fs.readFileSync(path.join(ROOT, rel, 'SKILL.md'), 'utf8');
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);
    assert.ok(fm, rel + ': frontmatter');
    const m = /^description:[ \t]*(.*)$/m.exec(fm[1]);
    if (!m) continue;
    const v = m[1].trim();
    if (!v || v === '>' || v === '|' || /^[>|][+-]?$/.test(v)) continue; // block scalar
    if (v.startsWith('"')) assert.match(v, /^"(?:[^"\\]|\\.)*"$/, rel + ': a double-quoted description must end at its closing quote');
    else if (v.startsWith("'")) assert.match(v, /^'(?:[^']|'')*'$/, rel + ': a single-quoted description must end at its closing quote');
    else { assert.ok(!/: /.test(v) && !/ #/.test(v), rel + ': plain description holds ": " or " #"'); assert.ok(!/^[\[{&*!|>%@`]/.test(v), rel + ': description starts with a YAML indicator'); }
  }
});

// ------------------------------------------------------------------ CLI against a fake scanner
function fakeScanner(dir, jsonByCall) {
  const bin = path.join(dir, 'skillspector');
  // prints $FAKE_JSON_<name> where name = the skill folder, and exits 1 like the real one on a high score
  fs.writeFileSync(bin, '#!/bin/sh\nname=$(basename "$2")\nf="' + dir + '/$name.json"\n[ -f "$f" ] && cat "$f"\nexit 1\n', { mode: 0o755 });
  for (const [name, body] of Object.entries(jsonByCall)) fs.writeFileSync(path.join(dir, name + '.json'), typeof body === 'string' ? body : JSON.stringify(body));
  return bin;
}
function cli(reports, allow = []) {
  const dir = tmp();
  const root = path.join(dir, 'repo');
  for (const n of Object.keys(reports)) { fs.mkdirSync(path.join(root, 'skills', n), { recursive: true }); fs.writeFileSync(path.join(root, 'skills', n, 'SKILL.md'), '---\nname: ' + n + '\ndescription: x\n---\n'); }
  const bin = fakeScanner(dir, reports);
  const allowFile = path.join(dir, 'allow.json');
  fs.writeFileSync(allowFile, JSON.stringify({ allow }));
  const r = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, SKILLSPECTOR_BIN: bin, SHUFI_SCAN_ROOT: root, SHUFI_SCAN_ALLOWLIST: allowFile } });
  return { code: r.status, out: r.stdout + r.stderr };
}

test('cli: passes when only noisy findings exist, even though the scanner itself exits 1', () => {
  const r = cli({ a: report([issue('PE3'), issue('TM1')]) });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /RESULT: pass \(1 skills/);
});

test('cli: exits 1 on a high-signal finding and prints its fingerprint for the allowlist', () => {
  const r = cli({ a: report([issue('YR1', 'HIGH', 'abc')]), b: report([]) });
  assert.equal(r.code, 1);
  assert.match(r.out, /BLOCK YR1 SKILL\.md:1/);
  assert.match(r.out, /fingerprint abc/);
  assert.match(r.out, /RESULT: FAIL/);
});

test('cli: an allowlisted finding passes and its reason is printed', () => {
  const r = cli({ a: report([issue('SC2', 'HIGH', 'f'.repeat(64))]) }, [{ skill: 'skills/a', id: 'SC2', fingerprint: 'f'.repeat(64), reason: 'a prohibition, not a command' }]);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /allowlisted SC2 .* a prohibition, not a command/);
});

test('cli: fails closed on unparsable output, a failed scan and a missing scanner', () => {
  assert.equal(cli({ a: 'not json at all' }).code, 1);
  assert.equal(cli({ a: report([], { execution_successful: false }) }).code, 1);
  const dir = tmp();
  fs.mkdirSync(path.join(dir, 'skills', 'a'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'skills', 'a', 'SKILL.md'), '---\nname: a\n---\n');
  const r = spawnSync(process.execPath, [SCRIPT], { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: dir, TMPDIR: dir, SKILLSPECTOR_BIN: path.join(dir, 'does-not-exist'), SHUFI_SCAN_ROOT: dir } });
  assert.equal(r.status, 1);
  assert.match(r.stdout, /Install: uv tool install/);
});

test('workflow: pinned scanner commit, read-only token, no secrets, no model call', () => {
  const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'skill-scan.yml'), 'utf8');
  assert.match(wf, /SKILLSPECTOR_REF: [0-9a-f]{40}\b/, 'pinned to a commit');
  assert.match(wf, /uv tool install --python 3\.13 "git\+https:\/\/github\.com\/NVIDIA\/skillspector\.git@\$\{SKILLSPECTOR_REF\}"/);
  assert.match(wf, /permissions:\n  contents: read/);
  assert.doesNotMatch(wf, /secrets\./);
  assert.match(wf, /node scripts\/scan-skills\.mjs/);
});
