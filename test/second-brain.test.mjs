// A person who already uses Claude (own skills, settings, CLAUDE.md) presses the one Basics button:
// the second brain is built, and nothing of theirs is touched. Real subprocess, throwaway HOME,
// no `claude` on PATH (so no network and no tool connections).
//   node --test test/second-brain.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const sums = (dir) => Object.fromEntries(walk(dir).map((f) => [path.relative(dir, f), crypto.createHash('sha1').update(fs.readFileSync(f)).digest('hex')]));

function fixture() {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-sb-')));
  const bin = path.join(home, '..', path.basename(home) + '-bin');
  fs.mkdirSync(bin);
  fs.symlinkSync(process.execPath, path.join(bin, 'node'));
  const cl = path.join(home, '.claude');
  fs.mkdirSync(path.join(cl, 'skills', 'done'), { recursive: true });
  fs.mkdirSync(path.join(cl, 'skills', 'my-recipes'), { recursive: true });
  fs.writeFileSync(path.join(cl, 'skills', 'done', 'SKILL.md'), '---\nname: done\ndescription: their own done\n---\nHERS\n');
  fs.writeFileSync(path.join(cl, 'skills', 'my-recipes', 'SKILL.md'), '---\nname: my-recipes\ndescription: recipes\n---\n');
  fs.writeFileSync(path.join(cl, 'settings.json'), '{"model":"sonnet","permissions":{"allow":["Bash(ls:*)"]}}\n');
  fs.writeFileSync(path.join(cl, 'CLAUDE.md'), '# My notes\nCall me Sam.\n');
  fs.writeFileSync(path.join(home, '.claude.json'), '{"mcpServers":{"mine":{"command":"echo"}}}\n');
  return { home, bin };
}
const run = ({ home, bin }, args) => spawnSync(process.execPath, [path.join(ROOT, 'setup', 'agent.mjs'), ...args], {
  encoding: 'utf8', timeout: 60000,
  env: { PATH: bin + ':/usr/bin:/bin', HOME: home, JARVIS_NO_OPEN: '1', SHUFI_TTY: 'none' },
});

test('Basics builds the second brain (notes, inbox, wiki) and the CLAUDE.md block, and leaves their own files alone', () => {
  const fx = fixture();
  const before = sums(path.join(fx.home, '.claude'));
  const beforeJson = fs.readFileSync(path.join(fx.home, '.claude.json'), 'utf8');
  const r = run(fx, ['setup']);
  assert.match(r.stdout, /✓ Building your second brain/, r.stdout + r.stderr);
  const hub = path.join(fx.home, 'Jarvis');
  for (const f of ['MEMORY.md', 'knowledge/index.md', 'raw/README.md', 'wiki/index.md', 'working-rules.md']) {
    assert.ok(fs.existsSync(path.join(hub, f)), f + ' exists');
  }
  const md = fs.readFileSync(path.join(fx.home, '.claude', 'CLAUDE.md'), 'utf8');
  assert.ok(md.startsWith('# My notes\nCall me Sam.\n'), 'her text is kept byte for byte at the top');
  assert.equal((md.match(/shufi-memory:begin/g) || []).length, 1);
  assert.ok(fs.existsSync(path.join(fx.home, '.claude', 'CLAUDE.md.shufi-bak')), 'a backup of her CLAUDE.md');
  assert.equal(fs.readFileSync(path.join(fx.home, '.claude', 'CLAUDE.md.shufi-bak'), 'utf8'), '# My notes\nCall me Sam.\n');
  const after = sums(path.join(fx.home, '.claude'));
  for (const [f, h] of Object.entries(before)) if (f !== 'CLAUDE.md') assert.equal(after[f], h, f + ' unchanged');
  assert.equal(fs.readFileSync(path.join(fx.home, '.claude.json'), 'utf8'), beforeJson, 'her MCP config is not touched without claude on PATH');
});

test('Basics twice: the second run changes nothing, and a hand edit of MEMORY.md survives', () => {
  const fx = fixture();
  run(fx, ['setup']);
  const hub = path.join(fx.home, 'Jarvis');
  fs.appendFileSync(path.join(hub, 'MEMORY.md'), '\n- [Mine](mine.md) - written by hand\n');
  const snap = sums(fx.home);
  const r = run(fx, ['setup']);
  assert.match(r.stdout, /✓ Building your second brain/, r.stdout + r.stderr);
  const now = sums(fx.home);
  for (const f of Object.keys(snap)) {
    if (f.includes('.git/') || f.endsWith('jarvis-config.json') || f.includes('reports/')) continue;
    assert.equal(now[f], snap[f], f + ' unchanged by the second run');
  }
  assert.match(fs.readFileSync(path.join(hub, 'MEMORY.md'), 'utf8'), /written by hand/);
});

test('the setup page names the new step in both languages', () => {
  const page = fs.readFileSync(path.join(ROOT, 'setup', 'page.html'), 'utf8');
  assert.match(page, /SETUP_STEP_KEYS = \['folder', 'brain'/);
  assert.equal((page.match(/f_st_brain:/g) || []).length, 2);
});

test('git: on a Mac, the developer-tools stub at /usr/bin/git counts as missing and is never run', () => {
  const s = fs.readFileSync(path.join(ROOT, 'setup', 'server.mjs'), 'utf8');
  assert.match(s, /\/usr\/bin\/git[\s\S]{0,200}xcode-select/);
  assert.match(s, /hasCommand\('git'\) \? runCommand\('git', \['--version'\]\)/);
});

test('Install Shufi.command: English by default, offers Hebrew before installing anything, "n" installs nothing', () => {
  const cmd = path.join(ROOT, 'Install Shufi.command');
  const src = fs.readFileSync(cmd, 'utf8');
  assert.match(src, /For Hebrew, type h/);
  assert.match(src, /button returned:עברית/);
  assert.match(src, /h \| H \| he \| HE \| He \| עברית\) yes=1; SHUFI_LANG=he/);
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-cmd-')));
  const r = spawnSync('sh', [cmd], { input: 'n\n', encoding: 'utf8', env: { PATH: '/usr/bin:/bin', HOME: home, SHUFI_NO_DIALOG: '1', SHUFI_NO_CLEAR: '1' } });
  assert.match(r.stdout, /Nothing was installed/);
  assert.deepEqual(fs.readdirSync(home), [], 'nothing written anywhere');
});

test('start-here: finds her existing projects, writes the index once, lists new projects, never overwrites', () => {
  const fx = fixture();
  run(fx, ['setup']);
  const hub = path.join(fx.home, 'Jarvis');
  const a = path.join(fx.home, 'Documents', 'garden'); const b = path.join(fx.home, 'Documents', 'recipes');
  fs.mkdirSync(a, { recursive: true }); fs.mkdirSync(b, { recursive: true });
  fs.writeFileSync(path.join(b, 'CLAUDE.md'), '# recipes\n');
  fs.writeFileSync(path.join(fx.home, '.claude.json'), JSON.stringify({ projects: { [a]: {}, '/tmp/scratch': {}, [fx.home]: {}, [path.join(fx.home, 'gone')]: {} } }));
  const sess = path.join(fx.home, '.claude', 'projects', '-x'); fs.mkdirSync(sess, { recursive: true });
  fs.writeFileSync(path.join(sess, 's.jsonl'), JSON.stringify({ type: 'user', cwd: b }) + '\n');
  const script = path.join(ROOT, 'skills', 'start-here', 'scripts', 'projects.mjs');
  const go = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { PATH: fx.bin, HOME: fx.home } });
  const r = go();
  assert.match(r.stdout, /Found 2 project\(s\)/, r.stdout + r.stderr);
  const idx = fs.readFileSync(path.join(hub, 'projects', 'index.md'), 'utf8');
  assert.match(idx, /\*\*garden\*\*/); assert.match(idx, /\*\*recipes\*\*.*has a CLAUDE\.md/);
  assert.ok(!/scratch|gone/.test(idx), 'temp and missing folders are not listed');
  assert.ok(fs.existsSync(path.join(hub, '.start-here-done')));
  const mem = fs.readFileSync(path.join(hub, 'MEMORY.md'), 'utf8');
  assert.equal((mem.match(/projects\/index\.md/g) || []).length, 1);
  go(); assert.equal((fs.readFileSync(path.join(hub, 'MEMORY.md'), 'utf8').match(/projects\/index\.md/g) || []).length, 1, 'second run adds no second line');
  const n = go('--new', 'My shop');
  assert.match(n.stdout, /Created ~\/Jarvis\/projects\/My-shop/);
  fs.writeFileSync(path.join(hub, 'projects', 'My-shop', 'CLAUDE.md'), 'EDITED');
  assert.match(go('--new', 'My shop').stdout, /Already there, left as is/);
  assert.equal(fs.readFileSync(path.join(hub, 'projects', 'My-shop', 'CLAUDE.md'), 'utf8'), 'EDITED');
  assert.match(fs.readFileSync(path.join(hub, 'projects', 'index.md'), 'utf8'), /## Created here\n- \*\*My-shop\*\*/);
  go(); assert.match(fs.readFileSync(path.join(hub, 'projects', 'index.md'), 'utf8'), /My-shop/, 'a refresh keeps what was created');
  assert.match(fs.readFileSync(path.join(hub, 'CLAUDE.md'), 'utf8'), /\.start-here-done/, 'the Jarvis folder tells Claude to run start-here on the first chat');
});

test('Install-all extras: the free optional skills switch on from a copy of the plugin; paid, account and brew-only ones stay off', () => {
  const fx = fixture();
  const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-plugin-'));
  fs.cpSync(ROOT, copy, { recursive: true, filter: (s) => !/\/(\.git|node_modules)(\/|$)/.test(s) });
  const r = spawnSync(process.execPath, [path.join(copy, 'setup', 'agent.mjs'), 'setup', '--extras', '--json'], {
    encoding: 'utf8', timeout: 90000,
    env: { PATH: fx.bin + ':/usr/bin:/bin', HOME: fx.home, JARVIS_NO_OPEN: '1', SHUFI_TTY: 'none' },
  });
  const out = JSON.parse(r.stdout);
  const ex = out.steps.find((st) => st.id === 'extras');
  assert.ok(ex && ex.ok, r.stdout + r.stderr);
  for (const id of ['charles-ux-animation', 'playwright-cli', 'knowledge-pack', 'preflight', 'security-check', 'release-watch']) {
    assert.ok(ex.detail.skills.includes(id), id + ' on');
    assert.ok(fs.existsSync(path.join(copy, 'skills', id, 'SKILL.md')), id + ' is loadable');
  }
  for (const id of ['voice', 'connect-app', 'local-voice', 'recall', 'obsidian-cli', 'video-download']) {
    assert.ok(!fs.existsSync(path.join(copy, 'skills', id)), id + ' stays off (key, account, app or Homebrew needed)');
  }
  assert.ok(ex.detail.skipped.some((x) => /^context7: claude CLI not found/.test(x)), 'a tool that needs claude says why it was skipped: ' + ex.detail.skipped);
  // the repo itself was not touched
  assert.ok(!fs.existsSync(path.join(ROOT, 'skills', 'voice')) && !fs.existsSync(path.join(ROOT, 'skills', 'preflight')));
});

test('first chat in the Jarvis folder: the session-start hook asks for start-here once, and only there', () => {
  const fx = fixture();
  run(fx, ['setup']);
  const hub = path.join(fx.home, 'Jarvis');
  const hook = (cwd) => spawnSync(process.execPath, [path.join(ROOT, 'hooks', 'session-start.mjs')], {
    cwd, input: '{}', encoding: 'utf8', env: { PATH: fx.bin, HOME: fx.home },
  }).stdout;
  assert.match(hook(hub), /First chat in the memory folder[\s\S]*shufi:start-here/);
  assert.doesNotMatch(hook(fx.home), /First chat/, 'not in any other folder');
  fs.writeFileSync(path.join(hub, '.start-here-done'), 'x\n');
  assert.doesNotMatch(hook(hub), /First chat/, 'not once the skill has run');
});
