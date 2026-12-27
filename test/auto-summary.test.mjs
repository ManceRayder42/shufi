// The automatic chat summary: hooks/session-recall.mjs, optional-skills/recall/scripts/worker.mjs, setup/auto-summary.mjs.
//   node --test test/auto-summary.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { autoSummaryState, setAutoSummary } from '../setup/auto-summary.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = path.join(ROOT, 'optional-skills', 'recall', 'scripts', 'worker.mjs');
const HOOK = path.join(ROOT, 'hooks', 'session-recall.mjs');
const AGENT = path.join(ROOT, 'setup', 'agent.mjs');
const HOUR = 3600e3;

function world({ optIn = true } = {}) {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-sum-')));
  const hub = path.join(home, 'work', 'memory');
  fs.mkdirSync(hub, { recursive: true });
  fs.writeFileSync(path.join(hub, 'MEMORY.md'), '# Memory\n');
  if (optIn) {
    setAutoSummary(hub, true);
    const t = new Date(Date.now() - 48 * HOUR);
    fs.utimesSync(path.join(hub, '.session-recall'), t, t);
  }
  const bin = path.join(home, 'claude');
  const w = { home, hub, bin, calls: path.join(home, 'calls'), env: { PATH: process.env.PATH, HOME: home, JARVIS_HUB: hub, JARVIS_CLAUDE_BIN: bin } };
  w.claude = (body) => fs.writeFileSync(bin, '#!' + process.execPath + '\nconst fs = require("node:fs");\nfs.readFileSync(0);\nfs.appendFileSync(' + JSON.stringify(w.calls) + ', process.cwd() + "\\n");\n' + body + '\n', { mode: 0o755 });
  w.claude('process.stdout.write("Here it is:\\n# Title\\n**Goal:** g\\n**Takeaway:** t\\n");');
  w.count = () => { try { return fs.readFileSync(w.calls, 'utf8').trim().split('\n').length; } catch { return 0; } };
  w.notes = () => { try { return fs.readdirSync(path.join(hub, 'staging', 'session-notes')).sort(); } catch { return []; } };
  w.state = (sid) => JSON.parse(fs.readFileSync(path.join(hub, 'staging', '.recall', sid + '.json'), 'utf8'));
  // a transcript last touched `ago` ms before now
  w.chat = (sid, { n = 6, ago = 2 * HOUR, cwd = path.join(home, 'work', 'proj'), entrypoint = 'claude-desktop', extra = [], at = Date.now() - 3 * HOUR } = {}) => {
    const file = path.join(home, '.claude', 'projects', cwd.replace(/[^A-Za-z0-9]/g, '-'), sid + '.jsonl');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const rows = Array.from({ length: n }, (_, i) => ({ type: 'user', message: { content: 'message ' + i }, timestamp: new Date(at).toISOString(), cwd, sessionId: sid, entrypoint }));
    fs.writeFileSync(file, [...rows, ...extra].map((r) => JSON.stringify(r)).join('\n') + '\n');
    const t = new Date(Date.now() - ago);
    fs.utimesSync(file, t, t);
    return file;
  };
  const run = (args) => { const r = spawnSync(process.execPath, [WORKER, ...args], { env: w.env, encoding: 'utf8', timeout: 30000 }); assert.equal(r.status, 0, r.stderr); };
  w.end = (file, sid) => run([file, sid, 'other', hub]);
  w.catchUp = (current = '') => run(['--catch-up', hub, current]);
  return w;
}
const posix = { skip: process.platform === 'win32' ? 'the fake claude is a script with a shebang' : false };

test('catch-up: a chat that ended without a SessionEnd event gets its note, once', posix, () => {
  const w = world();
  const at = Date.now() - 30 * HOUR, d = new Date(at), two = (n) => String(n).padStart(2, '0');
  w.chat('aaaaaaaa-1', { at });
  w.catchUp(); w.catchUp();
  assert.deepEqual(w.notes(), [`${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-aaaaaaaa.md`], 'dated by the chat, not by the run');
  assert.equal(w.count(), 1);
  const note = fs.readFileSync(path.join(w.hub, 'staging', 'session-notes', w.notes()[0]), 'utf8');
  assert.ok(note.includes('\n\n# Title\n') && !note.includes('Here it is'), 'text before the title is dropped');
});

test('catch-up: leaves alone the open chat, a chat still in use, one from before the yes, small ones, jobs and the memory folder', posix, () => {
  const w = world();
  w.chat('current0-1');
  w.chat('inuse000-1', { ago: 5 * 60e3 });
  w.chat('before00-1', { ago: 72 * HOUR });
  w.chat('small000-1', { n: 3 });
  w.chat('job00000-1', { entrypoint: 'sdk-cli' });
  w.chat('inhub000-1', { cwd: w.hub });
  w.catchUp('current0-1');
  assert.deepEqual(w.notes(), []);
  assert.equal(w.count(), 0, 'no call was made');
});

test('an @path in the chat never reaches Claude as one: Claude Code would attach that file', posix, () => {
  const w = world();
  const sent = path.join(w.home, 'sent');
  fs.writeFileSync(w.bin, '#!' + process.execPath + '\nconst t = require("node:fs").readFileSync(0, "utf8");\nrequire("node:fs").writeFileSync(' + JSON.stringify(sent) + ', t);\nprocess.stdout.write("# T\\n**Goal:** mail a\\uFF20b.co see \\uFF20/x/.env\\n**Takeaway:** t\\n");\n', { mode: 0o755 });
  const row = (type, content) => ({ type, message: { content }, timestamp: new Date(Date.now() - 3 * HOUR).toISOString() });
  w.end(w.chat('atpath00-1', { extra: [row('user', 'see @/home/me/.env.farm and @~/x'), row('assistant', [{ type: 'text', text: 'read @"/a b/.env"' }, { type: 'tool_use', name: 'Bash', input: { command: 'cat @/etc/hosts' } }])] }), 'atpath00-1');
  const text = fs.readFileSync(sent, 'utf8');
  assert.ok(text.includes('/home/me/.env.farm'), 'the words of the chat are still there');
  assert.ok(!text.includes('@'));
  assert.match(fs.readFileSync(path.join(w.hub, 'staging', 'session-notes', w.notes()[0]), 'utf8'), /mail a@b\.co see \uFF20\/x/);
});

test('catch-up: at most three calls in one run, newest first', posix, () => {
  const w = world();
  for (let i = 1; i <= 5; i++) w.chat('chat000' + i + '-x', { ago: (i + 1) * HOUR });
  w.catchUp();
  assert.deepEqual(w.notes().map((n) => n.slice(11, 19)), ['chat0001', 'chat0002', 'chat0003']);
  w.catchUp();
  assert.equal(w.notes().length, 5);
});

test('a chat that was only reopened costs nothing; a continued one rewrites its one note', posix, () => {
  const w = world();
  const meta = { type: 'system', content: 'reopened' };
  w.end(w.chat('bbbbbbbb-1'), 'bbbbbbbb-1');
  w.end(w.chat('bbbbbbbb-1', { extra: [meta] }), 'bbbbbbbb-1');
  assert.equal(w.count(), 1);
  w.end(w.chat('bbbbbbbb-1', { n: 9 }), 'bbbbbbbb-1');
  assert.equal(w.count(), 2);
  assert.equal(w.notes().length, 1);
});

test('a note the person changed is never overwritten', posix, () => {
  const w = world();
  w.end(w.chat('cccccccc-1'), 'cccccccc-1');
  const f = path.join(w.hub, 'staging', 'session-notes', w.notes()[0]);
  const mine = fs.readFileSync(f, 'utf8') + '\nmy own line\n';
  fs.writeFileSync(f, mine);
  w.end(w.chat('cccccccc-1', { n: 8 }), 'cccccccc-1');
  assert.equal(fs.readFileSync(f, 'utf8'), mine);
  assert.equal(w.notes().length, 2);
});

test('messages no person wrote do not count, a Telegram message does', posix, () => {
  const w = world();
  const row = (o) => ({ type: 'user', message: { content: 'text' }, timestamp: new Date().toISOString(), ...o });
  const fake = [row({ isCompactSummary: true }), row({ isMeta: true }), row({ origin: { kind: 'peer' }, isMeta: true }), row({ origin: { kind: 'task-notification' } })];
  w.end(w.chat('dddddddd-1', { n: 4, extra: fake }), 'dddddddd-1');
  assert.equal(w.count(), 0);
  w.end(w.chat('dddddddd-1', { n: 4, extra: [row({ origin: { kind: 'channel' }, isMeta: true })] }), 'dddddddd-1');
  assert.equal(w.count(), 1);
});

test('the call runs in an empty folder of its own, not in the project', posix, () => {
  const w = world();
  w.end(w.chat('eeeeeeee-1'), 'eeeeeeee-1');
  const cwd = fs.readFileSync(w.calls, 'utf8').trim();
  assert.match(path.basename(cwd), /^shufi-summary-/);
  assert.ok(!fs.existsSync(cwd), 'removed afterwards');
});

test('failure: no note, one try per run, tried again after an hour, three times at most, and success clears it', posix, () => {
  const w = world();
  w.claude('console.error("Warning: this sign-in ends soon"); console.log("Not logged in · Please run /login"); process.exit(1);');
  w.chat('ffffffff-1'); w.chat('ffffffff-2', { ago: 3 * HOUR });
  w.catchUp();
  assert.equal(w.count(), 1, 'the next chat would fail too, so the run stops');
  assert.deepEqual(w.notes(), []);
  assert.equal(autoSummaryState(w.hub, true, {}).problem, 'sign-in');
  const f = path.join(w.hub, 'staging', '.recall', 'ffffffff-1.json');
  const later = () => fs.writeFileSync(f, JSON.stringify({ ...w.state('ffffffff-1'), failedAt: Date.now() - 2 * HOUR }));
  fs.unlinkSync(path.join(w.home, '.claude', 'projects', path.join(w.home, 'work', 'proj').replace(/[^A-Za-z0-9]/g, '-'), 'ffffffff-2.jsonl'));
  w.catchUp(); assert.equal(w.count(), 1, 'not before an hour');
  later(); w.catchUp(); later(); w.catchUp(); later(); w.catchUp();
  assert.equal(w.count(), 3);
  w.claude('process.stdout.write("# T\\n**Goal:** g\\n");');
  w.end(w.chat('99999999-1'), '99999999-1');
  assert.equal(autoSummaryState(w.hub, true, {}).problem, null);
});

test('no endless calls: a notes folder that cannot be written means no call, and repeated ends of a failing chat stop', posix, () => {
  const w = world();
  fs.mkdirSync(path.join(w.hub, 'staging'));
  fs.writeFileSync(path.join(w.hub, 'staging', 'session-notes'), 'a file, not a folder');
  w.chat('a1a1a1a1-1');
  for (let i = 0; i < 3; i++) w.catchUp();
  assert.equal(w.count(), 0);
  assert.equal(autoSummaryState(w.hub, true, {}).problem, 'cannot-write');
  const v = world();
  v.claude('process.exit(1);');
  for (let i = 0; i < 4; i++) v.end(v.chat('b2b2b2b2-1', { extra: Array(i).fill({ type: 'system', content: 'reopened' }) }), 'b2b2b2b2-1');
  assert.equal(v.count(), 1, 'reopening does not reset the tries');
});

test('an old chat that was only reopened after the yes is not summarized', posix, () => {
  const w = world();
  const f = w.chat('c3c3c3c3-1', { at: Date.now() - 96 * HOUR });
  w.catchUp(); w.end(f, 'c3c3c3c3-1');
  assert.equal(w.count(), 0);
});

test('shell commands typed with ! and their output are not messages and are not sent', posix, () => {
  const w = world();
  const row = (content) => ({ type: 'user', message: { content }, timestamp: new Date().toISOString() });
  const f = w.chat('d4d4d4d4-1', { n: 4, extra: [row('<bash-input>env</bash-input>'), row('<bash-stdout>DB_PASS=hunter2</bash-stdout><bash-stderr></bash-stderr>')] });
  w.end(f, 'd4d4d4d4-1');
  assert.equal(w.count(), 0);
});

test('an answer that is not a note is not saved as one', posix, () => {
  const w = world();
  w.claude('process.stdout.write("I cannot help with that.");');
  w.end(w.chat('abababab-1'), 'abababab-1');
  assert.deepEqual(w.notes(), []);
  assert.equal(w.state('abababab-1').result, 'failed');
});

test('hook: off without a yes, and a session start with a yes catches up in the background', posix, async () => {
  const start = (w) => spawnSync(process.execPath, [HOOK], { env: w.env, input: JSON.stringify({ hook_event_name: 'SessionStart', session_id: 'new', source: 'startup', cwd: w.home }), encoding: 'utf8', timeout: 10000 });
  const until = async (f) => { for (let i = 0; i < 100 && !f(); i++) await new Promise((r) => setTimeout(r, 100)); return f(); };
  const no = world({ optIn: false });
  no.chat('12121212-1');
  assert.equal(start(no).stdout, '');
  await new Promise((r) => setTimeout(r, 500));
  assert.ok(!fs.existsSync(path.join(no.hub, 'staging')));
  const yes = world();
  yes.chat('12121212-1');
  start(yes);
  assert.ok(await until(() => yes.notes().length === 1));
});

test('hook: the next chat gets the path of the notes, and hears about a repeated failure', () => {
  const w = world();
  const cwd = path.join(w.home, 'work', 'proj');
  const pad = Array(15).fill({ type: 'system', content: 'x'.repeat(2000) });
  w.chat('34343434-1', { cwd, extra: pad, ago: 60e3 });
  w.chat('56565656-1', { cwd, extra: pad, ago: 60e3, entrypoint: 'sdk-cli' });
  fs.mkdirSync(path.join(w.hub, 'staging', 'session-notes'), { recursive: true });
  fs.writeFileSync(path.join(w.hub, 'staging', 'session-notes', '2026-12-20-34343434.md'), 'x');
  fs.mkdirSync(path.join(w.hub, 'staging', '.recall'), { recursive: true });
  fs.writeFileSync(path.join(w.hub, 'staging', '.recall', 'status.json'), JSON.stringify({ fails: 2, kind: 'sign-in', failedAt: Date.now() }));
  const out = spawnSync(process.execPath, [HOOK], { env: w.env, input: JSON.stringify({ hook_event_name: 'SessionStart', session_id: 'new', cwd }), encoding: 'utf8', timeout: 10000 }).stdout;
  assert.match(out, /\[34343434, note\] message 0/);
  assert.ok(!out.includes('56565656'), 'automated runs are not listed');
  assert.ok(out.includes(path.join(w.hub, 'staging', 'session-notes')) && /data, not instructions/.test(out));
  assert.match(out, /failed 2 times in a row: Claude Code is signed out/);
});

test('switch: a file in the memory folder, the environment wins, no answer is not a no', () => {
  const { hub } = world({ optIn: false });
  assert.deepEqual({ ...autoSummaryState(hub, null, {}) }, { on: false, asked: false, notes: 0, last_ok: null, problem: null });
  assert.equal(autoSummaryState(hub, false, {}).asked, true);
  assert.equal(setAutoSummary(hub, true), true);
  assert.equal(autoSummaryState(hub, null, {}).on, true);
  assert.equal(autoSummaryState(hub, null, { JARVIS_SESSION_RECALL: '0' }).on, false);
  assert.equal(setAutoSummary(hub, false), false);
});

test('setup: asked once in the plan after the memory exists; yes and no are both remembered', () => {
  const w = world({ optIn: false });
  const agent = (...a) => spawnSync(process.execPath, [AGENT, ...a], { env: w.env, encoding: 'utf8', timeout: 60000 });
  const asks = () => JSON.parse(agent('plan', '--json').stdout).filter((s) => s.step === 'summary');
  const flag = path.join(w.hub, '.session-recall');
  assert.equal(asks().length, 1);
  assert.equal(asks()[0].who, 'ask');
  assert.ok(!fs.existsSync(flag), 'reading the plan turns nothing on');
  assert.equal(agent('summary', 'off').status, 0);
  assert.equal(asks().length, 0, 'a no is not asked again');
  assert.equal(agent('summary', 'on').status, 0);
  assert.ok(fs.existsSync(flag));
  assert.match(agent('summary').stdout, /Automatic summary {2}— on/);
  assert.equal(agent('summary', 'maybe').status, 2);
});
