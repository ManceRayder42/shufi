// Phase 2 of easy setup: the Composio "connect your apps" card and the connect-app skill,
// the part-by-part summary (doctor + page), and the "say -> what happens" table.
//   node --test test/setup-phase2.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { computeLayers, layersText, LAYERS } from '../setup/layers.mjs';
import { sayTable, sayTableHe, withTable } from '../scripts/say-table.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const page = read('setup/page.html');
const server = read('setup/server.mjs');
const skills = JSON.parse(read('setup/skills-catalog.json')).skills;
const tools = JSON.parse(read('setup/tools-catalog.json')).tools;
const I18N = new Function(page.slice(page.indexOf('const I18N = {'), page.indexOf('\nfunction tr(')).replace(/^const I18N = /, 'return ').replace(/;\s*$/, ''))();

// ---- Composio + connect-app --------------------------------------------------
test('composio: a recommended extra, never in the one-button setup, names from the upstream marketplace.json', () => {
  const c = tools.find((t) => t.id === 'composio');
  assert.ok(c, 'composio in tools-catalog');
  assert.equal(c.kind, 'plugin');
  assert.equal(c.recommended, true);
  assert.ok(!c.default && !c.featured, 'never default or featured: the basics button must not install it');
  assert.deepEqual(c.plugin, { marketplace: 'ComposioHQ/composio-plugin-cc', name: 'composio@composio' });
  assert.equal(c.detect.plugin, 'composio@composio');
  assert.equal(c.approve_in_browser, true);
  for (const l of ['en', 'he']) assert.match(c.cost[l], /10,000/, 'free-tier numbers shown on the card');
  assert.match(c.license, /MIT/);
  // setup-all only connects default mcp servers; a plugin is never part of it
  const all = server.slice(server.indexOf('async function handleSetupAll'), server.indexOf('async function handleSetupAll') + 4000);
  assert.match(all, /t\.kind === 'mcp' && t\.default/);
  // the install runs both commands from the catalog only, never from the request
  const inst = server.slice(server.indexOf("if (tool.kind === 'plugin') {\n    const pl"), server.indexOf('// cli / app\n  const row = toolStatus(tool);'));
  assert.match(inst, /\['plugin', 'marketplace', 'add', pl\.marketplace\]/);
  assert.match(inst, /\['plugin', 'install', pl\.name\]/);
  assert.doesNotMatch(inst, /body\.(marketplace|name|plugin)/);
  assert.doesNotMatch(server + read('optional-skills/connect-app/SKILL.md').replace(/Never run a `curl \| bash` installer yourself/, ''), /curl [^\n]*\| *(ba)?sh/, 'no curl | bash anywhere we run');
});

test('composio: the page offers it as a one-click extra with an "approve in the browser" badge, and Hebrew text', () => {
  const pick = (name, endMark) => { const a = page.indexOf(name); return page.slice(a, page.indexOf(endMark, a)); };
  const code = pick('function itemState(it)', '\nfunction topicsData()') + '\n' + pick('const NOT_AS_EXTRA', '/* Where to get each key');
  const raw = { ...tools.find((t) => t.id === 'composio'), state: 'missing', can_install: true };
  const it = { key: 'tool:composio', kind: 'tool', id: 'composio', name: raw.name, desc: '', cat: 'apps', sub: null, raw };
  const R = new Function('allItems', `${code}\nreturn { isRecommended, needsSignIn, etaOf, approvesInBrowser };`)(() => [it]);
  assert.equal(R.isRecommended(it), true);
  assert.equal(R.needsSignIn(it), false);
  assert.equal(R.approvesInBrowser(it), true);
  assert.equal(R.etaOf(it), 'eta_1');
  for (const l of ['en', 'he']) for (const k of ['b_browser', 'f_xBrowser']) assert.ok(I18N[l][k], `${l}.${k}`);
  assert.match(page, /'tool:composio': \['לחבר את האפליקציות שלכם/);
  assert.match(page, /'skill:connect-app': \[/);
  assert.match(page, /cats: \['core', 'apps'\]/, 'the apps category lands on a topic');
});

test('connect-app: an original optional skill that finds the app, gives the link, does one harmless read, records it', () => {
  const md = read('optional-skills/connect-app/SKILL.md');
  assert.match(md, /^---\nname: connect-app\n/);
  assert.match(md, /composio@composio/);
  assert.match(md, /composio link/);
  assert.match(md, /harmless read/i);
  assert.match(md, /connections\.md/);
  assert.match(md, /Never (send|sends)/i);
  const e = skills.find((s) => s.id === 'connect-app');
  assert.ok(e && !e.default && !e.install && e.category === 'apps');
  assert.match(read('NOTICE.md'), /Composio plugin\*\* — MIT \("Copyright \(c\) 2026 Composio"\)/);
});

// ---- part by part --------------------------------------------------------------
const snap = (over = {}) => ({
  cfg: { hub: '/Users/x/jarvis-hub', hub_exists: true, hub_recorded: true },
  preflight: [{ id: 'claude', ok: true, detail: '2.1' }],
  skills: [{ id: 'a', default: true, enabled: true }, { id: 'b', default: false, enabled: false }, { id: 'ext', install: ['x'] }],
  tools: [{ id: 'git', kind: 'cli', default: true, state: 'ready' }, { id: 'pw', kind: 'mcp', default: true, state: 'ready' }],
  ...over,
});

test('layers: five parts in order, ready / to set up / broken, and the totals line in both languages', () => {
  const ok = computeLayers(snap(), 'en');
  assert.deepEqual(ok.layers.map((l) => l.id), LAYERS);
  assert.deepEqual(ok.counts, { ready: 5, setup: 0, broken: 0 });
  assert.equal(ok.summary, '5 ready, 0 to set up, 0 broken');
  assert.match(ok.layers[1].line, /~\/jarvis-hub/, 'home folder shortened');

  const fresh = computeLayers(snap({ cfg: {}, preflight: [{ id: 'claude', ok: false, detail: 'not found' }], skills: [], tools: [{ id: 'git', kind: 'cli', default: true, state: 'missing' }] }), 'he');
  assert.equal(fresh.summary, '0 מוכנים, 5 להגדיר, 0 שבורים', 'a fresh computer is "to set up", never "broken"');

  const bad = computeLayers(snap({ cfg: { hub: '/x', hub_exists: false, hub_recorded: true }, skills: [{ id: 'a', default: true, enabled: true, damaged: true }], brain: 'hook' }), 'he');
  assert.equal(bad.counts.broken, 3);
  assert.match(bad.summary, /^2 מוכנים, 0 להגדיר, 3 שבורים$/);
  assert.equal(computeLayers(snap({ brain: 'signed-out' })).layers[0].state, 'setup');
  assert.equal(computeLayers(snap({ preflight: [{ id: 'claude', ok: false, detail: '1.0 (need 2.1)' }] })).layers[0].state, 'broken');
  assert.equal(computeLayers(snap({ tools: [] })).layers[4].state, 'setup', 'connections are optional: never broken');
  const text = layersText(bad);
  assert.equal(text.split('\n').length, 6);
  for (const w of ['nest', 'hub', 'Node.js', 'MCP', 'git identity', 'Bun']) assert.doesNotMatch((text + layersText(ok)).replace(/[~/][^ \n]*/g, ''), new RegExp('\\b' + w + '\\b'), w);
});

test('layers: GET /api/layers and `agent.mjs layers` print the same summary on a fresh HOME', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-ly-'));
  const env = { PATH: process.env.PATH, HOME: home, JARVIS_NO_OPEN: '1' };
  const r = spawnSync(process.execPath, [path.join(ROOT, 'setup', 'agent.mjs'), 'layers', '--json', '--lang', 'he', '--brain', 'signed-out'], { env, encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  const j = JSON.parse(r.stdout);
  assert.deepEqual(j.layers.map((l) => l.id), LAYERS);
  assert.equal(j.layers[0].state, 'setup');
  assert.equal(j.layers[1].state, 'setup', 'no memory yet');
  assert.match(j.summary, /^\d מוכנים, \d להגדיר, 0 שבורים$/);
  const t = spawnSync(process.execPath, [path.join(ROOT, 'setup', 'agent.mjs'), 'layers'], { env, encoding: 'utf8', timeout: 30000 });
  assert.match(t.stdout, /Memory: to set up\./);
  assert.match(t.stdout, /\d ready, \d to set up, 0 broken/);
  // the server refuses an unknown brain value by ignoring it
  assert.match(server, /\['ready', 'missing', 'old', 'signed-out', 'hook'\]\.includes\(brain\)/);
});

test('layers: the page shows the summary on the computer step and the finish step, from /api/layers', () => {
  assert.match(page, /layers: async \(\) => \{ state\.layers = await api\('\/api\/layers\?lang=' \+ LANG\); \}/);
  const machine = page.slice(page.indexOf('  machine() {'), page.indexOf('  basics() {'));
  const finish = page.slice(page.indexOf('  finish() {'), page.indexOf('function renderStepForm'));
  assert.match(machine, /layersBlock\(\)/);
  assert.match(finish, /layersBlock\(\)/);
  for (const l of ['en', 'he']) assert.ok(I18N[l].f_lyH, l);
});

test('launcher: doctor ends with the part-by-part totals (also before the plugin is installed)', () => {
  const sh = read('bin/shufi');
  assert.match(sh, /doctor_layers "\$brain"\n  return "\$bad"/, 'summary printed, exit code unchanged');
  assert.match(sh, /agent\.mjs" layers --lang "\$SHUFI_LANG" --brain "\$1"/);
  assert.match(sh, /מוכנים, \$s להגדיר, \$k שבורים/);
});

// ---- say -> what happens -------------------------------------------------------
test('say: every skill has a real phrase and what happens, in Hebrew and English, short and jargon-free', () => {
  for (const s of skills) {
    for (const l of ['he', 'en']) {
      assert.ok(Array.isArray(s.say && s.say[l]) && s.say[l].length === 2 && s.say[l].every((x) => typeof x === 'string' && x.trim()), `${s.id}.say.${l}`);
      assert.ok(s.say[l][1].length <= 80, `${s.id}.say.${l} result is short`);
      assert.doesNotMatch(s.say[l][1], /\b(hub|nest|MCP|CLI|Node\.js|Bun)\b/, `${s.id}.say.${l} jargon`);
    }
  }
});

test('say: shown on extras cards, in the skill detail, and as a table of the skills that are on in the finish step', () => {
  assert.equal(I18N.he.sayH, 'תגיד ← מה קורה');
  assert.equal(I18N.he.f_fSayH, 'תגיד ← מה קורה');
  const card = page.slice(page.indexOf('function extraCard(it)'), page.indexOf('function handCard(it)'));
  assert.match(card, /sayNode\(it\)/);
  assert.match(page.slice(page.indexOf('function detailNodes(it)'), page.indexOf('function detailNodes(it)') + 5000), /sayNode\(it\)/);
  const finish = page.slice(page.indexOf('  finish() {'), page.indexOf('function renderStepForm'));
  assert.match(finish, /itemState\(i\) === 'installed' && sayOf\(i\)/);
  assert.match(finish, /className: 'saytab'/);
});

test('say: the README table is generated from the catalog and up to date (fix: node scripts/say-table.mjs)', () => {
  const readme = read('README.md');
  assert.equal(withTable(readme, sayTable()), readme);
  assert.equal(withTable(readme, sayTableHe()), readme);
  const t = sayTable(), he = sayTableHe();
  for (const s of skills.filter((x) => !x.install)) assert.ok(t.includes('`' + s.id + '`') && he.includes('`' + s.id + '`'), s.id);
  assert.doesNotMatch(t, /[\u0590-\u05FF]/, 'the main table is English only');
  assert.match(he, /\| תגיד \| מה קורה \| מיומנות \|/);
  // English first: the Hebrew table lives in the lower "עברית" section, after the English one
  assert.ok(readme.indexOf('<!-- say-table:start -->') < readme.indexOf('\n## עברית\n'), 'English table first');
  assert.ok(readme.indexOf('\n## עברית\n') < readme.indexOf('<!-- say-table-he:start -->'), 'Hebrew table under the עברית heading');
  assert.ok(readme.indexOf('\n## Quick start') < readme.indexOf('\n## עברית\n'));
  for (const x of [t, he]) assert.doesNotMatch(x.replace(/<!-- say-table(-he)?:(start|end) -->/g, ''), /<[a-z]/, 'no raw < in the table (GitHub would eat it)');
});

// ---- the Composio press, end to end against a stub `claude` in a copy of the plugin --------
function pluginCopy() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-cp-'));
  for (const d of ['setup', 'skills', 'optional-skills']) fs.cpSync(path.join(ROOT, d), path.join(root, d), { recursive: true });
  return root;
}
function stubClaude(writesSettings) {
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-stub-'));
  const enable = writesSettings ? `mkdir -p "$HOME/.claude"; printf '{"enabledPlugins":{"composio@composio":true}}' > "$HOME/.claude/settings.json"` : ':';
  fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\necho "$*" >> "$HOME/claude-calls.log"\ncase "$1 $2" in "plugin install") ${enable} ;; esac\n[ "$1" = --version ] && echo "2.1.325 (Claude Code)"\nexit 0\n`, { mode: 0o755 });
  return bin;
}
function serve(root, bin) {
  return new Promise((resolve, reject) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-ch-'));
    const child = spawn(process.execPath, [path.join(root, 'setup', 'server.mjs')], { env: { PATH: bin + ':' + process.env.PATH, HOME: home, JARVIS_NO_OPEN: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let buf = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('server did not start')); }, 15000);
    child.stdout.on('data', (d) => { buf += d; const m = buf.match(/http:\/\/127\.0\.0\.1:(\d+)\/\?t=([0-9a-f]+)/); if (m) { clearTimeout(timer); resolve({ child, home, base: `http://127.0.0.1:${m[1]}`, token: m[2] }); } });
  });
}
const post = (s, p, body) => fetch(s.base + p, { method: 'POST', headers: { 'x-jarvis-token': s.token, 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => r.json());

test('composio press: runs the two catalog commands, switches on connect-app, and reports ready only when Claude Code lists it', async () => {
  const root = pluginCopy();
  const s = await serve(root, stubClaude(true));
  try {
    const r = await post(s, '/api/tools/install', { id: 'composio' });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.tool.state, 'ready');
    assert.deepEqual(r.skills_on, ['connect-app']);
    assert.ok(fs.existsSync(path.join(root, 'skills', 'connect-app', 'SKILL.md')), 'connect-app switched on with it');
    const calls = fs.readFileSync(path.join(s.home, 'claude-calls.log'), 'utf8');
    assert.match(calls, /^plugin marketplace add ComposioHQ\/composio-plugin-cc$/m);
    assert.match(calls, /^plugin install composio@composio$/m);
    // a second press changes nothing
    const again = await post(s, '/api/tools/install', { id: 'composio' });
    assert.equal(again.detail, 'Already installed');
  } finally { s.child.kill(); }
});

test('composio press: when Claude Code does not list the plugin afterwards, the card says so instead of "ready"', async () => {
  const s = await serve(pluginCopy(), stubClaude(false));
  try {
    const r = await post(s, '/api/tools/install', { id: 'composio' });
    assert.equal(r.ok, false);
    assert.match(r.error, /does not list it as on yet/);
    assert.notEqual(r.tool.state, 'ready');
  } finally { s.child.kill(); }
});

test('composio: `solo` keeps it out of every install-all and bundle button', () => {
  assert.equal(tools.find((t) => t.id === 'composio').solo, true);
  assert.match(page, /const installable = \(list\) => list\.filter\(\(i\) => itemState\(i\) === 'missing' && !i\.raw\.solo\);/);
  // and installRows itself drops it from any group of more than one, whatever the caller passes
  assert.match(page, /list = list\.filter\(\(i\) => itemState\(i\) === 'missing' && \(list\.length === 1 \|\| !i\.raw\.solo\)\);/);
});

test('launcher: `shufi doctor` with the plugin present prints the real part-by-part lines (Node path), and writes nothing', () => {
  const t = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-doc-')), home = path.join(t, 'home'), bin = path.join(t, 'bin');
  fs.mkdirSync(home); fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\ncase "$1 $2" in\n  "--version "*) echo "2.1.325 (Claude Code)";;\n  "auth status") echo '{"loggedIn": true}';;\n  "plugin list") echo '[{"id":"shufi@shufi","installPath":${JSON.stringify(ROOT)}}]';;\nesac\nexit 0\n`, { mode: 0o755 });
  fs.symlinkSync(process.execPath, path.join(bin, 'node'));
  for (const [lang, re] of [['he', /לפי חלקים:\n  ✓ מוח \(Claude Code\): מוכן\.[\s\S]*  · זיכרון: להגדיר\.[\s\S]*\n  \d מוכנים, \d להגדיר, 0 שבורים\n/], ['en', /Part by part:\n  ✓ Brain \(Claude Code\): ready\.[\s\S]*  · Memory: to set up\.[\s\S]*\n  \d ready, \d to set up, 0 broken\n/]]) {
    const r = spawnSync('sh', [path.join(ROOT, 'bin', 'shufi'), 'doctor'], { env: { HOME: home, PATH: bin + ':/usr/bin:/bin', SHUFI_LANG: lang }, encoding: 'utf8', timeout: 60000 });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, re, lang);
    assert.doesNotMatch(r.stdout, /after Shufi is installed|אחרי ששופי מותקן/, 'the Node path, not the fallback');
  }
  assert.deepEqual(fs.readdirSync(home), [], 'plain doctor changes nothing');
});
