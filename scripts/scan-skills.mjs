#!/usr/bin/env node
// shufi: scan every skill the plugin ships with NVIDIA SkillSpector (Apache-2.0), static analysis only.
//
//   npm run scan:skills                  scan skills/* and optional-skills/*
//   node scripts/scan-skills.mjs --all   also list the low-signal findings (docs keywords etc.)
//   node scripts/scan-skills.mjs optional-skills/voice   scan one skill
//
// Install the scanner once:  uv tool install --python 3.13 git+https://github.com/NVIDIA/skillspector.git
//
// It never calls a model (`--no-llm`), never uploads anything, and keeps the raw JSON reports in a
// temp folder (they contain absolute paths), never in the repo.
//
// The gate. SkillSpector's raw score is noisy (a keyword in a doc raises it), so this fails ONLY on
// the high-signal rule families and nothing else:
//   YR*   a YARA rule matched          P3   exfiltration          SC2  external script fetch
//   SSRF1 server-side request forgery  SC4  vulnerable dependency TT*  a CRITICAL tainted data flow
// A finding that was read by a person and judged harmless goes in scripts/skill-scan-allowlist.json,
// keyed on skill + rule id + SkillSpector's match_fingerprint (stable across checkout paths), with a
// reason. Fail closed: a missing scanner, a crash, unparsable JSON or execution_successful != true
// is a failure, never a pass. SkillSpector's own exit code is NOT used: it exits 1 on a high score
// even when the JSON is complete.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SKILL_ROOTS = ['skills', 'optional-skills'];
export const ALLOWLIST_FILE = path.join(ROOT, 'scripts', 'skill-scan-allowlist.json');
export const INSTALL_HINT = 'uv tool install --python 3.13 git+https://github.com/NVIDIA/skillspector.git';

// ------------------------------------------------------------------ pure part (unit-tested)
const BLOCKING_ID = /^(YR\d+|P3|SC2|SC4|SSRF1)$/;

// Why a finding blocks, or null when it is not high-signal.
export function blockingReason(issue) {
  const id = String(issue && issue.id || '');
  if (BLOCKING_ID.test(id)) return id;
  if (/^TT\d+$/.test(id) && String(issue.severity || '').toUpperCase() === 'CRITICAL') return id + ' (CRITICAL)';
  return null;
}

export function loadAllowlist(file = ALLOWLIST_FILE) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const list = Array.isArray(data.allow) ? data.allow : [];
  for (const e of list) {
    if (!e.skill || !e.id || !e.fingerprint || !String(e.reason || '').trim()) {
      throw new Error('allowlist entry needs skill, id, fingerprint and a reason: ' + JSON.stringify(e));
    }
  }
  return list;
}

// skillRel: 'optional-skills/connect-app'. Returns the verdict for one parsed SkillSpector report.
export function evaluate(report, skillRel, allow = []) {
  const problems = [];
  if (!report || typeof report !== 'object') return { skill: skillRel, ok: false, problems: ['report is not an object'], blocking: [], suppressed: [], other: [] };
  if (report.execution_successful !== true) problems.push('scanner reported execution_successful=' + report.execution_successful);
  if (!Array.isArray(report.issues)) problems.push('report has no issues array');
  const blocking = [], suppressed = [], other = [];
  for (const issue of Array.isArray(report.issues) ? report.issues : []) {
    const why = blockingReason(issue);
    if (!why) { other.push(issue); continue; }
    const entry = allow.find((a) => a.skill === skillRel && a.id === issue.id && a.fingerprint === issue.match_fingerprint);
    if (entry) suppressed.push({ issue, reason: entry.reason }); else blocking.push({ issue, why });
  }
  const ac = report.analysis_completeness || {};
  return {
    skill: skillRel,
    ok: problems.length === 0 && blocking.length === 0,
    problems, blocking, suppressed, other,
    score: report.risk_assessment && report.risk_assessment.score,
    severity: report.risk_assessment && report.risk_assessment.severity,
    coverage: typeof ac.coverage_percent === 'number' ? ac.coverage_percent : null,
    partial: ac.is_complete === false,
  };
}

// Allowlist entries that matched nothing: the skill changed, the entry is dead and should go.
export function staleEntries(results, allow) {
  return allow.filter((a) => !results.some((r) => r.suppressed.some((s) => r.skill === a.skill && s.issue.id === a.id && s.issue.match_fingerprint === a.fingerprint)));
}

export function discoverSkills(root = ROOT) {
  const out = [];
  for (const base of SKILL_ROOTS) {
    let names = [];
    try { names = fs.readdirSync(path.join(root, base)).sort(); } catch (e) { continue; }
    for (const n of names) {
      const dir = path.join(root, base, n);
      try { if (fs.statSync(dir).isDirectory() && fs.existsSync(path.join(dir, 'SKILL.md'))) out.push(base + '/' + n); } catch (e) { /* skip */ }
    }
  }
  return out;
}

// ------------------------------------------------------------------ CLI
export function scanOne(bin, root, skillRel, outDir) {
  const r = spawnSync(bin, ['scan', path.join(root, skillRel), '--no-llm', '--format', 'json'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 5 * 60 * 1000 });
  if (r.error) return { error: (r.error.code === 'ENOENT' ? 'skillspector not found. Install: ' + INSTALL_HINT : String(r.error.message)) };
  let report;
  try { report = JSON.parse(r.stdout); } catch (e) { return { error: 'unparsable JSON from skillspector (exit ' + r.status + '): ' + String(r.stderr || '').trim().split('\n').slice(-2).join(' | ').slice(0, 300) }; }
  try { fs.writeFileSync(path.join(outDir, skillRel.replace(/\//g, '__') + '.json'), r.stdout); } catch (e) { /* the report copy is optional */ }
  return { report };
}

function main() {
  const args = process.argv.slice(2);
  const showAll = args.includes('--all');
  const wanted = args.filter((a) => !a.startsWith('--'));
  const root = process.env.SHUFI_SCAN_ROOT ? path.resolve(process.env.SHUFI_SCAN_ROOT) : ROOT;
  const bin = process.env.SKILLSPECTOR_BIN || 'skillspector';
  const allowFile = process.env.SHUFI_SCAN_ALLOWLIST || ALLOWLIST_FILE;
  const allow = loadAllowlist(allowFile);
  const skills = wanted.length ? wanted.map((w) => w.replace(/\/+$/, '')) : discoverSkills(root);
  if (!skills.length) { console.error('no skills found under ' + root); process.exit(2); }
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-skill-scan-'));

  const results = [];
  let failed = false;
  for (const s of skills) {
    const r = scanOne(bin, root, s, outDir);
    if (r.error) { console.log('FAIL  ' + s + '  ' + r.error); failed = true; if (/not found/.test(r.error)) break; continue; }
    const v = evaluate(r.report, s, allow);
    results.push(v);
    const tag = v.ok ? 'ok   ' : 'FAIL ';
    const cov = v.partial ? '  coverage ' + (v.coverage === null ? '?' : v.coverage + '%') + ' (partial)' : '';
    console.log(tag + ' ' + s + '  score ' + v.score + ' ' + v.severity + ', ' + v.other.length + ' low-signal, ' + v.suppressed.length + ' allowlisted' + cov);
    for (const p of v.problems) console.log('      problem: ' + p);
    for (const b of v.blocking) {
      const i = b.issue;
      console.log('      BLOCK ' + b.why + ' ' + (i.location && i.location.file) + ':' + (i.location && i.location.start_line) + '  ' + String(i.finding || '').slice(0, 90).replace(/\s+/g, ' '));
      console.log('            fingerprint ' + i.match_fingerprint);
    }
    for (const s2 of v.suppressed) console.log('      allowlisted ' + s2.issue.id + ' ' + (s2.issue.location && s2.issue.location.file) + ':' + (s2.issue.location && s2.issue.location.start_line) + ' - ' + s2.reason);
    if (showAll) for (const i of v.other) console.log('      info  ' + i.id + ' ' + i.severity + ' ' + (i.location && i.location.file) + ':' + (i.location && i.location.start_line) + '  ' + String(i.finding || '').slice(0, 80).replace(/\s+/g, ' '));
    if (!v.ok) failed = true;
  }
  if (!wanted.length) for (const a of staleEntries(results, allow)) console.log('note: allowlist entry matched nothing, remove it: ' + a.skill + ' ' + a.id);
  console.log('\nraw reports (absolute paths inside, do not commit): ' + outDir);
  console.log(failed ? 'RESULT: FAIL' : 'RESULT: pass (' + results.length + ' skills, no high-signal findings)');
  process.exit(failed ? 1 : 0);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
