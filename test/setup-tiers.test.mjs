// Setup page: the three tiers (Basic one press, Recommended extras as cards, Advanced opt-in),
// the "Step X of Y" counter with Back / Next, and the key flow (open the exact page, paste, Check).
//   node --test test/setup-tiers.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const page = fs.readFileSync(path.join(ROOT, 'setup', 'page.html'), 'utf8');
const server = fs.readFileSync(path.join(ROOT, 'setup', 'server.mjs'), 'utf8');
const skills = JSON.parse(fs.readFileSync(path.join(ROOT, 'setup', 'skills-catalog.json'), 'utf8')).skills;
const I18N = new Function(page.slice(page.indexOf('const I18N = {'), page.indexOf('\nfunction tr(')).replace(/^const I18N = /, 'return ').replace(/;\s*$/, ''))();

function startServer(hubExisting) {
  return new Promise((resolve, reject) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-tier-'));
    const hub = path.join(home, 'hub');
    if (hubExisting) hubExisting(hub);
    const child = spawn(process.execPath, [path.join(ROOT, 'setup', 'server.mjs')], {
      env: { PATH: process.env.PATH, HOME: home, JARVIS_HUB: hub, JARVIS_NO_OPEN: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    let buf = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('server did not start')); }, 15000);
    child.stdout.on('data', (d) => {
      buf += d;
      const m = buf.match(/http:\/\/127\.0\.0\.1:(\d+)\/\?t=([0-9a-f]+)/);
      if (m) { clearTimeout(timer); resolve({ child, base: `http://127.0.0.1:${m[1]}`, token: m[2], home, hub }); }
    });
  });
}
const call = (s, p, body) => fetch(s.base + p, { method: body === undefined ? 'GET' : 'POST', headers: { 'x-jarvis-token': s.token, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

test('tiers: Basic is one big button with the approved label; the old memory / skills / tools steps became Basics, Extras, Advanced', () => {
  assert.equal(I18N.he.basicsBtn, 'התקן הכול הבסיסי');
  assert.equal(I18N.en.basicsBtn, 'Install the basics');
  assert.equal(page.split('להתקין הכול').length - 1, 1, 'the existing "install everything" label still appears exactly once');
  assert.match(page, /case 'basics': return st === 'ok' \? \{\} : \{ pri: \{ l: tr\('basicsBtn'\), run: doNest, big: true \} \}/, 'the big button runs the one setup-all call');
  assert.match(page, /async function doNest\(\)[\s\S]{0,400}post\('\/api\/setup-all'/);
  assert.match(page, /return \['machine', 'basics', 'extras', 'advanced'\]\.concat\(/, 'the Shufi edition walks the three tiers');
  const defs = page.match(/const STEP_DEFS = \{([\s\S]*?)\n\};/)[1];
  assert.match(defs, /basics: \{[^}]*tier: 'basic'/);
  assert.match(defs, /extras: \{[^}]*optional: true, tier: 'extras'/);
  assert.match(defs, /advanced: \{[^}]*optional: true, tier: 'advanced'/);
  for (const l of ['en', 'he']) for (const k of ['s_basics', 's_extras', 's_advanced', 'tier_basic', 'tier_extras', 'tier_advanced', 'SAY_basics', 'DONE_basics', 'SAY_extras', 'SAY_advanced', 'MORE_basics', 'MORE_extras', 'MORE_advanced']) assert.ok(I18N[l][k], `${l}.${k}`);
});

test('navigation: "Step X of Y" in both languages, visible Back and Next, and a done / optional / stop-here note', () => {
  assert.equal(I18N.en.stepOf.replace('{0}', '2').replace('{1}', '6'), 'Step 2 of 6');
  assert.equal(I18N.he.stepOf.replace('{0}', '2').replace('{1}', '6'), 'שלב 2 מתוך 6');
  assert.equal(I18N.he.navBack, 'חזרה');
  assert.equal(I18N.he.navNext, 'הבא');
  assert.match(I18N.he.nStop, /אפשר לעצור כאן ולחזור/);
  assert.match(I18N.en.nStop, /stop here and come back later/);
  assert.match(page, /id="nav-back"/); assert.match(page, /id="nav-next"/); assert.match(page, /id="stepof"/);
  assert.match(page, /\$\('#stepof'\)\.textContent = tr\('stepOf', i \+ 1, n\)/, 'the counter is computed from the real step list');
  // every step id has its "what is optional here" line, so the note is never empty
  for (const id of ['machine', 'basics', 'extras', 'advanced', 'phone', 'finish', 'memory', 'skills', 'tools', 'workspace']) for (const l of ['en', 'he']) assert.ok(I18N[l]['nOpt_' + id], `${l}.nOpt_${id}`);
  // the footer (note + Back / Next) is sticky, and frozen with the rest while the link is down
  assert.match(page, /\.stepfoot\{position:sticky;inset-block-end:0/);
  assert.match(page, /'#rightcol', '#stepfoot'\]\.forEach/);
  // the arrows flip in Hebrew
  assert.match(page, /:root\[dir="rtl"\] \.stepnav \.btn svg\{transform:scaleX\(-1\)\}/);
});

test('served page carries the counter and the Back / Next buttons', async () => {
  const s = await startServer();
  try {
    const html = await (await fetch(`${s.base}/?t=${s.token}&lang=he`)).text();
    for (const id of ['nav-back', 'nav-next', 'stepof', 'stepnote']) assert.ok(html.includes(`id="${id}"`), id);
  } finally { s.child.kill(); }
});

// The extras rules are pure functions of the catalog fields: run the page's own code against a made-up catalog.
function loadRules(items) {
  const pick = (name, endMark) => { const a = page.indexOf(name); return page.slice(a, page.indexOf(endMark, a)); };
  const code = pick('function itemState(it)', '\nfunction topicsData()') + '\n' + pick('const NOT_AS_EXTRA', '/* Where to get each key');
  return new Function('allItems', `${code}\nreturn { itemState, needsKey, needsSignIn, oneClick, isRecommended, extraItems, handItems, etaOf };`)(() => items);
}
const mk = (kind, id, raw, extra = {}) => ({ key: kind + ':' + id, kind, id, name: id, desc: '', cat: raw.category || 'core', sub: null, raw, ...extra });

test('extras: what is recommended, what needs a key or a sign-in, and the time, all come from catalog fields', () => {
  const items = [
    mk('skill', 'default-skill', { default: true, requires: [], enabled: false }),                      // basics, never an extra
    mk('skill', 'keyed', { requires: ['SOME_KEY'], enabled: false }),                                   // an extra with a key
    mk('skill', 'plain-optional', { requires: [], enabled: false }),                                    // not recommended: reachable in Advanced
    mk('skill', 'voice', { requires: ['ELEVENLABS_API_KEY'], enabled: false }),                         // lives in the phone step
    mk('skill', 'external', { requires: [], install: ['npx something'] }),                              // needs a command: Advanced
    mk('tool', 'mcp-default', { kind: 'mcp', default: true, state: 'not-connected', can_connect: true }),
    mk('tool', 'cli-featured', { kind: 'cli', featured: true, state: 'missing', can_install: true }),
    mk('tool', 'cli-no-installer', { kind: 'cli', default: true, state: 'no-installer', can_install: false }),
    mk('tool', 'cli-signin', { kind: 'cli', default: true, state: 'missing', can_install: true, after: 'Sign in once: gh auth login' }),
    mk('tool', 'tool-key', { kind: 'mcp', default: true, state: 'not-connected', can_connect: true, mcp: { header_secret: true } }),
    mk('tool', 'ready-default', { kind: 'cli', default: true, state: 'ready' }),
  ];
  const R = loadRules(items);
  const ids = (l) => l.map((i) => i.id);
  assert.deepEqual(ids(R.extraItems()).sort(), ['cli-featured', 'keyed', 'mcp-default', 'ready-default', 'tool-key']);
  assert.deepEqual(ids(R.handItems()).sort(), ['cli-no-installer', 'cli-signin', 'external']);
  const by = (id) => items.find((i) => i.id === id);
  assert.equal(R.needsKey(by('keyed')), true);
  assert.equal(R.needsKey(by('tool-key')), true, 'a connector that wants a key header');
  assert.equal(R.needsKey(by('cli-featured')), false);
  assert.equal(R.needsSignIn(by('cli-signin')), true);
  assert.equal(R.etaOf(by('keyed')), 'eta_3'); assert.equal(R.etaOf(by('mcp-default')), 'eta_1');
  assert.equal(R.etaOf(by('cli-featured')), 'eta_2'); assert.equal(R.etaOf(by('plain-optional')), 'eta_0');
  for (const l of ['en', 'he']) for (const k of ['eta_0', 'eta_1', 'eta_2', 'eta_3', 'b_key', 'b_sign', 'b_none', 'f_xTime']) assert.ok(I18N[l][k], `${l}.${k}`);
  // no catalog id decides a badge: the only ids the extras rules name are the ones that live elsewhere
  // (voice in the phone step, local-voice in its own Advanced part)
  const rules = page.slice(page.indexOf('const NOT_AS_EXTRA'), page.indexOf('/* Where to get each key'));
  const named = [...rules.matchAll(/'([a-z0-9-]{3,})'/g)].map((m) => m[1]).filter((x) => !['skill', 'tool', 'mcp', 'workspace', 'eta_0', 'eta_1', 'eta_2', 'eta_3', 'installed', 'blocked', 'missing', 'external', 'manual', 'no-installer', 'plugin'].includes(x));
  assert.deepEqual(named, ['voice', 'local-voice']);
});

test('keys: every key a skill asks for has a guide (exact https address + one line in both languages)', () => {
  const guide = new Function(page.slice(page.indexOf('const KEY_GUIDE = {'), page.indexOf('};', page.indexOf('const KEY_GUIDE = {')) + 2).replace('const KEY_GUIDE =', 'return') )();
  const wanted = new Set(skills.flatMap((s) => s.requires || []));
  for (const name of [...wanted, 'TELEGRAM_BOT_TOKEN']) {
    assert.ok(guide[name], `no guide for ${name}`);
    assert.match(guide[name].url, /^https:\/\/[a-z0-9.-]+\//, name);
    for (const l of ['en', 'he']) assert.ok(I18N[l]['kg_' + name], `${l}.kg_${name}`);
  }
  assert.match(page, /target: '_blank', rel: 'noopener', textContent: tr\('k_open', g\.site\)/, 'the page opens in a new tab');
  assert.match(page, /post\('\/api\/secret\/check', \{ name, value \}\);[\s\S]{0,400}post\('\/api\/secret', \{ name, value \}\)/, 'check first, then save');
  assert.match(page, /post\('\/api\/secret\/check', \{ name: 'TELEGRAM_BOT_TOKEN', value \}\)[\s\S]{0,400}post\('\/api\/telegram-token'/, 'the Telegram token is checked before it is saved');
  assert.equal(I18N.he.k_check, 'בדוק'); assert.equal(I18N.en.k_check, 'Check');
  assert.match(page, /type: 'password', placeholder: tr\('f_paste'\)/, 'a key is never shown on screen');
  assert.ok(!/telling the user to edit|nano |open the terminal to/i.test(page));
});

test('server: /api/secret/check judges the shape without the network, never saves, and refuses unknown names', async () => {
  const name = [...new Set(skills.flatMap((s) => s.requires || []))].find((n) => n === 'FAL_KEY') || skills.flatMap((s) => s.requires || [])[0];
  assert.ok(name, 'the catalog has at least one key name');
  const s = await startServer();
  try {
    const check = async (n, v) => { const r = await call(s, '/api/secret/check', { name: n, value: v }); return { status: r.status, body: await r.json() }; };
    assert.equal((await check('NOT_A_KEY', 'x'.repeat(20))).status, 400);
    assert.equal((await check(name, '')).status, 400);
    assert.deepEqual((await check(name, 'short')).body, { ok: true, verdict: 'invalid', reason: 'shape' });
    assert.equal((await check(name, 'has a space in the middle ' + 'x'.repeat(10))).body.verdict, 'invalid');
    assert.equal((await check('TELEGRAM_BOT_TOKEN', 'not-a-token-at-all-not-a-token')).body.verdict, 'invalid', 'a Telegram token has its own shape');
    if (name === 'FAL_KEY') assert.equal((await check(name, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee:' + 'f'.repeat(32))).body.verdict, 'format', 'no online check exists for this one: only the shape is claimed');
    assert.ok(!fs.existsSync(path.join(s.hub, '.env')), 'checking saves nothing');
  } finally { s.child.kill(); }
});

test('server: a saved key lands in the hub .env with mode 0600 (even over an older, looser file), the state names it, and never shows the value', async () => {
  const name = skills.flatMap((s) => s.requires || [])[0];
  const secret = 'sk-test-' + 'abcdef0123456789'.repeat(2);
  const s = await startServer((hub) => { fs.mkdirSync(hub, { recursive: true }); fs.writeFileSync(path.join(hub, '.env'), 'OTHER=1\n', { mode: 0o644 }); });
  try {
    const bad = await call(s, '/api/secret', { name, value: 'has space ' + secret });
    assert.equal(bad.status, 400, 'a key with a space in it is refused');
    const ok = await call(s, '/api/secret', { name, value: secret });
    assert.equal(ok.status, 200);
    const env = path.join(s.hub, '.env');
    assert.equal(fs.statSync(env).mode & 0o777, 0o600, 'owner-only');
    const text = fs.readFileSync(env, 'utf8');
    assert.match(text, new RegExp(`^${name}=${secret}$`, 'm')); assert.match(text, /^OTHER=1$/m);
    const state = await (await call(s, '/api/state')).json();
    assert.ok(state.secrets_set.includes(name));
    assert.ok(!JSON.stringify(state).includes(secret), 'the value is never reported back');
  } finally { s.child.kill(); }
});

test('safety: nothing installs on load, no microphone, never an "OS", never Claude-Code-only', () => {
  assert.ok(page.indexOf('(async () => {\n  paintStatic()') > 0, 'the boot block is where the test looks');
  const boot = page.slice(page.indexOf('(async () => {\n  paintStatic()'));
  assert.ok(!/installRows\(|doNest\(|setup-all|\/api\/tools\/(install|connect)|\/api\/skills'/.test(boot), 'the boot code only reads');
  assert.ok(!/getUserMedia|mediaDevices|SpeechRecognition|webkitSpeechRecognition/.test(page), 'the page never asks for the microphone');
  for (const l of ['en', 'he']) for (const [k, v] of Object.entries(I18N[l])) {
    const t = Array.isArray(v) ? v.flat(3).join(' ') : String(v);
    assert.ok(!/\bOS\b/.test(t) && !/only for Claude Code/i.test(t) && !/Claude Code only/i.test(t), `${l}.${k}`);
  }
  assert.ok(!/\bJarvis OS\b/.test(page));
});

test('hebrew-first: the items a first-time user meets (kit + extras) have Hebrew names and no jargon', () => {
  const he = new Function(page.slice(page.indexOf('const ITEM_HE = {'), page.indexOf('};', page.indexOf('const ITEM_HE = {')) + 2).replace('const ITEM_HE =', 'return'))();
  const kit = skills.filter((s) => s.default && !s.install);
  // A skill added to the catalog later simply shows its English text until someone adds it here: only a low coverage fails.
  const covered = kit.filter((sk) => he['skill:' + sk.id]).length;
  assert.ok(covered / kit.length >= 0.7, `only ${covered} of ${kit.length} kit skills have a Hebrew name`);
  for (const [k, [name, desc]] of Object.entries(he)) {
    assert.match(name + desc, /[֐-׿]|GitHub|Obsidian|NotebookLM|Supabase|Vercel/, k);
    assert.ok(!/\bhub\b|\bnest\b|Node\.js|\bBun\b|git identity|\bbrew\b|\bOS\b/i.test(name + desc), k);
  }
});

test('install all is the first and main press, and takes only what needs nothing else from the person', () => {
  assert.match(page, /pri: \{ l: tr\('installAll'\), run: doAll, big: true \}, sec: \{ l: tr\('allPick'\), run: doScan \}/);
  assert.match(page, /const autoAll = \(\) => allItems\(\)\.filter\(goalAuto\)/);
  assert.ok(!/scrollbar-width:none/.test(page), 'a hidden scrollbar hides options');
});
