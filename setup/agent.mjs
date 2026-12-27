#!/usr/bin/env node
// setup/agent.mjs -- the setup page, for agents.
//
// Everything a person can press on the /shufi-setup page, an agent can run
// from here: read the same checklist, create the memory, switch skills,
// install or connect tools. It does not re-implement any of it. It starts
// setup/server.mjs as a child, talks to the same loopback API the page uses
// (same token, same allowlists, same safety model), and stops it on exit --
// so the page and the agent can never disagree about what a step does.
//
// One rule the page can bend and this cannot: an agent never sees a secret.
// `connect` for a tool that needs a key reads it from the terminal with echo
// off, so the person types it and the agent only sees "connected" or not.
//
//   node setup/agent.mjs status [--json]
//   node setup/agent.mjs setup [--hub <path>] [--extras]   (--extras: also the free skills and tools marked `quick`)
//   node setup/agent.mjs skills [--json]
//   node setup/agent.mjs enable <skill-id>... | disable <skill-id>...
//   node setup/agent.mjs tools [--json]
//   node setup/agent.mjs install <tool-id>...
//   node setup/agent.mjs connect <tool-id>          (asks for a key on the TTY when one is needed)
//   node setup/agent.mjs obsidian <vault-path>
//   node setup/agent.mjs telegram [--all] [--name "My Assistant"]   (makes the Telegram bot itself through the person's own Chrome; --all also installs bun, waits for a Telegram Web sign-in and turns the phone link on)
//   node setup/agent.mjs plan [--json]              (what is left, in order, and who has to do it)
//   node setup/agent.mjs layers [--json] [--lang he|en] [--brain ready|missing|old|signed-out|hook]
//                                                   (one line per part, then "N ready, M to set up, K broken")
//   node setup/agent.mjs install-host codex|cursor  (wire Codex CLI or Cursor to the memory, skills and tools)
//   node setup/agent.mjs uninstall-host codex|cursor
//   node setup/agent.mjs host-status codex|cursor
//
// Exit code: 0 when the command did what it says, 1 when any part failed,
// 2 on bad usage.

import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { layersText } from './layers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const cmd = argv[0];
const json = argv.includes('--json');
const fromClipboard = argv.includes('--from-clipboard');
// --host codex|cursor (or JARVIS_HOST) points status/plan/connect at that host instead of Claude Code.
const hostIdx = argv.indexOf('--host');
const HOST = (hostIdx >= 0 ? argv[hostIdx + 1] : process.env.JARVIS_HOST) || '';
if (HOST && !/^(codex|cursor)$/.test(HOST)) { console.error('--host takes codex or cursor'); process.exit(2); }
const rest = argv.slice(1).filter((a, i, all) => a !== '--json' && a !== '--from-clipboard' && a !== '--host' && all[i - 1] !== '--host');
// Plan lines print an absolute command, so an agent (or a person) can run them
// from any directory without knowing where the plugin is installed.
// They go through bin/shufi-node so they also work where Node.js is only the private copy `shufi start` installed.
const SELF = 'sh "' + path.join(__dirname, '..', 'bin', 'shufi-node') + '" "' + path.join(__dirname, 'agent.mjs') + '"';

const USAGE = `usage: node setup/agent.mjs <command>
  status | plan | skills | tools          read the checklist (add --json for machine output)
  layers [--lang he|en]                   one line per part, then "N ready, M to set up, K broken"
  setup [--hub <path>] [--extras]         create the memory (inside the folder they already work in, else ~/Jarvis), history, default skills, free tools (--extras: and the free optional ones)
  summary [on|off]                        the automatic chat summary: show it, or save the person's yes or no
  enable <id>... | disable <id>...        switch skills
  install <id>...                         install programs from the Tools list
  connect <id> [--from-clipboard]         connect a connection (a key comes from a hidden prompt or the clipboard, never an argument)
  obsidian <vault-path>                   link the memory into an Obsidian vault
  telegram [--all] [--name <bot name>]    make the Telegram bot itself (Claude drives @BotFather in the person's signed-in Chrome), save its key, turn the phone link on (Mac)
  install-host <codex|cursor> [--mcp default|none|all|id,id] [--no-skills] [--no-hook] [--no-instructions]
                              [--skills link|copy] [--project <dir>] [--print-user-rule] [--dry-run]
                                          use Shufi from Codex CLI or Cursor (backs up what it edits; undo with uninstall-host)
  uninstall-host <codex|cursor> [--project <dir>] [--dry-run]
  host-status <codex|cursor> [--project <dir>]`;

if (!cmd || cmd === 'help' || cmd === '--help') { console.log(USAGE); process.exit(cmd ? 0 : 2); }

// ---- host adapters: files only, no server ------------------------------------
if (cmd === 'install-host' || cmd === 'uninstall-host' || cmd === 'host-status') {
  const hosts = await import('./hosts.mjs');
  const flag = (n) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined; };
  const host = rest[0];
  if (host === 'claude') {
    console.log('Claude Code uses the plugin itself, no host wiring needed:\n  claude plugin marketplace add ManceRayder42/shufi\n  claude plugin install shufi');
    process.exit(0);
  }
  if (!hosts.HOSTS.includes(host)) { console.error('usage: ' + cmd + ' <' + hosts.HOSTS.join('|') + '>\n\n' + USAGE); process.exit(2); }
  if (rest.includes('--print-user-rule')) { process.stdout.write(hosts.userRuleText()); process.exit(0); }
  const mcpFlag = flag('--mcp');
  const opts = {
    dryRun: rest.includes('--dry-run'),
    project: flag('--project'),
    mcp: mcpFlag === undefined ? 'default' : ['default', 'none', 'all'].includes(mcpFlag) ? mcpFlag : mcpFlag.split(',').filter(Boolean),
    skills: !rest.includes('--no-skills'),
    hook: !rest.includes('--no-hook'),
    instructions: !rest.includes('--no-instructions'),
    skillMode: flag('--skills'),
  };
  if (opts.skillMode && !['link', 'copy'].includes(opts.skillMode)) { console.error('--skills takes link or copy'); process.exit(2); }
  let code = 0;
  try {
    if (cmd === 'host-status') {
      const r = hosts.hostStatus(host, opts);
      if (json) console.log(JSON.stringify(r, null, 2));
      else r.rows.forEach((x) => line(x.ok, x.item, x.detail));
    } else {
      const r = cmd === 'install-host' ? hosts.installHost(host, opts) : hosts.uninstallHost(host, opts);
      if (json) console.log(JSON.stringify(r, null, 2));
      else {
        const mark = { created: '✓', updated: '✓', removed: '✓', unchanged: '·', skipped: '·', error: '✗' };
        const skills = r.actions.filter((a) => a.kind === 'skill');
        r.actions.filter((a) => a.kind !== 'skill').forEach((a) => console.log(`${mark[a.status]} ${a.kind}: ${a.status}  ${a.path}${a.detail ? '  — ' + a.detail : ''}`));
        if (skills.length) {
          const n = (st) => skills.filter((a) => a.status === st).length;
          console.log(`${skills.some((a) => a.status === 'error') ? '✗' : '✓'} skills: ${n('created')} created, ${n('updated')} updated, ${n('unchanged')} unchanged, ${n('removed')} removed, ${n('skipped')} skipped`);
          skills.filter((a) => a.status === 'skipped').forEach((a) => console.log('    skipped ' + a.path + ' — ' + a.detail));
        }
        if (opts.dryRun) console.log('(dry run: nothing was written)');
        if (cmd === 'install-host') { console.log('\nLimits on ' + host + ':'); hosts.GAPS[host].forEach((g) => console.log('  - ' + g)); }
      }
      if (!r.ok) code = 1;
    }
  } catch (e) { console.error('error: ' + e.message); code = 1; }
  process.exit(code);
}

// ---- the server, as a child ------------------------------------------------
function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, 'server.mjs')], { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, JARVIS_HOST: HOST, JARVIS_NO_OPEN: '1' } });
    let buf = '';
    const timer = setTimeout(() => reject(new Error('setup server did not start within 15s')), 15_000);
    child.stdout.on('data', (d) => {
      buf += d;
      const m = buf.match(/http:\/\/127\.0\.0\.1:(\d+)\/\?t=([0-9a-f]+)/);
      if (m) { clearTimeout(timer); resolve({ child, base: `http://127.0.0.1:${m[1]}`, token: m[2] }); }
    });
    child.on('exit', (code) => { clearTimeout(timer); reject(new Error('setup server exited early (code ' + code + ')')); });
  });
}

let srv;
async function api(p, body) {
  const res = await fetch(srv.base + p, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-jarvis-token': srv.token },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) throw new Error((data && (data.error || data.message)) || text || ('HTTP ' + res.status));
  return data;
}
// The server shuts itself down without a heartbeat; long installs would trip it.
let beat;
function keepAlive() { beat = setInterval(() => api('/api/heartbeat', {}).catch(() => {}), 3000); }

// ---- secrets: typed by the person, never seen by the caller --------------
// Two ways in, neither of which puts the key on a command line or in output:
// a hidden prompt on a real terminal, or the clipboard (for places like
// Claude Code's `!` prefix, which may not be a terminal). Never echoed.
function readClipboard() {
  const tries = process.platform === 'darwin' ? [['pbpaste', []]]
    : process.platform === 'win32' ? [['powershell', ['-NoProfile', '-Command', 'Get-Clipboard']]]
    : [['wl-paste', ['-n']], ['xclip', ['-selection', 'clipboard', '-o']], ['xsel', ['-b', '-o']]];
  for (const [c, a] of tries) {
    try { const v = execFileSync(c, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); if (v) return v; } catch { /* next */ }
  }
  throw new Error('the clipboard is empty or unreadable — copy the key first');
}
function readHidden(prompt) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      reject(new Error('this needs a key from a person. They copy the key, then run this same command with --from-clipboard (in Claude Code: type ! followed by the command).'));
      return;
    }
    process.stderr.write(prompt);
    const stdin = process.stdin;
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding('utf8');
    let value = '';
    const onData = (ch) => {
      if (ch === '\r' || ch === '\n' || ch === '\u0004') { stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); process.stderr.write('\n'); resolve(value.trim()); }
      else if (ch === '\u0003') { stdin.setRawMode(false); process.stderr.write('\n'); reject(new Error('cancelled')); }
      else if (ch === '\u007f') value = value.slice(0, -1);
      else value += ch;
    };
    stdin.on('data', onData);
  });
}

// ---- reading the checklist ------------------------------------------------
async function snapshot() {
  const [cfg, pf, sk, tl] = await Promise.all([
    api('/api/state'), api('/api/preflight?refresh=1'), api('/api/skills'), api('/api/tools'),
  ]);
  return { cfg, preflight: pf.checks || [], skills: sk.skills || [], tools: tl.tools || [] };
}

// The plan is the page's checklist turned into actions, each marked with who
// can do it: `agent` (run the command), `ask` (agent may run it after the
// person agrees -- it installs software), or `person` (needs a key, a login
// or an app only a human can operate).
function buildPlan(s, hostRows) {
  const steps = [];
  const badRequired = s.preflight.filter((c) => c.required && !c.ok);
  badRequired.forEach((c) => steps.push({ step: 'machine', who: 'person', what: 'Fix: ' + c.label, how: c.fix || c.detail }));
  // `setup` itself connects every recommended keyless connection, so before it
  // has run those are folded into its line instead of listed twice.
  const bySetup = (t) => !s.cfg.hub_exists && t.kind === 'mcp' && t.default && !t.secret;
  if (!s.cfg.hub_exists) {
    const also = s.tools.filter((t) => t.state !== 'ready' && bySetup(t)).map((t) => t.name);
    steps.push({ step: 'memory', who: 'agent', what: 'Create the memory in ' + s.cfg.hub + ', turn on default skills' + (also.length ? ', connect ' + also.join(', ') : ''), how: SELF + ' setup' });
  }
  // Asked once, only where the hook that does it runs (Claude Code). A no is saved and not asked again.
  if (s.cfg.hub_exists && !HOST && s.cfg.summary && !s.cfg.summary.asked) {
    steps.push({ step: 'summary', who: 'ask', what: 'Automatic summary: after each chat of 5 or more messages, Shufi saves a short summary on this computer, so nothing is lost when they forget to say "done". Each summary is one short call to Claude on their own plan',
      how: SELF + ' summary on', then: 'If they say no, run this instead, so it is not asked again: ' + SELF + ' summary off' });
  }
  const profileSteps = (s.cfg.profile && s.cfg.profile.steps) || [];
  // For Codex/Cursor the MCP servers are not Claude Code connections: one install-host step covers them.
  const tools = s.tools.filter((t) => t.state !== 'ready' && !bySetup(t) && !(HOST && t.kind === 'mcp'));
  if (HOST && hostRows && hostRows.some((r) => !r.ok)) {
    steps.push({ step: 'host', who: 'agent', what: 'Wire ' + HOST + ' to the memory, skills and tools', how: SELF + ' install-host ' + HOST, then: 'Add --mcp all for the optional servers. See docs/details.md for what ' + HOST + ' cannot do.' });
  }
  const order = (t) => (t.category === 'workspace' ? 0 : 1) + (t.default ? 0 : 2);
  tools.sort((a, b) => order(a) - order(b)).forEach((t) => {
    if (t.kind === 'mcp') {
      const keyed = Boolean(t.secret);
      steps.push({ step: t.category === 'workspace' ? 'workspace' : 'tools', id: t.id, recommended: !!t.default,
        who: keyed ? 'person' : 'agent', what: 'Connect ' + t.name,
        how: keyed ? '! ' + SELF + ' connect ' + t.id + ' --from-clipboard   (the person copies ' + t.secret.label + ', then types this in Claude Code; the key is never shown)'
          : SELF + ' connect ' + t.id,
        then: !keyed && t.after ? t.after : undefined });
    } else if (t.can_install) {
      steps.push({ step: 'tools', id: t.id, recommended: !!t.default, who: t.kind === 'repo' ? 'agent' : 'ask',
        what: (t.kind === 'repo' ? 'Download ' : 'Install ') + t.name, how: SELF + ' install ' + t.id });
    } else if (t.manual) {
      steps.push({ step: 'tools', id: t.id, recommended: !!t.default, who: 'person', what: 'Install ' + t.name, how: t.manual });
    }
  });
  s.tools.filter((t) => t.state === 'ready' && t.after && /sign in/i.test(t.after))
    .forEach((t) => steps.push({ step: 'tools', id: t.id, who: 'person', optional: true, what: t.name + ': one-time sign-in (skip if already signed in)', how: t.after }));
  s.skills.filter((k) => k.enabled && (k.requires || []).length)
    .forEach((k) => steps.push({ step: 'skills', id: k.id, who: 'person', optional: true, what: k.name + ' needs ' + k.requires.join(', '), how: 'enter it on the setup page (/shufi-setup → Skills)' }));
  // The agent makes the Telegram bot itself (one yes from the person: it opens their own Chrome). Only what truly needs a
  // person is left to them, and the command says which: Telegram Web sign-in once, the Chrome extension, the pairing check.
  if (profileSteps.includes('phone')) steps.push({ step: 'phone', who: 'ask', optional: true, what: 'Telegram: make the bot in your own Chrome and turn the phone link on (Claude opens Telegram Web; needs Chrome with the Claude in Chrome extension and you signed in to Telegram Web)', how: SELF + ' telegram',
    then: 'If it says not signed in or the extension is missing, tell the person that one thing. Then they send /start to the bot and press "Yes, that is my code" on the setup page (/shufi-setup, Phone). Never send them to BotFather first.' });
  return steps;
}

function hostRows() {
  if (!HOST) return null;
  try { return hostsMod.hostStatus(HOST, {}).rows; } catch { return null; }
}
let hostsMod = null;
if (HOST) hostsMod = await import('./hosts.mjs');

function line(ok, text, extra) { console.log((ok === true ? '✓ ' : ok === false ? '✗ ' : '· ') + text + (extra ? '  — ' + extra : '')); }

// ---- commands -------------------------------------------------------------
const COMMANDS = {
  async status() {
    const s = await snapshot();
    const plan = buildPlan(s, hostRows());
    if (json) return console.log(JSON.stringify({ hub: s.cfg.hub, hub_exists: s.cfg.hub_exists, profile: s.cfg.profile, preflight: s.preflight, skills: s.skills.map(({ id, name, enabled, category }) => ({ id, name, enabled, category })), tools: s.tools.map(({ id, name, kind, state, category, default: d }) => ({ id, name, kind, state, category, default: d })), plan }, null, 2));
    console.log((s.cfg.profile && s.cfg.profile.title) || 'Setup');
    line(!s.preflight.some((c) => c.required && !c.ok), 'Computer', s.preflight.filter((c) => c.ok).length + '/' + s.preflight.length + ' checks');
    line(!!s.cfg.hub_exists, 'Memory', s.cfg.hub_exists ? s.cfg.hub : 'not created');
    line(null, 'Skills', s.skills.filter((k) => k.enabled).length + ' of ' + s.skills.filter((k) => !k.install).length + ' on');
    const ready = s.tools.filter((t) => t.state === 'ready').length;
    line(ready === s.tools.length ? true : null, 'Tools', ready + ' of ' + s.tools.length + ' ready');
    console.log('\n' + (plan.length ? plan.length + ' step(s) left — run `plan` to see them.' : 'Nothing left to do.'));
  },

  async layers() {
    const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? String(argv[i + 1] || '') : ''; };
    const q = new URLSearchParams({ lang: opt('--lang') === 'he' ? 'he' : 'en' });
    // the launcher knows the sign-in and the hook; it passes what it saw for the brain line
    if (opt('--brain')) q.set('brain', opt('--brain'));
    const res = await api('/api/layers?' + q);
    if (json) return console.log(JSON.stringify({ layers: res.layers, counts: res.counts, summary: res.summary }, null, 2));
    console.log(layersText(res));
    return res.counts.broken === 0;
  },
  async plan() {
    const plan = buildPlan(await snapshot(), hostRows());
    if (json) return console.log(JSON.stringify(plan, null, 2));
    if (!plan.length) return console.log('Nothing left to do.');
    const WHO = { agent: 'agent', ask: 'agent, after asking', person: 'person' };
    plan.forEach((p, i) => console.log(`${i + 1}. [${WHO[p.who]}] ${p.what}${p.recommended === false || p.optional ? ' (optional)' : ''}\n     ${p.how}${p.then ? '\n     then: ' + p.then : ''}`));
  },

  async setup() {
    const i = rest.indexOf('--hub');
    // Resolved here so the remembered path works from any directory; a leading
    // ~ is left for the server to expand.
    const hubArg = i >= 0 ? rest[i + 1] : '';
    const body = hubArg ? { hub: hubArg.startsWith('~') ? hubArg : path.resolve(hubArg) } : {};
    if (rest.includes('--extras')) body.extras = true;
    const r = await api('/api/setup-all', body);
    if (json) return console.log(JSON.stringify(r, null, 2));
    (r.steps || []).forEach((st) => line(st.ok, st.label, st.ok ? '' : (st.error || '')));
    const made = (r.steps || []).find((st) => st.id === 'folder' && st.ok);
    if (made && made.detail) {
      console.log('Memory: ' + made.detail.hub);
      if (made.detail.work) console.log('It is inside the folder they already work in (' + made.detail.work + '). They keep working there as always. Another folder: setup --hub <path>');
    }
    return r.ok;
  },

  async skills() {
    const { skills } = await api('/api/skills');
    if (json) return console.log(JSON.stringify(skills, null, 2));
    skills.forEach((k) => line(k.enabled, `${k.id}`, k.description + (k.install ? ' (recommended install: ' + k.install.join(' ; ') + ')' : '') + (k.precondition_met === false ? ' (needs ' + (k.requires_tool || 'a tool') + ')' : '')));
  },

  async summary() {
    if (rest[0] && !['on', 'off'].includes(rest[0])) throw usage('summary takes on or off');
    if (rest[0]) {
      const { hub_exists: made } = await api('/api/state');
      if (!made) throw new Error('the memory does not exist yet. Run `setup` first');
      await api('/api/config', { auto_summary: rest[0] === 'on' });
    }
    const { summary: s, hub } = await api('/api/state');
    if (json) console.log(JSON.stringify(s, null, 2));
    else {
      line(s.on || null, 'Automatic summary', (s.on ? 'on' : s.asked ? 'off' : 'off, not asked yet') + ', ' + s.notes + ' saved in ' + path.join(hub, 'staging', 'session-notes'));
      if (s.problem) line(false, 'The last summary failed', s.problem === 'sign-in' ? 'sign in again: claude auth login' : s.problem + '; see ' + path.join(hub, 'staging', 'session-recall.log'));
    }
    return !rest[0] || s.on === (rest[0] === 'on');
  },

  async enable() { return toggle(true); },
  async disable() { return toggle(false); },

  async tools() {
    const { tools } = await api('/api/tools');
    if (json) return console.log(JSON.stringify(tools, null, 2));
    tools.forEach((t) => line(t.state === 'ready', `${t.id} (${t.kind})`, t.state === 'ready' ? t.name : t.why));
  },

  async install() {
    if (!rest.length) throw usage('install needs at least one tool id');
    let ok = true;
    for (const id of rest) {
      const r = await api('/api/tools/install', { id });
      line(r.ok, id, r.ok ? (r.detail || 'installed') : (r.error || 'failed') + (r.manual ? ' — run: ' + r.manual : ''));
      ok = ok && r.ok;
    }
    return ok;
  },

  async connect() {
    const id = rest[0];
    if (!id) throw usage('connect needs a tool id');
    const { tools } = await api('/api/tools');
    const t = tools.find((x) => x.id === id);
    if (!t) throw new Error('unknown tool: ' + id);
    if (HOST) {
      if (t.kind !== 'mcp') throw new Error(id + ' is installed, not connected: use `install ' + id + '`');
      const r = hostsMod.installHost(HOST, { mcp: [id], skills: false, hook: false, instructions: false });
      r.actions.forEach((a) => line(a.status !== 'error' && a.status !== 'skipped', id + ' (' + HOST + ')', a.status + (a.detail ? ': ' + a.detail : '')));
      return r.ok && r.actions.length > 0;
    }
    let secret;
    if (t.secret) secret = fromClipboard ? readClipboard() : await readHidden((t.secret.label || 'Key') + ' (typing is hidden): ');
    const r = await api('/api/tools/connect', { id, secret });
    line(r.ok, id, r.ok ? (r.detail || 'connected') : (r.error || 'failed'));
    return r.ok;
  },

  // Shufi makes the Telegram bot itself. The person's one yes is running this command (or pressing the page's
  // button). It prints a status and, when something is left for the person, the single thing to do. Never the key.
  async telegram() {
    const i = rest.indexOf('--name');
    const body = i >= 0 && rest[i + 1] ? { name: rest[i + 1] } : {};
    const all = rest.includes('--all');   // the installer's flow: bun, the bot, a wait for the Telegram Web sign-in, the phone link
    if (all) body.install_all = true;
    let st;
    try { st = await api('/api/telegram/auto-create', body); }
    catch (e) { line(false, 'Telegram', e.message); return false; }
    let said = false;
    for (let n = 0; (st.state === 'running' || st.state === 'waiting_login') && n < 600; n++) {
      if (st.state === 'waiting_login' && !said) { said = true; console.log('· Sign in to Telegram in the tab that just opened; this continues by itself (waits about 6 minutes).'); }
      await new Promise((r) => setTimeout(r, 2000)); st = await api('/api/telegram/auto-status');
    }
    const say = {
      ok: [true, 'bot @' + (st.username || '') + ' made, its key is saved (not shown)'],
      already: [true, 'a bot key is already saved; nothing was changed'],
      not_logged_in: [false, 'Telegram Web in Chrome is not signed in. Ask the person to open https://web.telegram.org/k/ and sign in once (QR code), then run this again'],
      rate_limited: [false, 'BotFather limits new bots (about 3 a day). Try again in about ' + Math.ceil((st.retryAfter || 3600) / 60) + ' minutes, or use the by-hand steps on the setup page'],
      names_exhausted: [false, 'every generated username was taken; run it again'],
      no_chrome: [false, 'needs Google Chrome with the Claude in Chrome extension (' + (st.extensionUrl || '') + '); until then use the by-hand steps on the setup page (Phone step)'],
      no_claude: [false, 'the claude program was not found; use the by-hand steps on the setup page'],
      unverified_token: [false, 'Telegram did not accept the key it got; nothing was saved. Use the by-hand steps on the setup page'],
      no_bun: [false, 'the small helper the phone link runs on (bun) could not be installed; run: shufi bun'],
      needs_trust: [false, 'the bot is made; one press is left: "Yes, trust my memory folder" on the setup page (Phone step)'],
      phone_failed: [false, 'the bot is made but the phone link did not start (' + (st.reason || '') + '); press Turn on in the setup page (Phone step)'],
    }[st.state] || [false, 'it did not work this time' + (st.reason ? ' (' + st.reason + ')' : '') + '; use the by-hand steps on the setup page'];
    line(say[0], 'Telegram', say[1]);
    if (say[0] && process.platform === 'darwin' && !all) {
      try { await api('/api/phone/start', {}); line(true, 'Phone link', 'turned on; now send /start to your bot in Telegram, then press "Yes, that is my code" on the setup page'); }
      catch (e) { line(false, 'Phone link', e.message); }
      // The Telegram plugin runs on bun. Nothing here installs it (it needs Homebrew or bun.sh), so say so instead of leaving a silent dead link.
      let bun = false;
      try { execFileSync('bun', ['--version'], { stdio: 'ignore' }); bun = true; } catch { bun = [path.join('.shufi', 'bun', 'bin', 'bun'), path.join('.bun', 'bin', 'bun')].some((r) => fs.existsSync(path.join(os.homedir(), r))); }
      if (!bun) line(false, 'bun (a small helper the phone link runs on)', 'not found: run `shufi bun`, or the bot will not answer');
    }
    if (say[0] && all && process.platform === 'darwin') line(true, 'Phone link', 'turned on; now send /start to your bot in Telegram, then press "Yes, that is my code" on the setup page');
    return say[0];
  },

  async obsidian() {
    if (!rest[0]) throw usage('obsidian needs a vault path');
    const vault = rest[0].startsWith('~') ? rest[0] : path.resolve(rest[0]);
    const r = await api('/api/config', { obsidian_vault: vault });
    const ok = Boolean(r.vault_link && r.vault_link.linked);
    line(ok, 'Obsidian', ok ? 'linked' : 'could not link that folder');
    return ok;
  },
};

async function toggle(enabled) {
  if (!rest.length) throw usage((enabled ? 'enable' : 'disable') + ' needs at least one skill id');
  let ok = true;
  for (const id of rest) {
    try { const r = await api('/api/skills', { id, enabled }); line(r.ok, id, r.enabled ? 'on' : 'off'); ok = ok && r.ok; }
    catch (e) { line(false, id, e.message); ok = false; }
  }
  return ok;
}
function usage(msg) { const e = new Error(msg + '\n\n' + USAGE); e.usage = true; return e; }

// ---- run ------------------------------------------------------------------
if (!COMMANDS[cmd]) { console.error('unknown command: ' + cmd + '\n\n' + USAGE); process.exit(2); }
// A pipe is written asynchronously on Node 18 and 20, so exiting straight after a large `--json` print
// cut it off at 64 KB. Wait for stdout to drain first (harmless on newer Node).
const exitAfterFlush = (c) => process.stdout.write('', () => process.exit(c));
let code = 0;
try {
  srv = await startServer();
  keepAlive();
  const result = await COMMANDS[cmd]();
  if (result === false) code = 1;
} catch (e) {
  console.error('error: ' + e.message);
  code = e.usage ? 2 : 1;
} finally {
  clearInterval(beat);
  if (srv) srv.child.kill('SIGTERM');
}
exitAfterFlush(code);
