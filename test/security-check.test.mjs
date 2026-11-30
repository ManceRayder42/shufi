// Security check: the original security-check skill, its setup-page card, the BugHunter copy-command
// card, and the opt-in "about to ship" reminder hook (hooks/ship-check.mjs).
// Every hook run is a real subprocess with a temp HOME and a temp state dir.
//   node --test test/security-check.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { detectShip, asksSecurity, buildShipInstruction } from '../hooks/lib/ship-core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const page = read('setup/page.html');
const skills = JSON.parse(read('setup/skills-catalog.json')).skills;
const goals = JSON.parse(read('setup/goal-bundles.json')).goals;
const SKILL = read('optional-skills/security-check/SKILL.md');
const HOOK = path.join(ROOT, 'hooks', 'ship-check.mjs');

// ------------------------------------------------------------------ the skill
test('skill: original, English-first description with Hebrew, and the say tables (English first)', () => {
  const fm = SKILL.match(/^---\nname: security-check\ndescription: (.+)\n---\n/);
  assert.ok(fm, 'frontmatter with name security-check');
  const d = fm[1];
  assert.match(d, /^Focused security review/, 'description starts in English');
  assert.ok(d.indexOf('Use when the user is about to ship') < d.search(/[א-ת]/), 'English before Hebrew');
  assert.match(d, /Use when the user is about to ship\/merge\/deploy and asks for or accepts a check/);
  assert.match(d, /לפני שאני מעלה לאוויר/);
  assert.ok(d.length < 1024, 'description fits the 1024-char limit');
  assert.match(SKILL, /\| תגיד \| ← מה קורה \|/);
  assert.ok(SKILL.indexOf('| Say | → What happens |') < SKILL.indexOf('| תגיד | ← מה קורה |'), 'English say table first');
  assert.match(SKILL, /"תבדוק אבטחה לפני שאני מעלה"/);
  assert.match(SKILL, /Original to this project \(MIT\)/);
});

test('skill: covers every check Or listed, each finding as file:line + plain risk + fix', () => {
  for (const re of [/Secrets in the repo or in the browser bundle/, /Auth on every API route/, /IDOR/, /Storage buckets public or listable/,
    /SSRF/, /Rate limits on login and on AI endpoints/, /Security headers/, /Prompt injection into AI features/, /npm audit/, /pip-audit/]) assert.match(SKILL, re);
  assert.match(SKILL, /\[critical\] app\/api\/orders\/\[id\]\/route\.ts:14\nRisk: .+\n.+\nFix: /);
});

test('skill: the safety rules, /security-review, and BugHunter from its real owner only', () => {
  assert.match(SKILL, /\*\*Only the user's own apps\.\*\*/);
  assert.match(SKILL, /\*\*Static review first\.\*\*/);
  assert.match(SKILL, /\*\*Never send traffic to production without the user's yes\.\*\*/);
  assert.match(SKILL, /\*\*Never print a secret\.\*\*/);
  // the skill's own scan commands list files and commits, never the matching lines
  assert.match(SKILL, /`git grep -cIE /); assert.doesNotMatch(SKILL, /git grep -n/); assert.doesNotMatch(SKILL, /git log -p/);
  assert.match(SKILL, /`\/security-review`/);
  assert.match(SKILL, /On Codex or Cursor/, 'not Claude-Code-only');
  assert.match(SKILL, /github\.com\/elementalsouls\/Claude-BugHunter/);
  assert.match(SKILL, /Install only from that exact\s+owner, `elementalsouls`/);
  assert.match(SKILL, /claude plugin install claude-bughunter@elementalsouls/);
  assert.match(SKILL, /never installed automatically/);
  // opt-in reminder: the skill is how the user turns it on and off
  assert.match(SKILL, /mkdir -p ~\/\.shufi && : > ~\/\.shufi\/security-check\.on/);
  assert.match(SKILL, /rm -f ~\/\.shufi\/security-check\.on/);
  assert.doesNotMatch(SKILL, /(^|[`\s!])node "/m, 'no bare node');
});

// ------------------------------------------------------------------ setup page
test('catalog: security-check is a recommended extra with Or\'s one line in Hebrew, and in the Coding bundle', () => {
  const s = skills.find((x) => x.id === 'security-check');
  assert.ok(s && !s.install && !s.default && s.recommended === true && s.detect === null, 'a one-click extra, off by default');
  assert.equal(s.license, 'MIT'); assert.equal(s.author, 'Shufi project'); assert.equal(s.category, 'dev');
  assert.ok(fs.existsSync(path.join(ROOT, 'optional-skills', 'security-check', 'SKILL.md')));
  assert.match(page, /'skill:security-check': \['אבטחה', 'לפני שמעלים אפליקציה לאוויר, בודק שאף אחד זר לא יכול לראות את המידע של המשתמשים שלכם'\]/);
  const code = goals.find((g) => g.id === 'code');
  assert.ok(code.items.includes('skill:security-check'));
  assert.match(code.gives.he, /אבטחה/); assert.match(code.gives.en, /security/);
  assert.ok(goals.every((g) => !g.items.includes('skill:bughunter')), 'BugHunter is in no bundle: a bundle press never installs it');
});

test('catalog: BugHunter is a copy-command card only, MIT from the raw LICENSE, owner warned', () => {
  const b = skills.find((x) => x.id === 'bughunter');
  assert.ok(b && b.recommended === true && !b.default);
  assert.deepEqual(b.install, ['claude plugin marketplace add elementalsouls/Claude-BugHunter', 'claude plugin install claude-bughunter@elementalsouls']);
  assert.equal(b.url, 'https://github.com/elementalsouls/Claude-BugHunter');
  assert.equal(b.license, 'MIT'); assert.equal(b.author, 'Sachin Sharma');
  assert.match(b.note, /Copyright \(c\) 2026 Sachin Sharma/);
  assert.match(b.note, /08e7a233aef636d778555076f339270dd8f86928/);
  assert.match(b.note, /not bundled, never run by this page/);
  assert.match(b.warn.en, /elementalsouls\/Claude-BugHunter/); assert.match(b.warn.he, /elementalsouls/);
  assert.ok(!fs.existsSync(path.join(ROOT, 'skills', 'bughunter')) && !fs.existsSync(path.join(ROOT, 'optional-skills', 'bughunter')), 'not bundled');
  assert.match(page, /'skill:bughunter': \[/);
  const notice = read('NOTICE.md');
  assert.match(notice, /Claude BugHunter/); assert.match(notice, /Copyright \(c\) 2026 Sachin Sharma/);
  assert.match(notice, /\*\*security-check\*\*/, 'listed as original');
});

// Run the page's own rules against the real catalog rows.
function pageRules(items) {
  const pick = (name, endMark) => { const a = page.indexOf(name); assert.ok(a >= 0, name); return page.slice(a, page.indexOf(endMark, a)); };
  const code = [pick('function itemState(it)', '\nfunction topicsData()'), pick('const NOT_AS_EXTRA', '/* Where to get each key'), pick('const goalItems', '\nconst goalTxt')].join('\n');
  const tr = (k, ...v) => k + (v.length ? ':' + v.join(',') : '');
  return new Function('allItems', 'tr', `const itemByKey = (key) => allItems().find((i) => i.key === key);\n${code}\nreturn { goalSplit, isRecommended, extraItems, itemState };`)(() => items, tr);
}
const mk = (kind, id, raw) => ({ key: kind + ':' + id, kind, id, name: id, desc: '', cat: raw.category || 'core', sub: null, raw });

test('page rules: both are extras; the Security card installs with one press, BugHunter never (external)', () => {
  const sc = { ...skills.find((x) => x.id === 'security-check'), enabled: false };
  const bh = skills.find((x) => x.id === 'bughunter');
  const R = pageRules([mk('skill', 'security-check', sc), mk('skill', 'bughunter', bh)]);
  assert.deepEqual(R.extraItems().map((i) => i.id).sort(), ['bughunter', 'security-check']);
  assert.equal(R.itemState(mk('skill', 'bughunter', bh)), 'external');
  const sp = R.goalSplit({ items: ['skill:security-check', 'skill:bughunter'] });
  assert.deepEqual(sp.auto.map((i) => i.id), ['security-check']);
  assert.deepEqual(sp.confirm.map((i) => i.id), ['bughunter'], 'listed with its command, not pressed');
});

// ------------------------------------------------------------------ detection
const SHIP = ['deploy it', "let's deploy", 'push to prod', 'Push the changes to production please', 'merge the PR', 'merge it into main',
  'ok ship it', 'we go live tomorrow, ready?', 'Deploy.', 'vercel --prod', 'release this to the app store',
  'תעלה את האתר לאוויר', 'בוא נעלה לאוויר', 'אני רוצה להעלות לאוויר', 'תעשה דיפלוי', 'תעלה את האפליקציה', 'תמזג את הPR', 'תמזג ל-main',
  'תעלה לפרודקשן', 'מעלים לאוויר היום', 'ובואו נעלה את האתר לאוויר', 'נעלה ל-Vercel', 'תמזג את ה-Pull Request', 'תעשה מרג׳ לבראנץ'];
const QUIET = ['merge these two arrays', 'what is my shipping address', 'how does the deploy script work', 'the deployment failed yesterday, why?',
  'ship-to field missing', 'please add a README section', 'להעלות תמונה', 'תעלה את התמונה לפוסט', 'למזג שני קבצים', 'מה מזג האוויר',
  'הדיפלוי נכשל', 'יש באג בפרודקשן', 'תסביר לי מה זה דיפלוימנט', 'להעלות לאינסטגרם לייב',
  // review round: descriptions, routine pushes, negations and questions
  'תעלה את הקובץ לשרת', 'איך מעלים קובץ לשרת', 'הלוגו עולה לאוויר בכל מיני אנימציה', 'הפרויקט עולה לאוויר?', 'מרג׳ קונפליקט איך פותרים',
  'launch this script in the terminal', 'launch it in the browser', 'publish this article to the blog', 'release it', "let's go live reload",
  'please deploy a mock server for tests', 'write a test for ship it logic', 'upload this to the server endpoint handler', 'push to github',
  'git push origin main', "don't deploy it", 'do not push to prod', 'אל תעלה לאוויר', 'לא להעלות לפרודקשן', 'how will we deploy it',
  'explain how to deploy it', 'did you merge the PR', 'איך מעלים לאוויר?',
  'x'.repeat(700) + ' deploy it'];

test('detect: the English ship phrases (deploy / ship / merge / push to prod / go live) fire, and English is tried first', () => {
  for (const p of ['deploy it', 'ship it', 'merge the PR', 'push to prod', "let's go live", 'we go live today']) assert.ok(detectShip(p), 'should fire: ' + p);
  // a prompt with both: the English phrase is what matched
  assert.equal(detectShip('תעשה דיפלוי, deploy it'), 'deploy it');
});

test('detect: intent phrases fire in English and Hebrew, bare words and look-alikes stay quiet', () => {
  for (const p of SHIP) assert.ok(detectShip(p), 'should fire: ' + p);
  for (const p of QUIET) assert.equal(detectShip(p), null, 'should be quiet: ' + p.slice(0, 60));
  assert.equal(detectShip(''), null); assert.equal(detectShip(null), null);
});

test('detect: a prompt that already asks for security is left to the skill', () => {
  for (const p of ['תבדוק אבטחה לפני שאני מעלה לאוויר', 'is my app secure before I deploy it?', 'run /security-review then merge the PR', 'בדוק פרצות לפני דיפלוי'])
    assert.ok(asksSecurity(p), p);
  assert.ok(!asksSecurity('deploy it'));
});

test('instruction: one line, offers and never blocks, names the right tool', () => {
  const on = buildShipInstruction({ skillOn: true }), off = buildShipInstruction({ skillOn: false });
  for (const t of [on, off]) {
    assert.equal(t.split('\n').filter(Boolean).length, 1);
    assert.match(t, /^\[shufi\] /); assert.match(t, /offer in ONE short line/); assert.match(t, /Do not block/);
    assert.match(t, /stop reminding me/); assert.match(t, /~\/\.shufi\/security-check\.on/);
    assert.ok(t.length < 600, 'short: ' + t.length);
  }
  assert.match(on, /security-check skill/); assert.match(off, /\/security-review/);
});

// ------------------------------------------------------------------ the hook, as a process
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-sec-'));
const sid = () => 's' + crypto.randomBytes(4).toString('hex');
const prompt = (text, session = sid()) => JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: session, cwd: '/tmp', prompt: text });
function mkEnv(extra = {}) {
  const home = tmp();
  return { home, env: { PATH: process.env.PATH, HOME: home, JARVIS_STATE_DIR: path.join(home, '.state'), ...extra } };
}
const optIn = (home) => { fs.mkdirSync(path.join(home, '.shufi'), { recursive: true }); fs.writeFileSync(path.join(home, '.shufi', 'security-check.on'), ''); };
function run(env, input = '') {
  const t0 = performance.now();
  const r = spawnSync(process.execPath, [HOOK], { input, env, encoding: 'utf8', timeout: 10000 });
  return { code: r.status, out: r.stdout, err: r.stderr, ms: performance.now() - t0 };
}

test('hook: OFF by default, silent and writes nothing, even on "deploy it"', () => {
  const { home, env } = mkEnv();
  for (const p of ['deploy it', 'תעלה את האתר לאוויר']) {
    const r = run(env, prompt(p));
    assert.equal(r.code, 0); assert.equal(r.out, ''); assert.equal(r.err, '');
  }
  assert.deepEqual(fs.readdirSync(home), [], 'HOME untouched, no state dir');
});

test('hook: opted in by ~/.shufi/security-check.on, fires once per session, English and Hebrew', () => {
  const { home, env } = mkEnv();
  optIn(home);
  const s = sid();
  const first = run(env, prompt('ok, deploy it', s));
  assert.equal(first.code, 0); assert.match(first.out, /^\[shufi\] The user may be about to ship/);
  assert.equal(run(env, prompt('push to prod', s)).out, '', 'not again in the same session');
  assert.match(run(env, prompt('בוא נעלה לאוויר')).out, /about to ship/, 'a new session gets it once');
  assert.equal(run(env, prompt('please add a README section')).out, '');
  assert.equal(run(env, prompt('תבדוק אבטחה לפני שאני מעלה לאוויר')).out, '', 'already asking: the skill handles it');
  assert.equal(run(env, prompt('<task-notification>deploy it</task-notification>')).out, '', 'machine turns are skipped');
  assert.equal(run(env, prompt('/deploy now')).out, '', 'slash commands are skipped');
});

test('hook: env JARVIS_SECURITY_CHECK=1 turns it on, =0 wins over the file', () => {
  const { home, env } = mkEnv();
  assert.match(run({ ...env, JARVIS_SECURITY_CHECK: '1' }, prompt('deploy it')).out, /about to ship/);
  optIn(home);
  assert.equal(run({ ...env, JARVIS_SECURITY_CHECK: '0' }, prompt('deploy it')).out, '');
});

test('hook: names the skill when it is switched on, else /security-review', () => {
  const { home, env } = mkEnv({ JARVIS_SECURITY_CHECK: '1' });
  const root = path.join(home, 'plugin');
  assert.match(run({ ...env, CLAUDE_PLUGIN_ROOT: root }, prompt('deploy it')).out, /built-in \/security-review/);
  fs.mkdirSync(path.join(root, 'skills', 'security-check'), { recursive: true });
  fs.writeFileSync(path.join(root, 'skills', 'security-check', 'SKILL.md'), '---\nname: security-check\n---\n');
  assert.match(run({ ...env, CLAUDE_PLUGIN_ROOT: root }, prompt('deploy it')).out, /security-check skill/);
});

test('hook: fails open (bad stdin, empty stdin, unwritable state dir) and always exits 0', () => {
  const { env } = mkEnv({ JARVIS_SECURITY_CHECK: '1' });
  for (const input of ['', 'not json', '{"prompt": 5}', '[]']) {
    const r = run(env, input); assert.equal(r.code, 0, input); assert.equal(r.out, ''); assert.equal(r.err, '');
  }
  const r = run({ ...env, JARVIS_STATE_DIR: '/dev/null/x' }, prompt('deploy it'));
  assert.equal(r.code, 0); assert.match(r.out, /about to ship/, 'no state: still reminds');
  // no session id: once per day, keyed by date, not one shared marker for a week
  const { env: e2 } = mkEnv({ JARVIS_SECURITY_CHECK: '1' });
  const noSid = JSON.stringify({ hook_event_name: 'UserPromptSubmit', cwd: '/tmp', prompt: 'deploy it' });
  assert.match(run(e2, noSid).out, /about to ship/); assert.equal(run(e2, noSid).out, '');
  assert.deepEqual(fs.readdirSync(e2.JARVIS_STATE_DIR), ['ship-nosession-' + new Date().toISOString().slice(0, 10)]);
});

test('hook: registered for UserPromptSubmit through the shim, with a 3 s timeout', () => {
  const m = JSON.parse(read('.claude-plugin/plugin.json'));
  const h = m.hooks.UserPromptSubmit.flatMap((g) => g.hooks).find((x) => /ship-check\.mjs/.test(x.command));
  assert.ok(h); assert.equal(h.timeout, 3);
  assert.equal(h.command, 'sh "${CLAUDE_PLUGIN_ROOT}/bin/shufi-node" --hook "${CLAUDE_PLUGIN_ROOT}/hooks/ship-check.mjs"');
});

const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
test('speed: p50 under 200ms per call, off and on (node process start included)', () => {
  const { home, env } = mkEnv();
  const N = 15, rows = {};
  rows['ship-check, off (default)'] = Array.from({ length: N }, () => run(env, prompt('deploy it')).ms);
  optIn(home);
  rows['ship-check, on, no match'] = Array.from({ length: N }, () => run(env, prompt('please add a README section')).ms);
  rows['ship-check, on, match (EN)'] = Array.from({ length: N }, () => run(env, prompt('push to prod')).ms);
  rows['ship-check, on, match (HE)'] = Array.from({ length: N }, () => run(env, prompt('תעלה את האתר לאוויר')).ms);
  for (const [k, xs] of Object.entries(rows)) console.log('  ' + k.padEnd(32) + 'p50 ' + pct(xs, 0.5).toFixed(1).padStart(6) + '   p95 ' + pct(xs, 0.95).toFixed(1).padStart(6));
  for (const [k, xs] of Object.entries(rows)) assert.ok(pct(xs, 0.5) < 200, k + ' p50 ' + pct(xs, 0.5).toFixed(1) + 'ms');
});
