// Goal bundles (setup/goal-bundles.json): cards above the tree, one per goal, and the Find Skills extra.
//   node --test test/goal-bundles.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const page = fs.readFileSync(path.join(ROOT, 'setup', 'page.html'), 'utf8');
const skills = JSON.parse(fs.readFileSync(path.join(ROOT, 'setup', 'skills-catalog.json'), 'utf8')).skills;
const tools = JSON.parse(fs.readFileSync(path.join(ROOT, 'setup', 'tools-catalog.json'), 'utf8')).tools;
const goals = JSON.parse(fs.readFileSync(path.join(ROOT, 'setup', 'goal-bundles.json'), 'utf8')).goals;
const I18N = new Function(page.slice(page.indexOf('const I18N = {'), page.indexOf('\nfunction tr(')).replace(/^const I18N = /, 'return ').replace(/;\s*$/, ''))();

test('goal bundles: 4-5 goals, Hebrew and English text, and only existing catalog ids', () => {
  assert.ok(goals.length >= 4 && goals.length <= 5, 'four or five goals');
  const known = new Set([...skills.map((s) => 'skill:' + s.id), ...tools.map((t) => 'tool:' + t.id)]);
  const ids = new Set();
  for (const g of goals) {
    assert.match(g.id, /^[a-z-]+$/); assert.ok(!ids.has(g.id), 'unique id ' + g.id); ids.add(g.id);
    for (const f of ['name', 'gives', 'eta']) for (const l of ['he', 'en']) assert.ok(g[f] && typeof g[f][l] === 'string' && g[f][l].trim(), `${g.id}.${f}.${l}`);
    assert.ok(g.items.length >= 3, g.id + ' has items');
    assert.equal(new Set(g.items).size, g.items.length, g.id + ' lists each item once');
    for (const ref of g.items) assert.ok(known.has(ref), `${g.id}: ${ref} is not in a catalog`);
    assert.ok(!g.items.includes('tool:telegram') && !g.items.includes('skill:voice'), 'phone and voice stay in their own step');
  }
  const he = goals.map((g) => g.name.he);
  for (const want of ['תדריך בוקר', 'מחקר', 'יצירת תוכן', 'עיצוב אתרים']) assert.ok(he.includes(want), want);
  assert.ok(he.some((n) => /פיתוח|קוד/.test(n)), 'a coding goal');
  // the morning card promises what you can ask once apps are connected, never a briefing that ships by itself
  const m = goals.find((g) => g.name.he === 'תדריך בוקר');
  assert.match(m.gives.he, /אחרי שמחברים/); assert.match(m.gives.en, /Once mail and calendar are connected/);
  for (const l of ['en', 'he']) for (const k of ['g_head', 'g_lead', 'g_inside', 'g_conf', 'g_conf1', 'g_btn', 'g_pressDone', 'g_cmd', 'f_xCmd', 'f_xSrc']) assert.ok(I18N[l][k], `${l}.${k}`);
});

// Run the page's own rules against a made-up catalog.
function loadGoalRules(items) {
  const pick = (name, endMark) => { const a = page.indexOf(name); assert.ok(a >= 0, name); return page.slice(a, page.indexOf(endMark, a)); };
  const code = [
    pick('function itemState(it)', '\nfunction topicsData()'),
    pick('const NOT_AS_EXTRA', '/* Where to get each key'),
    pick('const goalItems', '\nconst goalTxt'),
  ].join('\n');
  const tr = (k, ...v) => k + (v.length ? ':' + v.join(',') : '');
  return new Function('allItems', 'tr', `const itemByKey = (key) => allItems().find((i) => i.key === key);\n${code}\nreturn { goalSplit, goalWhy, isRecommended, extraItems, handItems };`)(() => items, tr);
}
const mk = (kind, id, raw) => ({ key: kind + ':' + id, kind, id, name: id, desc: '', cat: raw.category || 'core', sub: null, raw });

test('goal press: installs only what needs no key, no sign-in and no OK; the rest is listed with its reason', () => {
  const items = [
    mk('skill', 'plain', { requires: [], enabled: false }),
    mk('skill', 'on', { requires: [], enabled: true }),
    mk('skill', 'keyed', { requires: ['SOME_KEY'], enabled: false }),
    mk('skill', 'external', { requires: [], install: ['npx something'] }),
    mk('skill', 'blocked', { requires: [], enabled: false, precondition_met: false, requires_tool: 'Obsidian' }),
    mk('tool', 'cli', { kind: 'cli', state: 'missing', can_install: true }),
    mk('tool', 'mcp', { kind: 'mcp', state: 'not-connected', can_connect: true }),
    mk('tool', 'signin', { kind: 'cli', state: 'missing', can_install: true, after: 'Sign in once: gh auth login' }),
    mk('tool', 'solo', { kind: 'plugin', state: 'missing', can_install: true, solo: true, approve_in_browser: true }),
    mk('tool', 'tool-key', { kind: 'mcp', state: 'not-connected', can_connect: true, mcp: { header_secret: true } }),
    mk('tool', 'no-installer', { kind: 'cli', state: 'no-installer', can_install: true }),
    mk('tool', 'manual', { kind: 'cli', state: 'missing', can_install: false }),
  ];
  const R = loadGoalRules(items);
  const g = { id: 'g', items: items.map((i) => i.key).concat('skill:not-in-catalog') };
  const sp = R.goalSplit(g), ids = (l) => l.map((i) => i.id).sort();
  assert.deepEqual(ids(sp.auto), ['cli', 'mcp', 'plain'], 'the press');
  assert.deepEqual(ids(sp.confirm), ['blocked', 'external', 'keyed', 'manual', 'no-installer', 'signin', 'solo', 'tool-key'], 'confirmed one by one');
  assert.equal(sp.items.length, items.length, 'an unknown ref is dropped');
  const why = (id) => R.goalWhy(items.find((i) => i.id === id));
  assert.equal(why('keyed'), 'b_key'); assert.equal(why('tool-key'), 'b_key'); assert.equal(why('signin'), 'b_sign');
  assert.equal(why('solo'), 'b_browser'); assert.equal(why('external'), 'g_cmd'); assert.equal(why('blocked'), 'needsFirst:Obsidian');
  assert.equal(why('manual'), 'f_aByHand');
  // nothing left for the press but confirm items remain: not "installed"
  const only = R.goalSplit({ items: ['skill:on', 'skill:keyed'] });
  assert.equal(only.auto.length, 0); assert.equal(only.confirm.length, 1);
  assert.match(page, /const \{ items, auto, confirm \} = goalSplit\(g\), done = !auto\.length && !confirm\.length;/, 'a card is done only when nothing waits');
});

test('goal cards: one press goes through installRows with the press list only; confirm items open their own detail', () => {
  assert.match(page, /<section id="goals" aria-labelledby="goals-h" hidden><\/section>\s*<div id="scenewrap"/, 'the row sits above the tree');
  assert.match(page, /installRows\(goalSplit\(g\)\.auto, goalTxt\(g\.name\)\)/);
  assert.match(page, /b\.addEventListener\('click', \(\) => openDetail\(it\.key\)\)/);
  assert.match(page, /b\.disabled = !auto\.length \|\| installing;/, 'the button is off while anything installs');
  assert.match(page, /const GOAL_STEPS = new Set\(\['extras', 'skills'\]\)/);
  assert.match(page, /function repaint\(\) \{[^\n]*renderGoals\(\)/, 'repainted with the step');
  assert.match(page, /function patchRows\(\) \{[\s\S]{0,500}renderGoals\(\);/, 'repainted during an install');
  assert.ok(!/data-item[^\n]*gitem|dataset\.item = it\.key;\s*\n[^\n]*gcard/.test(page), 'goal rows never carry data-item (patchRows would replace them with tree rows)');
});

test('Find Skills: a recommended external row, MIT from Vercel, with the verified command and a say example', () => {
  const f = skills.find((s) => s.id === 'find-skills');
  assert.ok(f, 'in the catalog');
  assert.equal(f.license, 'MIT'); assert.equal(f.author, 'Vercel, Inc.');
  assert.match(f.note, /Copyright \(c\) 2026 Vercel, Inc\./);
  assert.match(f.url, /^https:\/\/github\.com\/vercel-labs\/skills\//);
  assert.deepEqual(f.install, ['npx skills add vercel-labs/skills --skill find-skills -g -y -a claude-code codex cursor']);
  assert.equal(f.recommended, true); assert.equal(f.default, false);
  for (const l of ['he', 'en']) assert.equal(f.say[l].length, 2, 'say ' + l);
  assert.ok(!fs.existsSync(path.join(ROOT, 'skills', 'find-skills')) && !fs.existsSync(path.join(ROOT, 'optional-skills', 'find-skills')), 'not bundled');
  assert.match(fs.readFileSync(path.join(ROOT, 'NOTICE.md'), 'utf8'), /\*\*Find Skills\*\*[\s\S]{0,300}Copyright \(c\) 2026 Vercel, Inc\./);
  // the extras rules put it on a card, and keep a plain external row in Advanced
  const items = [mk('skill', 'find-skills', f), mk('skill', 'other-external', { requires: [], install: ['npx x'] })];
  const R = loadGoalRules(items);
  assert.deepEqual(R.extraItems().map((i) => i.id), ['find-skills']);
  assert.deepEqual(R.handItems().map((i) => i.id), ['other-external']);
  assert.match(page, /if \(st === 'external'\) \{[\s\S]{0,300}\(it\.raw\.install \|\| \[\]\)\.map\(copyCmd\)/, 'the card copies the command, it never runs it');
  assert.match(page, /extraItems\(\)\.filter\(\(i\) => itemState\(i\) !== 'external'\)/, 'never counted as not-installed in the step status');
});

test('server: /api/goals serves the bundles, behind the token, with only known refs', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-goals-'));
  const child = spawn(process.execPath, [path.join(ROOT, 'setup', 'server.mjs')], {
    env: { PATH: process.env.PATH, HOME: home, JARVIS_HUB: path.join(home, 'hub'), JARVIS_NO_OPEN: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const { base, token } = await new Promise((resolve, reject) => {
      let buf = ''; const t = setTimeout(() => reject(new Error('server did not start')), 15000);
      child.stdout.on('data', (d) => { buf += d; const m = buf.match(/http:\/\/127\.0\.0\.1:(\d+)\/\?t=([0-9a-f]+)/); if (m) { clearTimeout(t); resolve({ base: `http://127.0.0.1:${m[1]}`, token: m[2] }); } });
    });
    assert.equal((await fetch(base + '/api/goals')).status, 403, 'no token, no data');
    const r = await fetch(base + '/api/goals', { headers: { 'x-jarvis-token': token } });
    assert.equal(r.status, 200);
    const body = await r.json();
    assert.equal(body.ok, true);
    assert.deepEqual(body.goals.map((g) => g.id), goals.map((g) => g.id));
    assert.deepEqual(body.goals.map((g) => g.items), goals.map((g) => g.items), 'every ref resolves, so none is dropped');
    const html = await (await fetch(`${base}/?t=${token}&lang=he`)).text();
    assert.ok(html.includes('id="goals"'));
  } finally { child.kill(); fs.rmSync(home, { recursive: true, force: true }); }
});
