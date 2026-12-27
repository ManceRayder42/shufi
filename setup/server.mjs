#!/usr/bin/env node
// shufi setup server (SPEC.md decision 6).
//
// Ephemeral, loopback-only, zero dependencies. Serves the setup page,
// writes the hub config, and shuts itself down. Never forks, never
// detaches, never listens on anything but 127.0.0.1.
//
// Lifecycle: born from `shufi start` (or `/shufi-setup`), gets a long grace
// period (15 minutes) to receive its FIRST heartbeat -- that's the
// agent-to-human round trip (print URL, human switches app, opens browser),
// which for a first-time user can take a while. Once a heartbeat has landed,
// it tightens to a 5 minute idle timeout (tab closed). Dies after 60 minutes
// regardless, or when the terminal that spawned it is killed
// (SIGINT/SIGTERM/parent exit). A person doing this for the first time reads
// every step and fetches keys from other sites: a short cap cut them off
// mid-way.

import http from 'node:http';
import { computeLayers } from './layers.mjs';
import { createBot, saveTelegramToken, tokenSaved, cleanDisplayName, chromeState, EXTENSION_URL } from './botfather.mjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawn, spawnSync, execFile, execFileSync } from 'node:child_process';
import { detectWorkspace, resolveChosen, prepareWorkspace, insideOtherRepo } from './workspace.mjs';
import { autoSummaryState, setAutoSummary } from './auto-summary.mjs';
import { workspaceOf } from '../skills/start-here/scripts/projects.mjs';
import { writeGuide } from './guide.mjs';
import { findClaude } from './claude-bin.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Minutes, not seconds: Chrome throttles timers in a hidden tab to about one
// wake-up per minute, and a person fetching a key from another site leaves this
// tab in the background for a while. A tab switched away from must not look closed.
const HEARTBEAT_IDLE_MS = 5 * 60 * 1000; // no heartbeat for this long -> exit, once one has arrived
const FIRST_HEARTBEAT_GRACE_MS = 15 * 60 * 1000; // how long we wait for the FIRST heartbeat ever
const HEARTBEAT_CHECK_MS = 2_000; // how often we check for idleness
const HARD_CAP_MS = 60 * 60 * 1000; // exit after this, no matter what
const minutes = (ms) => Math.round(ms / 60_000);

// The language. English by default for everyone; never guessed from the OS or browser.
// SHUFI_LANG ('he' | 'en') is set only when the person asked (`shufi start --he`, or the env var).
const SHUFI_LANG = /^(he|en)$/.test(process.env.SHUFI_LANG || '') ? process.env.SHUFI_LANG : '';
// A line for the terminal in the language the person chose.
const say = (en, he) => (SHUFI_LANG === 'he' ? he : en);
// The page's language toggle is remembered here (localStorage alone does not survive a restart:
// every run gets a new port). Holds "he" or nothing; English is never written.
const LANG_FILE = path.join(process.env.SHUFI_HOME || path.join(os.homedir(), '.shufi'), 'setup-lang');
function savedLang() {
  try { return fs.readFileSync(LANG_FILE, 'utf8').trim() === 'he' ? 'he' : ''; } catch { return ''; }
}
// &lang=he on the URL only for an explicit Hebrew choice; an explicit SHUFI_LANG wins over the toggle.
// Never &lang=en: English is the default, and the param would override a saved toggle in the page.
const PAGE_LANG = SHUFI_LANG ? (SHUFI_LANG === 'he' ? 'he' : '') : savedLang();

const PLUGIN_ROOT = path.join(__dirname, '..');
const MEMORY_TEMPLATE_DIR = path.join(PLUGIN_ROOT, 'memory-template');

// The edition profile: everything the page renders that differs between the
// generic Shufi and a team edition (name, subtitle, which steps to show,
// accent color, finish-screen copy, default memory folder). Served to the page
// inside GET /api/state. A missing or malformed profile.json must never stop
// setup from starting -- every field falls back to the generic defaults, and a
// field of the wrong type is ignored individually rather than rejecting the file.
const PROFILE_DEFAULTS = {
  edition: 'jarvis',
  product: 'Shufi',
  title: 'Set up Shufi',
  subtitle: 'Memory that follows you into every Claude Code session.',
  hub_default: '~/Jarvis',
  accent: '#7dd3fc',
  steps: ['machine', 'memory', 'skills', 'tools', 'phone', 'finish'],
  finish: {
    headline: "You're set.",
    lines: [
      'Open Claude Code in any folder — it already knows you.',
      'Say "done" when you finish working, so it remembers.',
    ],
  },
};

function loadProfile() {
  let parsed = {};
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'profile.json'), 'utf8'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) parsed = raw;
  } catch { /* missing or unparseable -> pure defaults */ }

  const profile = { ...PROFILE_DEFAULTS, finish: { ...PROFILE_DEFAULTS.finish } };
  for (const key of ['edition', 'product', 'title', 'subtitle', 'hub_default', 'accent']) {
    if (typeof parsed[key] === 'string' && parsed[key].trim()) profile[key] = parsed[key];
  }
  if (Array.isArray(parsed.steps) && parsed.steps.length && parsed.steps.every((s) => typeof s === 'string' && s)) {
    profile.steps = parsed.steps;
  }
  if (parsed.finish && typeof parsed.finish === 'object') {
    if (typeof parsed.finish.headline === 'string') profile.finish.headline = parsed.finish.headline;
    if (Array.isArray(parsed.finish.lines) && parsed.finish.lines.every((l) => typeof l === 'string')) {
      profile.finish.lines = parsed.finish.lines;
    }
    if (Array.isArray(parsed.finish.commands) && parsed.finish.commands.every((l) => typeof l === 'string')) {
      profile.finish.commands = parsed.finish.commands;
    }
  }
  // Display-only extras the page renders when present: per-step title
  // overrides, and the team `workspace` step's copy. Strings only -- the page
  // sets them as textContent, never as HTML.
  const strMap = (o) => o && typeof o === 'object' && !Array.isArray(o)
    && Object.values(o).every((v) => typeof v === 'string');
  if (strMap(parsed.step_titles)) profile.step_titles = parsed.step_titles;
  const w = parsed.workspace;
  if (w && typeof w === 'object' && !Array.isArray(w)) {
    const ws = {};
    for (const k of ['title', 'lead', 'first_prompt']) if (typeof w[k] === 'string') ws[k] = w[k];
    if (Array.isArray(w.intro) && w.intro.every((l) => typeof l === 'string')) ws.intro = w.intro;
    profile.workspace = ws;
  }
  return profile;
}

const PROFILE = loadProfile();

// New installs get a folder named Jarvis in the home folder. A computer that already has the older
// ~/jarvis-hub (and no Jarvis folder yet) keeps it, so nobody's memory moves.
let foundWork = null;   // { work, hub }: the folder they already work in, when there is a clear one
const DEFAULT_HUB = (() => {
  const d = expandHome(PROFILE.hub_default);
  const legacy = expandHome('~/jarvis-hub');
  if (path.basename(d) !== 'Jarvis' || fs.existsSync(d)) return d;
  if (fs.existsSync(legacy)) return legacy;
  // Someone who already works in a folder keeps working there: the memory goes inside it (setup/workspace.mjs).
  try { foundWork = detectWorkspace(); } catch (e) { console.error('work folder: ' + e.message); }
  return foundWork ? foundWork.hub : d;
})();
const DEFAULT_CONFIG = () => ({
  hub: DEFAULT_HUB,
  obsidian_vault: null,
  features: { core: true, research: true, media: false, telegram: false },
  remote: 'remote-control',
  auto_eli5: false,
  auto_summary: null, // null: not asked yet. A yes or no is the person's, see setup/auto-summary.mjs
});

// The per-skill install catalog -- one entry per skill the page can offer
// individually (replaces the old core/research/media category toggles).
// Loaded once at startup; every license/author/url claim in it was checked
// against a primary source (see the catalog file's own header comment and
// this repo's LICENSE-AUDIT.md).
const SKILLS_CATALOG = JSON.parse(fs.readFileSync(path.join(__dirname, 'skills-catalog.json'), 'utf8')).skills;

// Secrets this server is willing to write on the user's behalf. Anything
// else is rejected outright -- this is not a generic env-var writer.
//
// Derived from the catalog's `requires` fields rather than hardcoded, so a
// new skill that needs a new provider's key (Higgsfield today, something
// else tomorrow) needs a catalog entry, not a code change here.
//
// TELEGRAM_BOT_TOKEN is deliberately absent from every catalog entry (and
// so from this set): the real Telegram bridge is Anthropic's official
// `telegram` plugin, which reads its token from
// ~/.claude/channels/telegram/.env via `/telegram:configure`. A token
// written to <hub>/.env would just sit there unread -- worse, a second
// place holding the same token invites someone to run it from two configs
// at once, and Telegram's Bot API allows exactly one getUpdates consumer
// per token (see the Telegram section of setup/page.html).
//
// Purely derived: a key is accepted only because some skill in the catalog says
// it needs one. Adding a skill with a new provider therefore needs no code
// change here, and a key with no skill behind it can never be collected.
// The Tools (connections) catalog -- an allowlist of external tools the page can
// install or connect. Same safety model as the skills catalog: the browser sends
// an id, never a package name, URL or command. A missing/unparseable file means
// an empty Tools step, not a server that fails to start.
const TOOLS_CATALOG = (() => {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(__dirname, 'tools-catalog.json'), 'utf8'));
    return Array.isArray(parsed.tools) ? parsed.tools : [];
  } catch {
    return [];
  }
})();

// Goal bundles (setup/goal-bundles.json): cards like "Research" or "Making content" that
// group existing catalog entries by what a person wants to get done. Read-only data: every
// install still goes through the per-item endpoints and their allowlists. A ref that names
// no catalog entry is dropped here, so a stale bundle can never offer something unknown.
function loadGoals(file = path.join(__dirname, 'goal-bundles.json'), skills = SKILLS_CATALOG, tools = TOOLS_CATALOG) {
  let parsed;
  try { parsed = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; }
  const known = new Set([...skills.map((s) => 'skill:' + s.id), ...tools.map((t) => 'tool:' + t.id)]);
  return (Array.isArray(parsed.goals) ? parsed.goals : [])
    .filter((g) => g && typeof g.id === 'string' && g.name && Array.isArray(g.items))
    .map((g) => ({ id: g.id, name: g.name, gives: g.gives || {}, eta: g.eta || {}, items: g.items.filter((ref) => known.has(ref)) }))
    .filter((g) => g.items.length);
}
const GOALS = loadGoals();

const ALLOWED_SECRETS = new Set(SKILLS_CATALOG.flatMap((s) => s.requires || []));

const TOKEN = crypto.randomBytes(24).toString('hex');
const PAGE_TEMPLATE = fs.readFileSync(path.join(__dirname, 'page.html'), 'utf8');

// Start from the hub that was already chosen, not the default: every `agent.mjs`
// command (and every reopen of the page) is a fresh server, so a hub picked
// with `setup --hub` must be found again here. Same order as the SessionStart
// hook and the recall skill: JARVIS_HUB, then ~/.jarvis-hub-path, then default.
function resolveStartHub() {
  const fromEnv = process.env.JARVIS_HUB;
  if (fromEnv && fromEnv.trim()) return expandHome(fromEnv.trim());
  try {
    const pointer = path.join(os.homedir(), '.jarvis-hub-path');
    if (fs.lstatSync(pointer).isFile()) {
      const raw = fs.readFileSync(pointer, 'utf8').trim();
      if (raw) return expandHome(raw);
    }
  } catch { /* not configured yet */ }
  return DEFAULT_HUB;
}

let hubDir = resolveStartHub();
let config = loadConfig(hubDir);
let lastHeartbeat = Date.now();
let heartbeatReceived = false; // false until the first /api/heartbeat lands
let port; // assigned once the server is actually listening

function expandHome(p) {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function loadConfig(hub) {
  const file = path.join(hub, 'jarvis-config.json');
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_CONFIG(),
      ...parsed,
      hub,
      features: { ...DEFAULT_CONFIG().features, ...(parsed.features || {}) },
    };
  } catch {
    return { ...DEFAULT_CONFIG(), hub };
  }
}

// A folder a person named (page field, --hub). Where the memory goes in it is one rule: setup/workspace.mjs.
function chooseHub(text) {
  const chosen = expandHome(text.trim());
  if (path.resolve(chosen) === path.resolve(config.hub)) return;
  const r = resolveChosen(chosen);
  config.hub = r.hub;
  foundWork = r.work ? r : null;
}

// Before the FIRST write into the memory folder, whichever button caused it (a key, a setting, the whole
// setup): mark a memory inside a work folder, keep it out of that folder's git, and remember the choice.
function makeHub() {
  if (foundWork && foundWork.hub === config.hub && !workspaceOf(config.hub)) {
    prepareWorkspace({ ...foundWork, hasGit: hasCommand('git') });
    writeHubPointer(config.hub);
  }
  fs.mkdirSync(config.hub, { recursive: true });
}

function writeConfig() {
  makeHub();
  const file = path.join(config.hub, 'jarvis-config.json');
  fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n');
}

// The SessionStart hook (hooks/session-start.mjs) has no access to this
// server's config -- it finds the hub by reading this pointer file from the
// real user HOME. Without it the hook says "Not set up yet" forever, even
// after a successful /api/config save. Write-then-rename so a crash mid-write
// can't leave a truncated pointer behind.
function writeHubPointer(hub) {
  const pointerPath = path.join(os.homedir(), '.jarvis-hub-path');
  try {
    const tmp = `${pointerPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, hub + '\n');
    fs.renameSync(tmp, pointerPath);
    return { ok: true, path: pointerPath };
  } catch (e) {
    return { ok: false, path: pointerPath, error: e.message };
  }
}

// A freshly created hub has no MEMORY.md, so the hook stays silently quiet
// with no clue why. Seed it from the plugin's memory-template/ the first
// time this hub is used -- but never touch a file that's already there, so
// re-saving config from Setup can't clobber a user's real memory.
function seedHub(hub) {
  const memoryPath = path.join(hub, 'MEMORY.md');
  if (fs.existsSync(memoryPath)) {
    // An existing hub is never re-seeded, with one exception: files that were
    // added to the template after it was created and are not index-bound
    // (working-rules.md arrived in v0.3.0). Copy those only if absent.
    const LATE_ADDITIONS = ['working-rules.md'];
    const added = [];
    for (const f of LATE_ADDITIONS) {
      const src = path.join(MEMORY_TEMPLATE_DIR, f);
      const dest = path.join(hub, f);
      try {
        if (fs.existsSync(src) && !fs.existsSync(dest)) { fs.copyFileSync(src, dest); added.push(f); }
      } catch { /* best effort -- an unwritable file must not fail setup */ }
    }
    return { seeded: false, reason: 'already-populated', added };
  }
  try {
    fs.mkdirSync(hub, { recursive: true });
    const entries = fs.readdirSync(MEMORY_TEMPLATE_DIR);
    const written = [];
    for (const entry of entries) {
      const src = path.join(MEMORY_TEMPLATE_DIR, entry);
      const dest = path.join(hub, entry);
      if (!fs.statSync(src).isFile()) continue;
      if (fs.existsSync(dest)) continue; // never overwrite
      fs.copyFileSync(src, dest);
      written.push(entry);
    }
    return { seeded: true, reason: 'created', files: written };
  } catch (e) {
    return { seeded: false, reason: 'error', error: e.message };
  }
}

// Constant-time token compare that doesn't leak length via early exit --
// hash both sides to a fixed 32 bytes first, then timingSafeEqual.
function tokenMatches(candidate) {
  if (typeof candidate !== 'string' || candidate.length === 0) return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(TOKEN).digest();
  return crypto.timingSafeEqual(a, b);
}

function isTrustedOrigin(req) {
  const expectedHost = `127.0.0.1:${port}`;
  if (req.headers.host !== expectedHost) return false;
  const origin = req.headers.origin;
  // Origin isn't sent on plain GET navigations; when it IS sent (fetch/XHR,
  // especially POST) it must match exactly.
  if (origin !== undefined && origin !== `http://${expectedHost}`) return false;
  return true;
}

function extractToken(req, url) {
  const header = req.headers['x-jarvis-token'];
  if (typeof header === 'string' && header.length > 0) return header;
  return url.searchParams.get('t') || '';
}

function reject403(res) {
  res.writeHead(403);
  res.end();
}

function sendJSON(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1_000_000) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      data += chunk;
    });
    req.on('end', () => resolve(data));
    req.on('error', reject);
  });
}

function serveIndex(res) {
  const html = PAGE_TEMPLATE.replace('__JARVIS_TOKEN__', TOKEN);
  // The page is one inline document that talks only to this server and loads only
  // this server's own files. The policy makes that a rule the browser enforces
  // rather than a habit: no font, script, image or request can leave the machine.
  res.writeHead(200, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
  res.end(html);
}

// The page's owl poses live next to the page as files, not as base64 inside it.
// The route is a filename allowlist (lowercase letters, digits, dashes, .webp
// only), never a path join, so nothing outside setup/assets/shufi/ can be named.
// Like every other route it sits behind the origin and token checks, so the page
// asks for these with its own token on the query string.
const ASSET_DIR = path.join(__dirname, 'assets', 'shufi');
function serveAsset(res, name) {
  const file = path.join(ASSET_DIR, name + '.webp');
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': 'image/webp', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  });
}

// Short "where to click" pictures for the few steps only the person can do (SVG drawings next to the page).
// A fixed name table, like the fonts: only these files can ever be named.
const GUIDE_DIR = path.join(__dirname, 'assets', 'guide');
const GUIDE_FILES = new Set(['tg-signin', 'tg-allow', 'tg-pair']);
function serveGuide(res, name) {
  if (!GUIDE_FILES.has(name)) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
  fs.readFile(path.join(GUIDE_DIR, name + '.svg'), (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'private, max-age=3600', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  });
}

// Fonts (Fraunces + Figtree, SIL OFL 1.1; licence texts sit beside them) are served the
// same way: a fixed name -> file table, so only these woff2 files can ever be named.
const FONT_DIR = path.join(__dirname, 'assets', 'fonts');
const FONT_FILES = new Map([
  ['fraunces-latin-full', 'fraunces-latin-full.woff2'],
  ['figtree-latin', 'figtree-latin.woff2'],
]);
function serveFont(res, name) {
  const file = FONT_FILES.get(name);
  if (!file) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
  fs.readFile(path.join(FONT_DIR, file), (err, data) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': 'font/woff2', 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
  });
}

// Which keys are already saved, by NAME only (never the value): the page uses this to show
// "key saved" instead of asking again. Only names the catalog accepts are reported.
function savedSecretNames() {
  try {
    return fs.readFileSync(path.join(config.hub, '.env'), 'utf8').split('\n')
      .map((l) => l.split('=')[0].trim()).filter((n) => ALLOWED_SECRETS.has(n));
  } catch { return []; }
}

function serveState(res) {
  // hub_exists lets the page tell "memory chosen" apart from "memory created":
  // a fresh machine has a default hub path in config before anything is on disk.
  const hubExists = Boolean(config.hub && fs.existsSync(path.join(config.hub, 'MEMORY.md')));
  sendJSON(res, 200, { ...config, profile: PROFILE, hub_exists: hubExists, work: workspaceOf(config.hub), summary: autoSummaryState(config.hub, config.auto_summary), secrets_set: savedSecretNames() });
}

async function handleConfig(req, res) {
  let body;
  try {
    const raw = await readBody(req);
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return sendJSON(res, 400, { ok: false, error: 'invalid JSON' });
  }

  if (typeof body.hub === 'string' && body.hub.trim()) chooseHub(body.hub);
  if (Object.prototype.hasOwnProperty.call(body, 'obsidian_vault')) {
    const v = body.obsidian_vault;
    config.obsidian_vault = v && String(v).trim() ? expandHome(String(v).trim()) : null;
  }
  if (body.features && typeof body.features === 'object') {
    for (const key of ['core', 'research', 'media', 'telegram']) {
      if (key in body.features) config.features[key] = Boolean(body.features[key]);
    }
  }
  if (typeof body.remote === 'string' && body.remote.trim()) {
    config.remote = body.remote.trim();
  }
  if (Object.prototype.hasOwnProperty.call(body, 'auto_eli5')) {
    config.auto_eli5 = Boolean(body.auto_eli5);
  }
  if (typeof body.auto_summary === 'boolean') config.auto_summary = body.auto_summary;

  try {
    writeConfig();
  } catch {
    return sendJSON(res, 500, { ok: false, error: 'failed to write config' });
  }

  // All four are idempotent and cheap, so just run them on every save
  // rather than trying to detect "did the hub/vault/flag actually change"
  // -- that also keeps the pointer, symlink and rule file self-healing if
  // any of them are ever deleted out from under the hub. seedHub must run
  // before applyAutoEli5 -- the latter edits MEMORY.md, which seedHub is
  // what creates on a fresh hub.
  const hubPointer = writeHubPointer(config.hub);
  const seed = seedHub(config.hub);
  const vaultLink = config.obsidian_vault ? linkVaultToHub(config.obsidian_vault, config.hub) : null;
  const autoEli5 = applyAutoEli5(config.hub, config.auto_eli5);

  // Only when this request carries the choice: the file may have been removed by hand since, and that counts.
  if (typeof body.auto_summary === 'boolean') {
    try { setAutoSummary(config.hub, body.auto_summary); }
    catch (e) { return sendJSON(res, 500, { ok: false, error: 'could not save the summary choice: ' + e.message }); }
  }

  sendJSON(res, 200, { ok: true, config, hub_pointer: hubPointer, seed, vault_link: vaultLink, auto_eli5: autoEli5, summary: autoSummaryState(config.hub, config.auto_summary) });
}

function handleHeartbeat(req, res) {
  lastHeartbeat = Date.now();
  heartbeatReceived = true;
  sendJSON(res, 200, { ok: true });
}

// obsidian_vault was collected and written to jarvis-config.json but read by
// nothing -- the promise that notes reach the vault was unimplemented.
// Symlinking <vault>/Jarvis -> <hub> makes it literally true: anything
// written under the hub shows up inside Obsidian for free, no separate
// sync logic. Safe to call on every config save (the caller does) because
// re-linking an already-correct symlink is a no-op, and anything already
// occupying that path is left alone rather than overwritten.
function linkVaultToHub(vault, hub) {
  let stat;
  try {
    stat = fs.statSync(vault);
  } catch {
    return { linked: false, reason: 'vault-not-found', path: vault };
  }
  if (!stat.isDirectory()) {
    return { linked: false, reason: 'vault-not-a-directory', path: vault };
  }

  const linkPath = path.join(vault, 'Jarvis');
  try {
    const existing = fs.lstatSync(linkPath);
    if (existing.isSymbolicLink()) {
      const resolved = path.resolve(path.dirname(linkPath), fs.readlinkSync(linkPath));
      if (resolved === path.resolve(hub)) {
        return { linked: true, reason: 'already-linked', path: linkPath };
      }
      // Points somewhere else -- could be a previous hub. Report it, don't touch it.
      return { linked: false, reason: 'symlink-points-elsewhere', path: linkPath, target: resolved };
    }
    return { linked: false, reason: 'path-in-use', path: linkPath };
  } catch {
    // ENOENT from lstatSync -- nothing there, safe to create.
  }

  try {
    // a junction on Windows: a 'dir' symlink there needs Developer Mode or admin rights
    fs.symlinkSync(hub, linkPath, IS_WIN ? 'junction' : 'dir');
    return { linked: true, reason: 'created', path: linkPath };
  } catch (e) {
    return { linked: false, reason: 'error', path: linkPath, error: e.message };
  }
}

// Shared by the 'obsidian' preflight row and the Obsidian skills' catalog
// precondition (`detect: "obsidian"`) -- one detector, two consumers. Only
// checks for the app itself; a configured obsidian_vault (which implies the
// user has Obsidian, even if the app lives somewhere this doesn't check)
// counts too.
function detectObsidian() {
  const appCandidates = IS_WIN
    ? [
        path.join(process.env.LOCALAPPDATA || '', 'Obsidian', 'Obsidian.exe'),
        path.join(process.env.PROGRAMFILES || '', 'Obsidian', 'Obsidian.exe'),
      ]
    : IS_MAC
      ? ['/Applications/Obsidian.app', path.join(os.homedir(), 'Applications', 'Obsidian.app')]
      : [
          '/usr/bin/obsidian', '/usr/local/bin/obsidian', '/snap/bin/obsidian',
          '/var/lib/flatpak/exports/bin/md.obsidian.Obsidian',
          path.join(os.homedir(), '.local', 'share', 'flatpak', 'exports', 'bin', 'md.obsidian.Obsidian'),
        ];
  const appPath = appCandidates.find((p) => fs.existsSync(p)) || null;
  const vaultPath = config.obsidian_vault || null;
  return { present: Boolean(appPath || vaultPath), app_path: appPath, vault_path: vaultPath };
}

// The local-voice skill's precondition (`detect: "accelerator"`): Chatterbox only
// runs at a usable speed on an Apple Silicon Mac (Metal) or an NVIDIA card (CUDA).
// Node under Rosetta reports x64, so a Mac also asks sysctl. JARVIS_ACCELERATOR
// (apple-silicon | nvidia | none) overrides the probe, for tests and screenshots.
let acceleratorCache;
function detectAccelerator() {
  const forced = process.env.JARVIS_ACCELERATOR;
  if (forced) return forced === 'none' ? null : forced;
  if (acceleratorCache !== undefined) return acceleratorCache;
  let found = null;
  if (IS_MAC && (process.arch === 'arm64' || runCommand('sysctl', ['-n', 'hw.optional.arm64']).output === '1')) found = 'apple-silicon';
  else if (hasCommand('nvidia-smi') && runCommand('nvidia-smi', ['-L']).ok) found = 'nvidia';
  acceleratorCache = found;
  return found;
}

// auto_eli5 is the same defect class as obsidian_vault: a setting the page
// collects but that nothing reads is worse than no setting -- it looks
// configured while doing nothing. Turning it on writes a rule file the
// `done`/session-start machinery doesn't need to know about specifically,
// because MEMORY.md itself is what the SessionStart hook injects into every
// session -- a pointer line there is enough to surface it without touching
// the hook at all.
const AUTO_ELI5_RULE_RELPATH = path.join('rules', 'auto-eli5.md');
const AUTO_ELI5_INDEX_LINE = '- [Auto-ELI5](rules/auto-eli5.md) — long explanations render as a visual ELI5 HTML artifact instead of a wall of text.';

function autoEli5RuleContent() {
  return `---
name: auto-eli5
description: Render long explanations as a visual ELI5 HTML artifact instead of a wall of text
metadata:
  type: feedback
---

When about to explain a concept, how something works, an architecture, or a
codebase structure in more than a couple of sentences, render it as a
visual, ELI5-style HTML artifact instead of a wall of markdown text -- big
pictures, few words.

Skip this for one-liners, yes/no answers, and short status updates -- those
stay in chat.

**Why:** a long explanation in chat gets skimmed or ignored; a visual
artifact actually gets looked at.

**How to apply:** before writing more than a couple of sentences of
explanation, build the HTML artifact instead of the prose.

This file was created by the "Auto-ELI5" toggle in Shufi setup. Turning
it off removes this file and its line in MEMORY.md; turning it back on
recreates it from scratch, so keep a copy of any edits you want to preserve.
`;
}

// Adds or removes one exact line from MEMORY.md's "## Feedback" section.
// Never touches anything else in the file -- if the section heading isn't
// there (a heavily customized MEMORY.md, or no hub yet), this fails softly
// and reports why rather than guessing where to put the line.
function setMemoryIndexLine(hub, line, present) {
  const memoryPath = path.join(hub, 'MEMORY.md');
  let content;
  try {
    content = fs.readFileSync(memoryPath, 'utf8');
  } catch {
    return { ok: false, reason: 'no-memory-file' };
  }

  const lines = content.split('\n');
  const hasLine = lines.includes(line);
  if (present === hasLine) {
    return { ok: true, reason: present ? 'already-present' : 'already-absent' };
  }

  if (present) {
    const feedbackIdx = lines.findIndex((l) => l.trim() === '## Feedback');
    if (feedbackIdx === -1) return { ok: false, reason: 'no-feedback-section' };
    lines.splice(feedbackIdx + 1, 0, line);
  } else {
    lines.splice(lines.indexOf(line), 1);
  }

  try {
    fs.writeFileSync(memoryPath, lines.join('\n'));
    return { ok: true, reason: present ? 'added' : 'removed' };
  } catch (e) {
    return { ok: false, reason: 'write-error', error: e.message };
  }
}

function applyAutoEli5(hub, enabled) {
  const rulePath = path.join(hub, AUTO_ELI5_RULE_RELPATH);
  let fileResult;

  if (enabled) {
    try {
      fs.mkdirSync(path.dirname(rulePath), { recursive: true });
      if (fs.existsSync(rulePath)) {
        fileResult = { action: 'already-present' };
      } else {
        fs.writeFileSync(rulePath, autoEli5RuleContent());
        fileResult = { action: 'created' };
      }
    } catch (e) {
      fileResult = { action: 'error', error: e.message };
    }
  } else {
    try {
      if (fs.existsSync(rulePath)) {
        fs.unlinkSync(rulePath);
        fileResult = { action: 'removed' };
      } else {
        fileResult = { action: 'already-absent' };
      }
    } catch (e) {
      fileResult = { action: 'error', error: e.message };
    }
  }

  const memoryIndex = setMemoryIndexLine(hub, AUTO_ELI5_INDEX_LINE, enabled);
  const ok = fileResult.action !== 'error' && memoryIndex.ok !== false;
  return { enabled, ok, rule_path: rulePath, rule_file: fileResult, memory_index: memoryIndex };
}

// bun: on PATH, or the copy Shufi's launcher put in ~/.shufi/bun (`shufi bun`; the phone LaunchAgent looks there too).
const OWN_BUN = path.join(os.homedir(), '.shufi', 'bun', 'bin', 'bun');
function bunVersion() {
  const onPath = runCommand('bun', ['--version']);
  if (onPath.ok) return onPath;
  return fs.existsSync(OWN_BUN) ? runCommand(OWN_BUN, ['--version']) : onPath;
}

// Best-effort environment checks, run once at startup and served to the
// page over /api/preflight (reusing the request handler's existing
// Origin/Host + token gate rather than standing up a second auth path).
// Nothing here is fatal -- a missing tool is reported with the exact
// install/fix line, never blocks the setup flow.
function runCommand(cmd, args) {
  try {
    const out = execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, output: out.trim() };
  } catch (e) {
    // Capture stderr too (not just e.message) -- the /api/git-init and
    // /api/telegram-install endpoints need the actual CLI error text to
    // show the user something more useful than "exited with code 1".
    const stderr = e.stderr ? e.stderr.toString().trim() : '';
    return { ok: false, output: stderr, error: e.message };
  }
}

// Not a Mac-only plugin. Everything below picks the right command for the
// platform it is actually running on, and says so plainly when a thing simply
// cannot be installed automatically here.
const IS_MAC = process.platform === 'darwin';
const IS_WIN = process.platform === 'win32';

// The Claude Code to run: the CLI, or the Claude desktop app's own copy (setup/claude-bin.mjs). Looked up
// once; a person who installs one while the page is open gets it on the next start.
let claudeFound;
function claudeInfo() { if (claudeFound === undefined) claudeFound = findClaude(); return claudeFound; }
function claudeBin() { return claudeInfo() ? claudeInfo().bin : 'claude'; }
const hasClaude = () => Boolean(claudeInfo());

function hasCommand(cmd) {
  const probe = IS_WIN ? runCommand('where', [cmd]) : runCommand('which', [cmd]);
  if (!(probe.ok && probe.output)) return false;
  // A Mac without Apple's developer tools has /usr/bin/git as a stub: running it pops up an
  // "install developer tools" window instead of working. Count it as missing and never run it.
  if (cmd === 'git' && process.platform === 'darwin' && probe.output.split('\n')[0].trim() === '/usr/bin/git') {
    return runCommand('xcode-select', ['-p']).ok;
  }
  return true;
}

// One package, spelled the way each platform's usual manager spells it.
const PACKAGES = {
  git:      { brew: ['install', 'git'],                   apt: 'git',    dnf: 'git',    winget: 'Git.Git',            url: 'https://git-scm.com/downloads' },
  bun:      { brew: ['install', 'oven-sh/bun/bun'],       apt: null,     dnf: null,     winget: 'Oven-sh.Bun',        url: 'https://bun.sh' },
  tmux:     { brew: ['install', 'tmux'],                  apt: 'tmux',   dnf: 'tmux',   winget: null,                 url: 'https://github.com/tmux/tmux/wiki/Installing' },
  ffmpeg:   { brew: ['install', 'ffmpeg'],                apt: 'ffmpeg', dnf: 'ffmpeg', winget: 'Gyan.FFmpeg',        url: 'https://ffmpeg.org/download.html' },
  obsidian: { brew: ['install', '--cask', 'obsidian'],    apt: null,     dnf: null,     winget: 'Obsidian.Obsidian',  url: 'https://obsidian.md/download' },
};

// The line to show someone when we cannot run the install for them. On a Mac it is
// the program's own download page, never a Homebrew command: a fresh Mac has no
// Homebrew, and the person reading this has never heard of it. The page turns a
// "see <url>" line into an "Open the download page" button.
function manualInstall(tool) {
  const pkg = PACKAGES[tool];
  if (!pkg) return null;
  if (IS_MAC) return 'see ' + pkg.url;
  if (IS_WIN) return pkg.winget ? 'winget install ' + pkg.winget : ('download it from ' + pkg.url);
  if (pkg.apt) return 'sudo apt install ' + pkg.apt + '   (or: sudo dnf install ' + pkg.dnf + ')';
  return 'see ' + pkg.url;
}

function parseSemver(text) {
  const m = typeof text === 'string' ? text.match(/(\d+)\.(\d+)\.(\d+)/) : null;
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}

function versionAtLeast(version, min) {
  if (!version) return false;
  for (let i = 0; i < min.length; i++) {
    if (version[i] > min[i]) return true;
    if (version[i] < min[i]) return false;
  }
  return true;
}

const MIN_CLAUDE_VERSION = [2, 1, 200]; // channels + auto permission mode need this or newer

function runPreflight() {
  const checks = [];

  // Node is already running us -- just report what we're executing under.
  checks.push({ id: 'node', label: 'Node.js', required: true, ok: true, detail: process.version });

  const git = hasCommand('git') ? runCommand('git', ['--version']) : { ok: false };
  if (!git.ok) {
    // git is NOT required. The memory is a folder of plain text files and works
    // without it; git only adds a history, and only the `done` skill uses it.
    // Marking it required would fail setup on a machine that never needed it.
    checks.push({
      id: 'git', label: 'git', required: false, ok: false,
      detail: 'not installed -- memory still works, you just get no history',
      fix: manualInstall('git'),
    });
  } else {
    checks.push({ id: 'git', label: 'git', required: false, ok: true, detail: git.output });

    // The `done` skill commits the hub -- without a configured identity
    // that fails with git's confusing "Please tell me who you are" error.
    const name = runCommand('git', ['config', 'user.name']);
    const email = runCommand('git', ['config', 'user.email']);
    const missing = [];
    if (!name.ok || !name.output) missing.push('user.name');
    if (!email.ok || !email.output) missing.push('user.email');
    if (missing.length) {
      // Not "required" any more: setup sets a repo-local author on the hub
      // itself when the machine has no global one, so this can never block a
      // person who has never configured git. Still reported, because someone
      // who DOES care wants to see which name their saved changes carry.
      checks.push({
        id: 'git-identity', label: 'git identity', required: false, ok: false,
        detail: 'not set on this machine -- setup will use a local name for the memory folder',
        // No `fix`: setup never needs one, so nobody is sent to a terminal for it.
      });
    } else {
      checks.push({ id: 'git-identity', label: 'git identity', required: false, ok: true, detail: name.output + ' <' + email.output + '>' });
    }
  }

  // agent.mjs sets JARVIS_HOST=codex|cursor when the memory is being set up for one of
  // those hosts; Claude Code is then optional rather than a requirement.
  const otherHost = /^(codex|cursor)$/.test(process.env.JARVIS_HOST || '');
  const claude = runCommand(claudeBin(), ['--version']);
  if (!claude.ok) {
    checks.push({ id: 'claude', label: 'Claude Code', required: !otherHost, ok: false, detail: otherHost ? 'not found (not needed for ' + process.env.JARVIS_HOST + ')' : 'not found', fix: otherHost ? undefined : 'see https://claude.com/claude-code' });
  } else {
    const v = parseSemver(claude.output);
    const meetsMin = versionAtLeast(v, MIN_CLAUDE_VERSION);
    checks.push({
      id: 'claude', label: 'Claude Code', required: true, ok: meetsMin,
      detail: claude.output + (claudeInfo() && claudeInfo().source === 'desktop' ? ' (the Claude app\'s own)' : '') + (meetsMin ? '' : ' -- need >= 2.1.200 for channels + auto permission mode'),
      fix: meetsMin ? undefined : 'update Claude Code (see https://claude.com/claude-code)',
    });
  }

  // Optional: reported so the user knows what they're missing, never blocking.
  const bun = bunVersion();
  checks.push({
    id: 'bun', label: 'bun', required: false, ok: bun.ok,
    detail: bun.ok ? bun.output : 'not found -- the Telegram link runs on it; the Install button downloads it into ~/.shufi/bun',
    fix: bun.ok ? undefined : manualInstall('bun'),
  });

  const tmux = runCommand('tmux', ['-V']);
  checks.push({
    id: 'tmux', label: 'tmux', required: false, ok: tmux.ok,
    detail: tmux.ok ? tmux.output : 'not found',
    fix: tmux.ok ? undefined : manualInstall('tmux'),
  });

  const ffmpeg = runCommand('ffmpeg', ['-version']);
  checks.push({
    id: 'ffmpeg', label: 'ffmpeg', required: false, ok: ffmpeg.ok,
    detail: ffmpeg.ok ? ffmpeg.output.split('\n')[0] : 'not found -- needed for voice scripts',
    fix: ffmpeg.ok ? undefined : manualInstall('ffmpeg'),
  });

  // Not a CLI tool -- detected by app-bundle presence (or a configured
  // vault). Optional: only the Obsidian-flavored skills care.
  const obsidian = detectObsidian();
  checks.push({
    id: 'obsidian', label: 'Obsidian', required: false, ok: obsidian.present,
    detail: obsidian.app_path || (obsidian.vault_path ? 'not found as an app, but a vault path is configured' : 'not found'),
    fix: obsidian.present ? undefined : manualInstall('obsidian'),
  });

  return checks;
}

function writeSecretToEnvFile(hub, name, value) {
  fs.mkdirSync(hub, { recursive: true });

  const envPath = path.join(hub, '.env');
  let lines = [];
  if (fs.existsSync(envPath)) {
    lines = fs.readFileSync(envPath, 'utf8').split('\n').filter(Boolean);
  }
  const filtered = lines.filter((l) => !l.startsWith(`${name}=`));
  filtered.push(`${name}=${value}`);
  fs.writeFileSync(envPath, filtered.join('\n') + '\n', { mode: 0o600 });
  // `mode` only applies when the file is created; a file that already existed keeps its old permissions.
  fs.chmodSync(envPath, 0o600);

  // Belt-and-suspenders: if the hub ever becomes a git repo, .env never
  // gets committed from under the user.
  const gitignorePath = path.join(hub, '.gitignore');
  let existing = '';
  if (fs.existsSync(gitignorePath)) existing = fs.readFileSync(gitignorePath, 'utf8');
  if (!existing.split('\n').includes('.env')) {
    const sep = existing.length === 0 || existing.endsWith('\n') ? '' : '\n';
    fs.writeFileSync(gitignorePath, existing + sep + '.env\n');
  }
}

// A pasted key is one token: 8-512 characters, no whitespace of any kind (a newline in a
// header value is an injection, and a stray space is just a mistake).
const KEY_SHAPE = /^\S{8,512}$/;

async function handleSecret(req, res) {
  let body;
  try {
    const raw = await readBody(req);
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return sendJSON(res, 400, { ok: false, error: 'invalid JSON' });
  }

  const name = typeof body.name === 'string' ? body.name : '';
  const value = typeof body.value === 'string' ? body.value.trim() : '';

  // Never let a request body reach a log line, an error message, or a
  // stack trace below this point.
  if (!ALLOWED_SECRETS.has(name) || value.length === 0) {
    return sendJSON(res, 400, { ok: false, error: 'unsupported secret name or empty value' });
  }
  if (!KEY_SHAPE.test(value)) {
    return sendJSON(res, 400, { ok: false, error: 'that does not look like a key (8-512 characters, no spaces)' });
  }

  try {
    makeHub();
    writeSecretToEnvFile(config.hub, name, value);
  } catch {
    return sendJSON(res, 500, { ok: false, error: 'failed to save secret' });
  }

  const masked = value.length > 4 ? '•'.repeat(value.length - 4) + value.slice(-4) : value;
  sendJSON(res, 200, { ok: true, masked });
}

// POST /api/secret/check { name, value } -- says whether a pasted key looks right, and
// where the provider has a free "who am I" endpoint, whether the provider accepts it.
// It saves nothing: the page saves through /api/secret afterwards. The key travels only
// in a header to the provider's own fixed URL (the table below; the caller never names a
// URL). verdict: 'invalid' (the provider said no, or the shape is wrong), 'valid' (the
// provider said yes), 'format' (the shape is fine but there is no online check for this
// provider), 'unknown' (the provider could not be reached, so nothing is claimed).
// Nothing here ever returns the key.
const KEY_CHECKS = {
  ELEVENLABS_API_KEY: {
    url: 'https://api.elevenlabs.io/v1/user', header: 'xi-api-key',
    judge: (status, json) => (status === 200 ? 'valid' : (json && json.detail && json.detail.code === 'invalid_api_key') ? 'invalid' : 'unknown'),
  },
  GEMINI_API_KEY: {
    url: 'https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', header: 'x-goog-api-key',
    judge: (status, json) => (status === 200 ? 'valid' : (json && json.error && Array.isArray(json.error.details) && json.error.details.some((d) => d && d.reason === 'API_KEY_INVALID')) ? 'invalid' : 'unknown'),
  },
  // Telegram's bot API takes the token in the path, so it is built per request below.
  TELEGRAM_BOT_TOKEN: {
    shape: /^\d{5,}:[A-Za-z0-9_-]{20,}$/,
    build: (value) => ({ url: 'https://api.telegram.org/bot' + value + '/getMe', header: null }),
    judge: (status) => (status === 200 ? 'valid' : status === 401 || status === 404 ? 'invalid' : 'unknown'),
  },
  // FAL_KEY and any other catalog key: no free endpoint is known, so only the shape is checked.
};

async function handleSecretCheck(req, res) {
  let body;
  try {
    const raw = await readBody(req);
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return sendJSON(res, 400, { ok: false, error: 'invalid JSON' });
  }
  const name = typeof body.name === 'string' ? body.name : '';
  const value = typeof body.value === 'string' ? body.value.trim() : '';
  if (!(ALLOWED_SECRETS.has(name) || name === 'TELEGRAM_BOT_TOKEN') || value.length === 0) {
    return sendJSON(res, 400, { ok: false, error: 'unsupported secret name or empty value' });
  }
  const spec = KEY_CHECKS[name] || {};
  if (!KEY_SHAPE.test(value) || (spec.shape && !spec.shape.test(value))) {
    return sendJSON(res, 200, { ok: true, verdict: 'invalid', reason: 'shape' });
  }
  if (!spec.judge) return sendJSON(res, 200, { ok: true, verdict: 'format' });

  const target = spec.build ? spec.build(value) : { url: spec.url, header: spec.header };
  try {
    const r = await fetch(target.url, {
      headers: target.header ? { [target.header]: value } : {},
      signal: AbortSignal.timeout(8000),
    });
    let json = null;
    try { json = await r.json(); } catch { /* not JSON */ }
    return sendJSON(res, 200, { ok: true, verdict: spec.judge(r.status, json), reason: 'provider' });
  } catch {
    return sendJSON(res, 200, { ok: true, verdict: 'unknown', reason: 'offline' });
  }
}

// POST /api/git-init -- the `done` skill commits the hub, which fails
// outright if the hub isn't a git repo yet. This does that one step for the
// user.
//
// Identity: a global identity, if the user already has one, is used and left
// alone. If they have none, we set one ON THIS REPOSITORY ONLY. That is a
// deliberate reversal of the earlier "advisory, never automatic" line, and the
// reason is the audience: someone who has never heard of git cannot be asked to
// run `git config --global`, and until they do, every single `/done` fails.
// The hub is a private local repository whose commits are never pushed
// anywhere, so a placeholder author on it costs nothing and unblocks everything.
// We never touch the user's global config.
async function handleGitInit(req, res) {
  try {
    makeHub();
  } catch (e) {
    return sendJSON(res, 500, { ok: false, error: 'failed to create hub directory: ' + e.message });
  }

  const alreadyRepo = fs.existsSync(path.join(config.hub, '.git')) || insideOtherRepo(config.hub);
  if (!alreadyRepo) {
    const init = runCommand('git', ['-C', config.hub, 'init']);
    if (!init.ok) {
      return sendJSON(res, 500, { ok: false, error: 'git init failed', detail: init.output || init.error });
    }
  }

  const readIdentity = () => {
    const name = runCommand('git', ['-C', config.hub, 'config', 'user.name']);
    const email = runCommand('git', ['-C', config.hub, 'config', 'user.email']);
    return {
      ok: Boolean(name.ok && name.output && email.ok && email.output),
      name: name.output,
      email: email.output,
    };
  };

  let identity = readIdentity();
  let identitySetHere = false;
  if (!identity.ok) {
    // Repo-local only -- no --global anywhere in this call.
    runCommand('git', ['-C', config.hub, 'config', 'user.name', 'Shufi']);
    runCommand('git', ['-C', config.hub, 'config', 'user.email', 'shufi@localhost']);
    identity = readIdentity();
    identitySetHere = identity.ok;
  }

  sendJSON(res, 200, {
    ok: true,
    already_repo: alreadyRepo,
    created: !alreadyRepo,
    identity_ok: identity.ok,
    identity_set_here: identitySetHere,
    identity: identity.ok ? { name: identity.name, email: identity.email } : null,
    error: identity.ok ? undefined : 'could not set an author for this folder',
  });
}

// POST /api/telegram-install -- runs the two `claude plugin` commands the
// user would otherwise type by hand. Idempotent: if the CLI's own output
// says "already installed"/"already added", that's treated as success
// rather than failure, since a non-zero exit on a repeat run is the more
// likely behavior than a clean no-op.
function looksAlreadyDone(text) {
  return /already (installed|added|exists|present)/i.test(text || '');
}

async function handleTelegramInstall(req, res) {
  const marketplace = runCommand(claudeBin(), ['plugin', 'marketplace', 'add', 'anthropics/claude-plugins-official']);
  const marketplaceOk = marketplace.ok || looksAlreadyDone(marketplace.output);

  const install = runCommand(claudeBin(), ['plugin', 'install', 'telegram@claude-plugins-official']);
  const installOk = install.ok || looksAlreadyDone(install.output);

  const ok = marketplaceOk && installOk;
  sendJSON(res, ok ? 200 : 500, {
    ok,
    marketplace: {
      ok: marketplaceOk,
      already: !marketplace.ok && looksAlreadyDone(marketplace.output),
      detail: marketplace.output || marketplace.error,
    },
    install: {
      ok: installOk,
      already: !install.ok && looksAlreadyDone(install.output),
      detail: install.output || install.error,
    },
  });
}

// GET /api/telegram-status -- read-only, so the page can show "send your
// bot any message, then click Pair" without the user ever touching a
// terminal. This never writes access.json -- /telegram:configure and
// /telegram:access own that file exclusively. Schema is the official
// plugin's own (telegram@claude-plugins-official, server.ts's `Access` /
// `PendingEntry` types): { dmPolicy, allowFrom: string[], groups,
// pending: Record<code, {senderId, chatId, createdAt, expiresAt, replies}> }.
const TELEGRAM_ACCESS_PATH = path.join(os.homedir(), '.claude', 'channels', 'telegram', 'access.json');

function handleTelegramStatus(req, res) {
  let access;
  try {
    access = JSON.parse(fs.readFileSync(TELEGRAM_ACCESS_PATH, 'utf8'));
  } catch {
    // Missing file means the official plugin's channel server has never run
    // yet (not installed, or installed but never started) -- not an error.
    return sendJSON(res, 200, { ok: true, configured: false, policy: null, allow_count: 0, pending: [] });
  }

  const now = Date.now();
  const pending = Object.entries(access.pending || {})
    .map(([code, p]) => ({ code, sender_id: p.senderId, created_at: p.createdAt, expires_at: p.expiresAt }))
    .filter((p) => typeof p.expires_at !== 'number' || p.expires_at > now);

  sendJSON(res, 200, {
    ok: true,
    configured: true,
    policy: access.dmPolicy || null,
    allow_count: Array.isArray(access.allowFrom) ? access.allowFrom.length : 0,
    pending,
  });
}

// --- Skill materialization boundary -------------------------------------
// Moving a skill's directory between optional-skills/ and skills/ (so
// Claude Code actually loads/unloads it -- a config flag alone would be
// another inert setting, the same defect class obsidian_vault had before
// this file's earlier pass) is a separate piece of work. This server calls
// into it rather than keeping a second copy of that logic.
//
// Contract expected -- as of writing this, NOT YET present anywhere in the
// repo (checked: no optional-skills/ directory, no function or file
// matching materializ/enableSkill/toggleSkill/moveSkill in the tree):
//
//   file:    setup/skills-materializer.mjs
//   export:  async function setSkillEnabled(pluginRoot, skillId, enabled)
//   returns: { ok: boolean,
//              action: 'enabled' | 'disabled' | 'already-enabled'
//                     | 'already-disabled' | 'not-found' | 'error',
//              error?: string }
//   behavior:
//     - enabled:true  moves <pluginRoot>/optional-skills/<skillId> to
//       <pluginRoot>/skills/<skillId>; if it's already under skills/,
//       no-op with action:'already-enabled'.
//     - enabled:false does the reverse; already under optional-skills/ ->
//       no-op with action:'already-disabled'.
//     - skillId missing from BOTH directories -> { ok:false, action:'not-found' }.
//     - never throws -- catches its own fs errors into { ok:false, action:'error', error }.
//
// Until that file exists, POST /api/skills reports 501 honestly instead of
// silently no-op'ing or reimplementing the same fs.rename here.
// Keep START-HERE.md true after anything is added or removed. Never fails the request that called it.
function refreshGuide() {
  if (!config.hub || !fs.existsSync(config.hub)) return;
  try { writeGuide(config.hub, { root: PLUGIN_ROOT }); } catch (e) { console.error('start-here page: ' + e.message); }
}

async function materializeSkill(skillId, enabled) {
  let mod;
  try {
    mod = await import('./skills-materializer.mjs');
  } catch {
    return { ok: false, action: 'not-implemented', error: 'skills materializer not built yet -- see the contract comment above materializeSkill() in setup/server.mjs' };
  }
  try {
    return await mod.setSkillEnabled(PLUGIN_ROOT, skillId, enabled);
  } catch (e) {
    return { ok: false, action: 'error', error: e.message };
  }
}

// GET /api/skills -- the catalog plus live state: whether each skill is
// currently materialized into skills/ (installed) and, where the catalog
// declares a `detect` key, whether its precondition currently holds.
function skillRows() {
  return SKILLS_CATALOG.map((s) => {
    // A recommended external install (`install` array) has no directory here:
    // it is never "enabled" from this server, the page shows its commands.
    const enabled = !s.install && fs.existsSync(path.join(PLUGIN_ROOT, 'skills', s.id));
    const preconditionMet = s.detect === 'obsidian' ? detectObsidian().present : s.detect === 'accelerator' ? Boolean(detectAccelerator()) : null;
    // A folder that is there but has no SKILL.md (or a dangling link) is damaged: Claude cannot load it.
    const damaged = enabled && !fs.existsSync(path.join(PLUGIN_ROOT, 'skills', s.id, 'SKILL.md'));
    // `run.command` is only ever SHOWN to copy (never executed here): {dir} becomes the skill's
    // folder as it sits right now, under skills/ once switched on or optional-skills/ before.
    const run = s.run && { ...s.run, command: s.run.command.replace('{dir}', path.join(PLUGIN_ROOT, enabled ? 'skills' : 'optional-skills', s.id)) };
    return { ...s, ...(run ? { run } : {}), enabled, damaged, precondition_met: preconditionMet };
  });
}
function handleSkillsList(req, res) {
  sendJSON(res, 200, { ok: true, skills: skillRows() });
}

// GET /api/layers?lang=he|en -- one line per part (brain, memory, skills,
// tools, connections) and the "N ready, M to set up, K broken" summary. The
// same function prints `shufi doctor`'s summary (via agent.mjs layers).
function handleLayers(req, res, url) {
  const lang = url.searchParams.get('lang') === 'he' ? 'he' : 'en';
  const hubExists = Boolean(config.hub && fs.existsSync(path.join(config.hub, 'MEMORY.md')));
  const hubRecorded = Boolean((process.env.JARVIS_HUB || '').trim()) || fs.existsSync(path.join(os.homedir(), '.jarvis-hub-path'));
  const mcpState = readMcpState();
  const snap = {
    cfg: { hub: config.hub, hub_exists: hubExists, hub_recorded: hubRecorded },
    preflight: PREFLIGHT, skills: skillRows(), tools: TOOLS_CATALOG.map((t) => toolStatus(t, mcpState)),
  };
  const brain = url.searchParams.get('brain');
  if (['ready', 'missing', 'old', 'signed-out', 'hook'].includes(brain)) snap.brain = brain;
  sendJSON(res, 200, { ok: true, ...computeLayers(snap, lang) });
}

// POST /api/skills {id, enabled} -- toggle one skill. See the materializer
// contract above for what actually moves the directory.
async function handleSkillsSet(req, res) {
  let body;
  try {
    const raw = await readBody(req);
    body = raw ? JSON.parse(raw) : {};
  } catch {
    return sendJSON(res, 400, { ok: false, error: 'invalid JSON' });
  }

  const id = typeof body.id === 'string' ? body.id : '';
  const enabled = Boolean(body.enabled);
  const entry = SKILLS_CATALOG.find((s) => s.id === id);
  if (!entry) {
    return sendJSON(res, 400, { ok: false, error: 'unknown skill id: ' + id });
  }
  if (entry.install) {
    return sendJSON(res, 400, { ok: false, error: 'this one is installed from its own source, not switched on here: ' + entry.install.join(' ; ') });
  }

  if (enabled && entry.detect === 'accelerator' && !detectAccelerator()) {
    return sendJSON(res, 409, { ok: false, id, enabled, action: 'unsupported', error: 'this computer cannot run it: it needs ' + (entry.requires_tool || 'an Apple Silicon Mac or an NVIDIA card') });
  }

  const result = await materializeSkill(id, enabled);
  const status = result.ok ? 200 : result.action === 'not-implemented' ? 501 : 500;
  sendJSON(res, status, { ok: result.ok, id, enabled, action: result.action, error: result.error });
}

let PREFLIGHT = runPreflight();

const server = http.createServer(async (req, res) => {
  let url;
  try {
    url = new URL(req.url, `http://127.0.0.1:${port}`);
  } catch {
    return reject403(res);
  }

  if (!isTrustedOrigin(req)) return reject403(res);
  if (!tokenMatches(extractToken(req, url))) return reject403(res);

  try {
    if (req.method === 'GET' && url.pathname === '/') return serveIndex(res);
    const asset = req.method === 'GET' && /^\/assets\/shufi\/([a-z0-9-]+)\.webp$/.exec(url.pathname);
    if (asset) return serveAsset(res, asset[1]);
    const guide = req.method === 'GET' && /^\/assets\/guide\/([a-z0-9-]+)\.svg$/.exec(url.pathname);
    if (guide) return serveGuide(res, guide[1]);
    const font = req.method === 'GET' && /^\/assets\/fonts\/([A-Za-z0-9._%-]+)\.woff2$/.exec(url.pathname);
    if (font) return serveFont(res, font[1]);
    if (req.method === 'GET' && url.pathname === '/api/state') return serveState(res);
    if (req.method === 'GET' && url.pathname === '/api/layers') return handleLayers(req, res, url);
    if (req.method === 'GET' && url.pathname === '/api/preflight') {
      // ?refresh=1 re-runs every check live (a few subprocess spawns, tens
      // of ms) instead of returning the snapshot taken at server startup --
      // for a "Recheck" button after the user just ran a fix in another
      // terminal. Plain GET stays cheap and returns the cached snapshot.
      const checks = url.searchParams.get('refresh') ? runPreflight() : PREFLIGHT;
      return sendJSON(res, 200, { checks });
    }
    if (req.method === 'POST' && url.pathname === '/api/config') return await handleConfig(req, res);
    if (req.method === 'POST' && url.pathname === '/api/heartbeat') return handleHeartbeat(req, res);
    if (req.method === 'POST' && url.pathname === '/api/lang') return await handleLang(req, res);
    if (req.method === 'POST' && url.pathname === '/api/secret') return await handleSecret(req, res);
    if (req.method === 'POST' && url.pathname === '/api/secret/check') return await handleSecretCheck(req, res);
    if (req.method === 'POST' && url.pathname === '/api/git-init') return await handleGitInit(req, res);
    if (req.method === 'POST' && url.pathname === '/api/telegram-install') return await handleTelegramInstall(req, res);
    if (req.method === 'GET' && url.pathname === '/api/telegram-status') return handleTelegramStatus(req, res);
    if (req.method === 'GET' && url.pathname === '/api/phone/status') return handlePhoneStatus(req, res);
    if (req.method === 'POST' && url.pathname === '/api/phone/start') return await handlePhoneStart(req, res);
    if (req.method === 'POST' && url.pathname === '/api/phone/trust') return await handlePhoneTrust(req, res);
    if (req.method === 'POST' && url.pathname === '/api/phone/stop') return await handlePhoneStop(req, res);
    if (req.method === 'POST' && url.pathname === '/api/phone/approve') return await handlePhoneApprove(req, res);
    if (req.method === 'POST' && url.pathname === '/api/telegram/auto-create') return await handleTelegramAutoCreate(req, res);
    if (req.method === 'GET' && url.pathname === '/api/telegram/auto-status') return handleTelegramAutoStatus(req, res);
    if (req.method === 'GET' && url.pathname === '/api/skills') return handleSkillsList(req, res);
    if (req.method === 'GET' && url.pathname === '/api/goals') return sendJSON(res, 200, { ok: true, goals: GOALS });
    if (req.method === 'POST' && url.pathname === '/api/skills') { await handleSkillsSet(req, res); return refreshGuide(); }
    if (req.method === 'POST' && url.pathname === '/api/setup-all') return await handleSetupAll(req, res);
    if (req.method === 'POST' && url.pathname === '/api/install-tool') return await handleInstallTool(req, res);
    if (req.method === 'GET' && url.pathname === '/api/tools') return handleToolsList(req, res);
    if (req.method === 'POST' && url.pathname === '/api/tools/install') { await handleToolsInstall(req, res); return refreshGuide(); }
    if (req.method === 'POST' && url.pathname === '/api/tools/connect') { await handleToolsConnect(req, res); return refreshGuide(); }
    if (req.method === 'POST' && url.pathname === '/api/telegram-token') return await handleTelegramToken(req, res);
  } catch {
    return sendJSON(res, 500, { ok: false, error: 'internal error' });
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('not found');
});

let shuttingDown = false;
// ---------------------------------------------------------------------------
// Automation. The audience for this page includes people who have never heard
// of git, and the honest way to serve them is to do the work rather than to
// explain it well. Everything below is something a person would otherwise have
// had to do by hand in a terminal.
// ---------------------------------------------------------------------------

// POST /api/setup-all -- the whole install behind one press. Every step is
// individually idempotent, and one failing step never aborts the rest: the
// caller gets a per-step result so the page can show exactly what did and did
// not happen, instead of a single unhelpful false.
async function handleSetupAll(req, res) {
  let body = {};
  try {
    const raw = await readBody(req);
    body = raw ? JSON.parse(raw) : {};
  } catch { /* an empty body is the normal case -- use the defaults */ }

  if (typeof body.hub === 'string' && body.hub.trim()) chooseHub(body.hub);

  const steps = [];
  const step = (id, label, fn) => {
    try {
      const detail = fn();
      steps.push({ id, label, ok: true, detail: detail === undefined ? null : detail });
    } catch (e) {
      steps.push({ id, label, ok: false, error: e.message });
    }
  };

  step('folder', 'Making a place for its memory', () => {
    writeConfig();
    const pointer = writeHubPointer(config.hub);
    const seed = seedHub(config.hub);
    return { hub: config.hub, work: workspaceOf(config.hub), pointer, seed };
  });

  // The second brain: knowledge/, raw/ and wiki/ folders, the short block in the user's own
  // ~/.claude/CLAUDE.md that points Claude at them, and the check that the memory hooks are wired.
  // The same script as the memory-setup skill. It only creates what is missing, never overwrites a
  // file, backs up CLAUDE.md before touching it, and a second run says "Nothing to do".
  step('brain', 'Building your second brain', () => {
    const script = path.join(PLUGIN_ROOT, 'skills', 'memory-setup', 'scripts', 'memory-setup.mjs');
    if (!fs.existsSync(script)) return { skipped: true, reason: 'memory-setup script not found' };
    const r = spawnSync(process.execPath, [script, '--hub', config.hub], { encoding: 'utf8', timeout: 30000 });
    if (r.error || r.status !== 0) throw new Error((r.error && r.error.message) || (r.stderr || '').trim() || 'memory-setup failed');
    const out = String(r.stdout || '');
    const errRows = out.split('\n').filter((l) => /^\s+error\s/.test(l));
    if (errRows.length) throw new Error(errRows[0].trim());
    return { summary: out.trim().split('\n').filter(Boolean).pop() || '' };
  });

  step('history', 'Turning on its history', () => {
    // Best effort by design: without git the memory is still a folder of text
    // files that works exactly the same, so a machine with no git gets a note,
    // not a failed step.
    if (!hasCommand('git')) return { skipped: true, reason: 'git not installed' };
    const alreadyRepo = fs.existsSync(path.join(config.hub, '.git'));
    // Never a repository inside theirs: a memory they already keep in their own repository stays in it.
    if (!alreadyRepo && insideOtherRepo(config.hub)) return { skipped: true, reason: 'already part of your own repository' };
    if (!alreadyRepo) {
      const init = runCommand('git', ['-C', config.hub, 'init']);
      if (!init.ok) return { skipped: true, reason: init.output || 'git init failed' };
    }
    const has = (k) => {
      const r = runCommand('git', ['-C', config.hub, 'config', k]);
      return Boolean(r.ok && r.output);
    };
    // Repo-local only. See handleGitInit for why this is set rather than asked.
    if (!has('user.name')) runCommand('git', ['-C', config.hub, 'config', 'user.name', 'Shufi']);
    if (!has('user.email')) runCommand('git', ['-C', config.hub, 'config', 'user.email', 'shufi@localhost']);
    return { created: !alreadyRepo };
  });

  // Obsidian, if it is there. Silence is the right outcome when it is not --
  // this is an extra, and a person who does not use Obsidian should never see
  // it presented as something that failed.
  step('notes', 'Looking for Obsidian', () => {
    const obs = detectObsidian();
    if (!obs || !obs.present) return { found: false };
    if (!config.obsidian_vault) return { found: true, linked: false, reason: 'no-vault-chosen' };
    const link = linkVaultToHub(config.obsidian_vault, config.hub);
    return { found: true, ...link };
  });

  const enabled = [];
  const failed = [];
  for (const skill of SKILLS_CATALOG.filter((sk) => sk.default && !sk.install)) {
    const dir = path.join(PLUGIN_ROOT, 'skills', skill.id);
    if (fs.existsSync(dir)) { enabled.push(skill.id); continue; }
    try {
      const r = await materializeSkill(skill.id, true);
      (r && r.ok ? enabled : failed).push(skill.id);
    } catch { failed.push(skill.id); }
  }
  steps.push({
    id: 'skills',
    label: 'Switching on the basics',
    ok: failed.length === 0,
    detail: { enabled, failed },
  });

  // Connections. Only MCP servers that are on by default AND need no secret are
  // connected here -- those are the ones that cost the user nothing and ask for
  // nothing. CLIs are never installed from setup-all: an install changes the
  // machine, so it stays an explicit click on the Tools step. One tool failing
  // never stops the next; the step is ok=false only to LIST the failures.
  {
    const connected = [];
    const already = [];
    const failedTools = [];
    let skipped = null;
    const candidates = TOOLS_CATALOG.filter(
      (t) => t.kind === 'mcp' && t.default && !(t.secret || (t.mcp && t.mcp.header_secret)),
    );
    if (candidates.length && !hasClaude()) {
      skipped = 'claude CLI not found';
    } else {
      const present = readMcpState();
      for (const t of candidates) {
        if (isMcpPresent(t, present)) { already.push(t.id); continue; }
        try {
          const r = await connectMcp(t, null);
          (r.ok ? connected : failedTools).push(t.id);
        } catch { failedTools.push(t.id); }
      }
    }
    steps.push({
      id: 'tools',
      label: 'Connecting the basics',
      ok: failedTools.length === 0,
      detail: { connected, already, failed: failedTools, skipped },
    });
  }

  // Extras, only when the caller asks (the double-click installer does; the page's Basics button does not).
  // What qualifies is marked `quick: true` in the catalogs: free, no key, no account, no Homebrew and no
  // sudo. Everything else (paid keys, sign-ins, Obsidian, brew-only tools, third-party installers) stays a
  // card on the setup page.
  if (body.extras === true) {
    const done = { skills: [], tools: [], skipped: [] };
    for (const t of TOOLS_CATALOG.filter((x) => x.quick)) {
      try {
        if (t.kind === 'mcp') {
          if (!hasClaude()) { done.skipped.push(t.id + ': claude CLI not found'); continue; }
          if (isMcpPresent(t, readMcpState())) { done.tools.push(t.id); continue; }
          const r = await connectMcp(t, null);
          (r.ok ? done.tools : done.skipped).push(r.ok ? t.id : t.id + ': ' + (r.error || 'not connected'));
        } else if (t.kind === 'cli') {
          if (toolStatus(t).installed) { done.tools.push(t.id); done.skills.push(...await switchOnToolSkills(t)); continue; }
          const npmArgs = t.install && t.install.npm;
          const prefix = hasCommand('npm') ? runCommand('npm', ['prefix', '-g']) : { ok: false };
          let writable = false;
          try { fs.accessSync(prefix.output, fs.constants.W_OK); writable = prefix.ok; } catch { /* not writable */ }
          if (!npmArgs || !writable) { done.skipped.push(t.id + ': no npm folder it may write to (never uses sudo)'); continue; }
          const r = await runAsync('npm', npmArgs);
          if (r.ok && toolStatus(t).installed) { done.tools.push(t.id); done.skills.push(...await switchOnToolSkills(t)); }
          else done.skipped.push(t.id + ': ' + (r.ok ? 'installed but not on PATH yet' : 'install failed'));
        }
      } catch (e) { done.skipped.push(t.id + ': ' + e.message); }
    }
    for (const sk of SKILLS_CATALOG.filter((x) => x.quick && !x.install)) {
      if (done.skills.includes(sk.id)) continue;
      const m = fs.existsSync(path.join(PLUGIN_ROOT, 'skills', sk.id)) ? { ok: true } : await materializeSkill(sk.id, true);
      (m && m.ok ? done.skills : done.skipped).push(m && m.ok ? sk.id : sk.id + ': ' + ((m && m.error) || 'not switched on'));
    }
    steps.push({ id: 'extras', label: 'Switching on the free extras', ok: true, detail: done });
  }

  step('checkup', IS_MAC ? 'Checking your Mac' : 'Checking your computer', () => {
    PREFLIGHT = runPreflight();
    const blocking = PREFLIGHT.filter((c) => c.required && !c.ok);
    if (blocking.length) throw new Error(blocking.map((c) => c.label).join(', ') + ' needs attention');
    return { checks: PREFLIGHT.length };
  });

  refreshGuide();
  sendJSON(res, 200, { ok: steps.every((st) => st.ok), steps, config });
}

// POST /api/install-tool { tool } -- installs one known optional tool through
// Homebrew, and only on an explicit request. The allowlist is the whole safety
// model: nothing here takes a package name from the caller.
const INSTALLABLE = Object.keys(PACKAGES).filter((k) => k !== 'git');

async function handleInstallTool(req, res) {
  let body;
  try {
    body = JSON.parse((await readBody(req)) || '{}');
  } catch {
    return sendJSON(res, 400, { ok: false, error: 'invalid JSON' });
  }
  const tool = String(body.tool || '');
  if (!INSTALLABLE.includes(tool)) {
    return sendJSON(res, 400, { ok: false, error: 'unknown tool: ' + tool });
  }
  const pkg = PACKAGES[tool];

  // bun on a Mac: Shufi's own pinned, checksum-verified copy in ~/.shufi/bun. No Homebrew, no sudo.
  if (tool === 'bun' && IS_MAC) {
    const r = await runAsync('/bin/sh', [path.join(PLUGIN_ROOT, 'bin', 'shufi'), 'bun'], { timeout: 600_000 });
    PREFLIGHT = runPreflight();
    if (r.ok) return sendJSON(res, 200, { ok: true, tool, via: 'shufi', detail: tail(r.output, 300) });
    return sendJSON(res, 200, { ok: false, error: 'no-installer', manual: manualInstall(tool), url: pkg.url, detail: tail(r.output, 300) });
  }

  // Pick the manager this machine actually has. Anything that needs a password
  // (apt, dnf) is never run from here -- a web page silently invoking sudo is
  // not something a user can consent to, so those become a copyable line.
  let cmd = null;
  let args = null;
  if (IS_MAC && hasCommand('brew')) { cmd = 'brew'; args = pkg.brew; }
  else if (IS_WIN && pkg.winget && hasCommand('winget')) { cmd = 'winget'; args = ['install', '--silent', '--accept-package-agreements', '--accept-source-agreements', '--id', pkg.winget]; }

  if (!cmd) {
    return sendJSON(res, 200, {
      ok: false,
      error: 'no-installer',
      manual: manualInstall(tool),
      url: pkg.url,
    });
  }

  const r = runCommand(cmd, args);
  PREFLIGHT = runPreflight();
  sendJSON(res, 200, { ok: r.ok, tool, via: cmd, detail: (r.output || r.error || '').slice(-2000) });
}

// ---------------------------------------------------------------------------
// Tools (connections). Driven entirely by setup/tools-catalog.json.
//
// Safety model, same as the rest of this file: the catalog is the allowlist.
// The browser sends an `id` (and, for a connector that needs one, a secret) --
// never a package name, URL, command or path. Every process below is started
// with execFile and an argument array, so there is no shell to inject into.
// Nothing here ever runs sudo, apt or dnf; where those would be needed the
// caller gets a copyable line instead.
// ---------------------------------------------------------------------------

// Async runner for the slow things (brew/npm/pip/gh/claude). The old
// runCommand blocks the event loop, which is fine for a 20ms `--version` but
// not for a 60-second `brew install`: a blocked loop cannot answer the page's
// heartbeat, and the idle checker would then conclude the tab was closed and
// shut the server down mid-install. So: async, plus a keep-alive that counts
// "a command is running" as activity.
//
// `scrub` is a list of strings (a secret) removed from every piece of output
// and from the error text -- execFile's own error message contains the whole
// command line, which would include a Bearer token.
function runAsync(cmd, args, { timeout = 300_000, scrub = [] } = {}) {
  return new Promise((resolve) => {
    const keepAlive = setInterval(() => { lastHeartbeat = Date.now(); }, 3_000);
    const clean = (text) => {
      let out = String(text || '');
      for (const s of scrub) if (s) out = out.split(s).join('[hidden]');
      return out.replace(/(Bearer\s+)\S+/gi, '$1[hidden]');
    };
    // On Windows npm is npm.cmd, which cannot be spawned without a shell. Args
    // for that case come only from the catalog, never from the caller.
    const useShell = IS_WIN && (cmd === 'npm' || cmd === 'npx');
    try {
      execFile(cmd, args, { encoding: 'utf8', timeout, maxBuffer: 8 * 1024 * 1024, shell: useShell, stdio: ['ignore', 'pipe', 'pipe'] }, (err, stdout, stderr) => {
        clearInterval(keepAlive);
        const output = clean(((stdout || '') + '\n' + (stderr || '')).trim());
        if (err) resolve({ ok: false, output, error: clean(err.killed ? 'timed out' : err.message) });
        else resolve({ ok: true, output });
      });
    } catch (e) {
      clearInterval(keepAlive);
      resolve({ ok: false, output: '', error: clean(e.message) });
    }
  });
}

function tail(text, n = 500) {
  const t = String(text || '').trim();
  return t.length > n ? t.slice(-n) : t;
}

// What Claude Code has registered, read straight from the config files rather
// than by shelling out to `claude mcp list`, which health-checks every
// configured server and can take many seconds. User-scope servers live under
// the top-level `mcpServers` key of ~/.claude.json. A server that arrives via an
// installed plugin is not in that file; it shows up as an `<id>@<marketplace>`
// key in ~/.claude/settings.json `enabledPlugins`. The plugin match is best
// effort. Missing or unparseable files simply mean "nothing registered".
function readMcpState() {
  const servers = new Set();
  const plugins = [];
  try {
    const cfg = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude.json'), 'utf8'));
    if (cfg && cfg.mcpServers && typeof cfg.mcpServers === 'object') {
      for (const name of Object.keys(cfg.mcpServers)) servers.add(name);
    }
  } catch { /* not connected to anything yet */ }
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.claude', 'settings.json'), 'utf8'));
    if (settings && settings.enabledPlugins && typeof settings.enabledPlugins === 'object') {
      for (const [key, on] of Object.entries(settings.enabledPlugins)) if (on) plugins.push(key.toLowerCase());
    }
  } catch { /* no settings file */ }
  return { servers, plugins };
}

// A Claude Code plugin from the catalog (kind: plugin) counts as present when
// settings.json enables it under its full name, e.g. composio@composio.
function isPluginPresent(tool, state) {
  const name = String((tool.detect && tool.detect.plugin) || (tool.plugin && tool.plugin.name) || '').toLowerCase();
  return Boolean(name) && state.plugins.includes(name);
}

function isMcpPresent(tool, state) {
  const name = (tool.detect && tool.detect.mcp) || tool.id;
  if (state.servers.has(name)) return true;
  return state.plugins.some((p) => p.split('@')[0] === name.toLowerCase());
}

// Is this desktop app installed? Bundle on a Mac, the existing Obsidian probe
// for Obsidian elsewhere, and a plain PATH lookup as a last resort.
function detectApp(appName, id) {
  if (IS_MAC) {
    const bundles = [`/Applications/${appName}.app`, path.join(os.homedir(), 'Applications', `${appName}.app`)];
    if (bundles.some((p) => fs.existsSync(p))) return true;
  }
  if (id === 'obsidian' && detectObsidian().app_path) return true;
  return hasCommand(appName.toLowerCase());
}

// The command this machine would use to install a cli/app tool, or null.
// Order: Homebrew on a Mac, winget on Windows, then npm, then pip (pipx
// preferred so it does not touch the system Python). apt/dnf are never run.
function pickInstaller(tool) {
  const inst = tool.install || {};
  if (IS_MAC && inst.brew && hasCommand('brew')) return { cmd: 'brew', args: inst.brew, via: 'brew' };
  if (IS_WIN && inst.winget && hasCommand('winget')) {
    return { cmd: 'winget', args: ['install', '--silent', '--accept-package-agreements', '--accept-source-agreements', '--id', inst.winget], via: 'winget' };
  }
  if (inst.npm && hasCommand('npm')) return { cmd: 'npm', args: inst.npm, via: 'npm' };
  if (inst.pip) {
    if (hasCommand('pipx')) return { cmd: 'pipx', args: ['install', inst.pip], via: 'pipx' };
    const py = IS_WIN ? 'python' : 'python3';
    if (hasCommand(py)) return { cmd: py, args: ['-m', 'pip', 'install', '--user', inst.pip], via: 'pip' };
  }
  return null;
}

// The copyable line for a tool we cannot install ourselves.
function manualFor(tool) {
  const inst = tool.install || {};
  if (PACKAGES[tool.id] && !(inst.npm || inst.pip)) return manualInstall(tool.id);
  // No Homebrew line on a Mac (see manualInstall): npm / pip lines or the download page instead.
  if (IS_WIN && inst.winget) return 'winget install ' + inst.winget;
  if (inst.npm) return 'npm ' + inst.npm.join(' ');
  if (inst.pip) return 'pipx install ' + inst.pip + '   (or: python3 -m pip install --user ' + inst.pip + ')';
  if (PACKAGES[tool.id]) return manualInstall(tool.id);
  return inst.url ? 'see ' + inst.url : null;
}

// One row for the page. `state`: ready | missing | not-connected | no-installer.
function toolStatus(tool, mcpState) {
  const row = { ...tool, installed: false, connected: null, state: 'missing', detail: '', can_install: false, can_connect: false, manual: null };
  const det = tool.detect || {};

  if (tool.kind === 'mcp') {
    const claudeOk = hasClaude();
    const present = isMcpPresent(tool, mcpState || readMcpState());
    row.installed = present;
    row.connected = present;
    row.can_connect = claudeOk;
    if (present) { row.state = 'ready'; row.detail = 'Connected'; }
    else {
      row.state = 'not-connected';
      row.detail = claudeOk ? 'Not connected yet' : 'Claude Code not found (neither the Claude app nor the claude command)';
      if (tool.mcp && tool.mcp.header_secret) row.detail += ' — needs a key';
    }
    return row;
  }

  if (tool.kind === 'plugin') {
    const claudeOk = hasClaude();
    row.installed = isPluginPresent(tool, mcpState || readMcpState());
    if (row.installed) { row.state = 'ready'; row.detail = 'Installed'; return row; }
    row.can_install = claudeOk;
    row.state = claudeOk ? 'missing' : 'no-installer';
    row.detail = claudeOk ? 'Not installed' : 'Claude Code not found (neither the Claude app nor the claude command)';
    return row;
  }

  if (tool.kind === 'repo') {
    const dir = det.dir ? expandHome(det.dir) : null;
    row.installed = Boolean(dir && fs.existsSync(dir));
    if (row.installed) { row.state = 'ready'; row.detail = dir; return row; }
    row.can_install = hasCommand('gh');
    row.state = row.can_install ? 'missing' : 'no-installer';
    row.detail = row.can_install ? 'Not downloaded yet' : 'Needs the GitHub CLI first';
    if (!row.can_install) row.manual = manualFor(TOOLS_CATALOG.find((t) => t.id === 'github') || {}) ;
    return row;
  }

  // cli / app
  row.installed = det.app ? detectApp(det.app, tool.id) : det.command ? hasCommand(det.command) : false;
  if (row.installed) { row.state = 'ready'; row.detail = 'Installed'; return row; }
  const installer = pickInstaller(tool);
  row.can_install = Boolean(installer);
  row.state = installer ? 'missing' : 'no-installer';
  row.manual = manualFor(tool);
  row.detail = installer ? 'Not installed' : 'Needs a manual install';
  return row;
}

function handleToolsList(req, res) {
  const mcpState = readMcpState();
  sendJSON(res, 200, { tools: TOOLS_CATALOG.map((t) => toolStatus(t, mcpState)) });
}

async function readJSONBody(req, res) {
  try {
    const raw = await readBody(req);
    return raw ? JSON.parse(raw) : {};
  } catch {
    sendJSON(res, 400, { ok: false, error: 'invalid JSON' });
    return null;
  }
}

// POST /api/lang { lang: 'he' | 'en' } -- remember the page's language toggle for the next run.
async function handleLang(req, res) {
  const body = await readJSONBody(req, res);
  if (body === null) return;
  const lang = body.lang;
  if (lang !== 'he' && lang !== 'en') return sendJSON(res, 400, { ok: false, error: 'lang must be he or en' });
  try {
    if (lang === 'he') {
      fs.mkdirSync(path.dirname(LANG_FILE), { recursive: true });
      fs.writeFileSync(LANG_FILE, 'he\n');
    } else {
      fs.rmSync(LANG_FILE, { force: true });
    }
  } catch (e) {
    return sendJSON(res, 500, { ok: false, error: 'could not save the language: ' + e.message });
  }
  sendJSON(res, 200, { ok: true, lang });
}

// POST /api/tools/install { id } -- install a cli/app tool, or clone a repo.
async function handleToolsInstall(req, res) {
  const body = await readJSONBody(req, res);
  if (body === null) return;
  const tool = TOOLS_CATALOG.find((t) => t.id === String(body.id || ''));
  if (!tool) return sendJSON(res, 400, { ok: false, error: 'unknown tool: ' + String(body.id || '') });
  if (tool.kind === 'mcp') return sendJSON(res, 400, { ok: false, error: 'this one is connected, not installed' });

  const fresh = (extra) => {
    PREFLIGHT = runPreflight();
    return { tool: toolStatus(tool), ...extra };
  };

  if (tool.kind === 'repo') {
    const clone = tool.clone || {};
    const dest = clone.dest ? expandHome(clone.dest) : null;
    if (!clone.repo || !dest) return sendJSON(res, 400, { ok: false, error: 'tool has no clone target' });
    if (fs.existsSync(dest)) return sendJSON(res, 200, { ok: true, ...fresh({ detail: 'Already downloaded' }) });
    if (!hasCommand('gh')) {
      return sendJSON(res, 200, { ok: false, error: 'GitHub CLI not installed — install it first, then run gh auth login', manual: manualFor(TOOLS_CATALOG.find((t) => t.id === 'github') || {}), ...fresh({}) });
    }
    const authed = await runAsync('gh', ['auth', 'status'], { timeout: 30_000 });
    if (!authed.ok) {
      return sendJSON(res, 200, { ok: false, error: 'GitHub CLI not signed in — run gh auth login', manual: 'gh auth login', ...fresh({}) });
    }
    try { fs.mkdirSync(path.dirname(dest), { recursive: true }); } catch (e) {
      return sendJSON(res, 200, { ok: false, error: 'could not create the folder: ' + e.message, ...fresh({}) });
    }
    const r = await runAsync('gh', ['repo', 'clone', clone.repo, dest]);
    if (!r.ok) {
      const text = (r.output || '') + ' ' + (r.error || '');
      const noAccess = /404|not found|could not resolve|permission|403|denied/i.test(text);
      return sendJSON(res, 200, {
        ok: false,
        error: noAccess ? 'No access yet — ask the repo owner to add your GitHub user' : 'download failed',
        detail: tail(r.output || r.error),
        ...fresh({}),
      });
    }
    return sendJSON(res, 200, { ok: true, ...fresh({ detail: 'Downloaded to ' + dest }) });
  }

  // A Claude Code plugin: both names come from the catalog, never from the
  // browser, and this runs only on an explicit press (setup-all never does).
  if (tool.kind === 'plugin') {
    const pl = tool.plugin || {};
    if (!pl.marketplace || !pl.name) return sendJSON(res, 400, { ok: false, error: 'tool has no plugin source' });
    if (isPluginPresent(tool, readMcpState())) return sendJSON(res, 200, { ok: true, tool: toolStatus(tool), skills_on: await switchOnToolSkills(tool), detail: 'Already installed' });
    if (!hasClaude()) return sendJSON(res, 200, { ok: false, error: 'Claude Code not found (neither the Claude app nor the claude command)', tool: toolStatus(tool) });
    const m = await runAsync(claudeBin(), ['plugin', 'marketplace', 'add', pl.marketplace], { timeout: 180_000 });
    // Adding a marketplace that is already there is not a failure.
    if (!m.ok && !/already/i.test((m.output || '') + ' ' + (m.error || ''))) {
      return sendJSON(res, 200, { ok: false, error: 'install failed', detail: tail(m.output || m.error), tool: toolStatus(tool) });
    }
    const r = await runAsync(claudeBin(), ['plugin', 'install', pl.name], { timeout: 180_000 });
    if (!r.ok) return sendJSON(res, 200, { ok: false, error: 'install failed', detail: tail(r.output || r.error), tool: toolStatus(tool) });
    // The skills that go with it (catalog `skills`, e.g. connect-app) are switched on in the same press.
    const skillsOn = await switchOnToolSkills(tool);
    const row = toolStatus(tool);
    // Claude Code said yes but does not list the plugin as on: say so instead of claiming a ready card.
    if (!row.installed) return sendJSON(res, 200, { ok: false, error: 'installed, but Claude Code does not list it as on yet: close Claude Code, open it again, then press Check again', tool: row, skills_on: skillsOn });
    return sendJSON(res, 200, { ok: true, tool: row, skills_on: skillsOn, detail: tool.after || 'Installed' });
  }

  // cli / app (a cli can carry `skills` too, e.g. anydoc -> office-docs: switched on once the program is there)
  const row = toolStatus(tool);
  if (row.installed) return sendJSON(res, 200, { ok: true, tool: row, skills_on: await switchOnToolSkills(tool), detail: 'Already installed' });
  const installer = pickInstaller(tool);
  if (!installer) {
    return sendJSON(res, 200, { ok: false, error: 'no-installer', manual: manualFor(tool), url: (tool.install || {}).url || null, tool: row });
  }
  const r = await runAsync(installer.cmd, installer.args);
  const after = fresh({ via: installer.via, detail: r.ok ? (tool.after || 'Installed') : tail(r.output || r.error, 1500) });
  // npm/pip can succeed yet leave the binary off this process's PATH; report
  // that honestly instead of claiming a ready tool.
  const ok = r.ok && after.tool.installed;
  const out = { ok, ...after };
  if (ok) out.skills_on = await switchOnToolSkills(tool);
  if (r.ok && !ok) out.detail = 'Installed, but it is not on your PATH yet — open a new terminal and it should appear.';
  if (!r.ok) out.error = 'install failed';
  sendJSON(res, 200, out);
}

// The skills a catalog tool brings with it (`skills`), switched on in the same press as the tool.
// Only ids that are in the skills catalog and ship here (never an external `install` row).
async function switchOnToolSkills(tool) {
  const on = [];
  for (const id of Array.isArray(tool.skills) ? tool.skills : []) {
    if (!SKILLS_CATALOG.some((s) => s.id === id && !s.install)) continue;
    const m = await materializeSkill(id, true);
    if (m && m.ok) on.push(id);
  }
  return on;
}

// Shared by POST /api/tools/connect and setup-all. Returns {ok, detail|error}.
// `secret` is already validated by the caller and is scrubbed from everything
// this returns, which in turn is all the page or a log could ever see.
async function connectMcp(tool, secret) {
  const m = tool.mcp || {};
  const scrub = secret ? [secret] : [];

  // Reconnecting with a new key must replace the old registration, so remove it
  // first. Failure here is fine (it may simply not exist, or be plugin-provided).
  if (readMcpState().servers.has(tool.id)) {
    await runAsync(claudeBin(), ['mcp', 'remove', '-s', 'user', tool.id], { timeout: 60_000, scrub });
  }

  let args;
  if (m.transport === 'http') {
    args = ['mcp', 'add', '--transport', 'http', '-s', 'user', tool.id, m.url];
    // -H is variadic in the claude CLI, so it goes last.
    if (m.header_secret) args.push('-H', 'Authorization: Bearer ' + secret);
  } else if (m.transport === 'stdio' && Array.isArray(m.command) && m.command.length) {
    args = ['mcp', 'add', '-s', 'user', tool.id, '--', ...m.command];
  } else {
    return { ok: false, error: 'catalog entry has no usable connector' };
  }

  const r = await runAsync(claudeBin(), args, { timeout: 120_000, scrub });
  if (!r.ok) return { ok: false, error: 'could not connect', detail: tail(r.output || r.error) };
  // Fixed text on success: the CLI's own output can echo the header it was given.
  return { ok: true, detail: tool.after || 'Connected' };
}

// POST /api/tools/connect { id, secret? } -- register an MCP server with Claude
// Code at user scope.
// Sends one MCP `initialize` with the key. Returns 'accepted', 'rejected'
// (401/403 only) or 'unknown' (network error, timeout, anything else). The key
// travels only in the Authorization header to the catalog's own URL.
async function probeHttpMcp(url, secret) {
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + secret,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'shufi-setup', version: '1' } },
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (r.status === 401 || r.status === 403) return 'rejected';
    return r.ok ? 'accepted' : 'unknown';
  } catch {
    return 'unknown';
  }
}

async function handleToolsConnect(req, res) {
  const body = await readJSONBody(req, res);
  if (body === null) return;
  const tool = TOOLS_CATALOG.find((t) => t.id === String(body.id || ''));
  if (!tool) return sendJSON(res, 400, { ok: false, error: 'unknown tool: ' + String(body.id || '') });
  if (tool.kind !== 'mcp') return sendJSON(res, 400, { ok: false, error: 'this one is installed, not connected' });

  const needsSecret = Boolean(tool.mcp && tool.mcp.header_secret);
  let secret = null;
  if (needsSecret) {
    secret = typeof body.secret === 'string' ? body.secret.trim() : '';
    // 8-512 chars, no whitespace of any kind (a newline in a header value is an
    // injection, and a pasted key with a stray space is just a mistake).
    if (!/^\S{8,512}$/.test(secret)) {
      return sendJSON(res, 400, { ok: false, error: 'that does not look like a valid key (8-512 characters, no spaces)' });
    }
  }
  if (!hasClaude()) {
    return sendJSON(res, 200, { ok: false, error: 'Claude Code not found (neither the Claude app nor the claude command)', tool: toolStatus(tool) });
  }
  // Nothing to change for a keyless connector that is already there.
  if (!needsSecret && isMcpPresent(tool, readMcpState())) {
    return sendJSON(res, 200, { ok: true, tool: toolStatus(tool), detail: 'Already connected' });
  }

  // A keyed HTTP server is asked once, with the key, before anything is
  // saved: a wrong or revoked key fails here, on the page that can explain it,
  // instead of surfacing later as a silent "needs authentication" in a session.
  // Only an explicit 401/403 blocks; a network problem does not, so an offline
  // setup can still register the server and be fixed later.
  if (needsSecret && tool.mcp.transport === 'http') {
    const verdict = await probeHttpMcp(tool.mcp.url, secret);
    if (verdict === 'rejected') {
      return sendJSON(res, 200, { ok: false, error: 'That key wasn’t accepted. Check you pasted the whole key, or ask for a new one.', tool: toolStatus(tool) });
    }
  }

  const r = await connectMcp(tool, secret);
  const out = { ok: r.ok, tool: toolStatus(tool), detail: r.detail || r.error };
  if (!r.ok) { out.error = r.error; out.detail = r.detail || ''; }
  sendJSON(res, 200, out);
}

// --- Phone (Telegram) that stays on with no Terminal open -----------------------------------------------
// The official Telegram plugin only listens while a Claude Code session started with --channels is alive.
// bridge/shufi-phone.sh keeps one such session running; on a Mac this installs it as a LaunchAgent
// (ai.shufi.phone) so it starts at login and again if it stops. Pairing the first person is a button the
// person presses on this page after checking that the code matches the one the bot sent in Telegram.
// It is never done from a chat message (the plugin refuses that on purpose).
const PHONE_LABEL = 'ai.shufi.phone';
const PHONE_DIR = path.join(os.homedir(), '.shufi', 'phone');
const PHONE_PLIST = path.join(os.homedir(), 'Library', 'LaunchAgents', PHONE_LABEL + '.plist');
const xmlEsc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function phoneLaunchState() {
  if (!IS_MAC) return { supported: false, loaded: false, running: false };
  const r = runCommand('launchctl', ['print', 'gui/' + process.getuid() + '/' + PHONE_LABEL]);
  const loaded = r.ok;
  return { supported: true, loaded, running: loaded && /state = running/.test(r.output || ''), installed: fs.existsSync(PHONE_PLIST) };
}

// The phone session runs in a terminal nobody sees. In a folder Claude Code does not trust yet it stops at
// "Trust this folder?" (and, on a first run, at the theme screen) and waits forever: no bot, no code, no error.
// So the page asks that question itself, and only the person's press on it (POST /api/phone/trust) records the
// answer, for the memory folder only.
const CLAUDE_STATE = path.join(os.homedir(), '.claude.json');
function readClaudeState() {
  let raw;
  try { raw = fs.readFileSync(CLAUDE_STATE, 'utf8'); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  return JSON.parse(raw);   // an unreadable file throws: it is never overwritten
}
function hubFolders() {
  const out = [config.hub];
  try { const real = fs.realpathSync(config.hub); if (real !== config.hub) out.push(real); } catch { /* not made yet */ }
  return out;
}
function hubTrusted() {
  try {
    const st = readClaudeState();
    return st.hasCompletedOnboarding === true && hubFolders().every((d) => ((st.projects || {})[d] || {}).hasTrustDialogAccepted === true);
  } catch { return false; }
}
function trustHub() {
  const st = readClaudeState();
  st.projects = st.projects || {};
  for (const d of hubFolders()) st.projects[d] = { ...(st.projects[d] || {}), hasTrustDialogAccepted: true };
  if (st.hasCompletedOnboarding !== true) { st.hasCompletedOnboarding = true; if (!st.theme) st.theme = 'auto'; }
  const tmp = CLAUDE_STATE + '.shufi-' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(st, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, CLAUDE_STATE);
}
// The Telegram plugin writes bot.pid when it starts listening: the one sign that the hidden session really works.
function botListening() {
  try {
    const pid = parseInt(fs.readFileSync(path.join(path.dirname(TELEGRAM_ACCESS_PATH), 'bot.pid'), 'utf8'), 10);
    if (!(pid > 1)) return false;
    process.kill(pid, 0);
    return true;
  } catch { return false; }
}

// POST /api/phone/trust {} -- the person pressed "Yes, trust my memory folder" on the page.
async function handlePhoneTrust(req, res) {
  if (!fs.existsSync(config.hub || '')) return sendJSON(res, 400, { ok: false, error: 'The memory folder is not made yet.' });
  try { trustHub(); } catch (e) { return sendJSON(res, 500, { ok: false, error: 'Could not save the answer: ' + e.message }); }
  if (telegramAuto.state === 'needs_trust') finishPhoneLink();
  sendJSON(res, 200, { ok: true, trusted: true });
}

function phoneTokenSaved() { return tokenSaved(TELEGRAM_ENV_PATH); }

function handlePhoneStatus(req, res) {
  let pending = [], allow = 0;
  try {
    const a = JSON.parse(fs.readFileSync(TELEGRAM_ACCESS_PATH, 'utf8'));
    allow = Array.isArray(a.allowFrom) ? a.allowFrom.length : 0;
    const now = Date.now();
    pending = Object.entries(a.pending || {}).filter(([, p]) => typeof p.expiresAt !== 'number' || p.expiresAt > now).map(([code, p]) => ({ code, sender_id: p.senderId }));
  } catch { /* no file yet: nobody has written to the bot */ }
  sendJSON(res, 200, { ok: true, token: phoneTokenSaved(), trusted: hubTrusted(), hub: config.hub, listening: botListening(), launch: phoneLaunchState(), paired: allow, pending, paused: fs.existsSync(path.join(config.hub || '', '.phone-off')) });
}

// POST /api/phone/start -- plugin installed, script copied to ~/.shufi/phone, LaunchAgent loaded.
// startPhoneLink() does the work and answers { ok, status, error?, steps?, launch? }; the endpoint and the
// all-in-one Telegram flow below both use it.
function startPhoneLink() {
  if (!IS_MAC) return { ok: false, status: 400, error: 'This button is for the Mac. On other computers, start a Claude Code session with --channels in a terminal.' };
  if (!phoneTokenSaved()) return { ok: false, status: 400, error: 'Save the bot token first.' };
  if (!hubTrusted()) return { ok: false, status: 409, needsTrust: true, error: 'First press "Yes, trust my memory folder".' };
  const steps = [];
  const m = runCommand(claudeBin(), ['plugin', 'marketplace', 'add', 'anthropics/claude-plugins-official']);
  const i = runCommand(claudeBin(), ['plugin', 'install', 'telegram@claude-plugins-official']);
  if (!(m.ok || looksAlreadyDone(m.output)) || !(i.ok || looksAlreadyDone(i.output))) {
    return { ok: false, status: 500, error: 'Could not add the Telegram connector: ' + String(i.output || i.error || m.output || m.error || '').slice(0, 300) };
  }
  steps.push('connector');
  try {
    fs.mkdirSync(PHONE_DIR, { recursive: true });
    const script = path.join(PHONE_DIR, 'shufi-phone.sh');
    fs.copyFileSync(path.join(PLUGIN_ROOT, 'bridge', 'shufi-phone.sh'), script);
    fs.chmodSync(script, 0o755);
    fs.mkdirSync(path.dirname(PHONE_PLIST), { recursive: true });
    fs.rmSync(path.join(config.hub || os.homedir(), '.phone-off'), { force: true });
    const plist = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n'
      + '  <key>Label</key><string>' + PHONE_LABEL + '</string>\n'
      + '  <key>ProgramArguments</key><array><string>/bin/sh</string><string>' + xmlEsc(script) + '</string></array>\n'
      + '  <key>EnvironmentVariables</key><dict><key>HOME</key><string>' + xmlEsc(os.homedir()) + '</string></dict>\n'
      + '  <key>RunAtLoad</key><true/>\n'
      + '  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>\n'
      + '  <key>ThrottleInterval</key><integer>30</integer>\n'
      + '  <key>ProcessType</key><string>Background</string>\n'
      + '  <key>StandardOutPath</key><string>' + xmlEsc(path.join(PHONE_DIR, 'launchd.log')) + '</string>\n'
      + '  <key>StandardErrorPath</key><string>' + xmlEsc(path.join(PHONE_DIR, 'launchd.log')) + '</string>\n'
      + '</dict>\n</plist>\n';
    fs.writeFileSync(PHONE_PLIST, plist);
    steps.push('files');
  } catch (e) {
    return { ok: false, status: 500, error: 'Could not write the startup file: ' + e.message };
  }
  const dom = 'gui/' + process.getuid();
  runCommand('launchctl', ['bootout', dom + '/' + PHONE_LABEL]); // fine if it was not loaded
  const b = runCommand('launchctl', ['bootstrap', dom, PHONE_PLIST]);
  if (!b.ok) {
    const l = runCommand('launchctl', ['load', '-w', PHONE_PLIST]);
    if (!l.ok) return { ok: false, status: 500, error: 'macOS would not start it: ' + String(b.output || b.error || '').slice(0, 300) };
  }
  steps.push('started');
  return { ok: true, status: 200, steps, launch: phoneLaunchState() };
}

async function handlePhoneStart(req, res) {
  // the bot runs on bun: fetch it here instead of asking the person to press a second button
  if (IS_MAC && phoneTokenSaved() && hubTrusted()) {
    const ok = await ensureBunForTelegram(); telegramAuto.phase = '';
    if (!ok) return sendJSON(res, 500, { ok: false, error: 'The small helper the bot runs on (bun) could not be downloaded. Check the internet connection and press again.' });
  }
  const r = startPhoneLink();
  if (!r.ok) return sendJSON(res, r.status, { ok: false, needsTrust: r.needsTrust, error: r.error });
  sendJSON(res, 200, { ok: true, steps: r.steps, launch: r.launch });
}

// POST /api/phone/stop -- pause or remove it for good.
async function handlePhoneStop(req, res) {
  if (!IS_MAC) return sendJSON(res, 400, { ok: false, error: 'Mac only' });
  runCommand('launchctl', ['bootout', 'gui/' + process.getuid() + '/' + PHONE_LABEL]);
  fs.rmSync(PHONE_PLIST, { force: true });
  sendJSON(res, 200, { ok: true, launch: phoneLaunchState() });
}

// POST /api/phone/approve { code } -- the same file changes /telegram:access pair <code> makes.
async function handlePhoneApprove(req, res) {
  let body;
  try { body = JSON.parse((await readBody(req)) || '{}'); } catch { return sendJSON(res, 400, { ok: false, error: 'invalid JSON' }); }
  const code = String(body.code || '').trim();
  if (!/^[A-Za-z0-9]{4,12}$/.test(code)) return sendJSON(res, 400, { ok: false, error: 'that is not a pairing code' });
  let a;
  try { a = JSON.parse(fs.readFileSync(TELEGRAM_ACCESS_PATH, 'utf8')); } catch { return sendJSON(res, 404, { ok: false, error: 'Nobody has written to the bot yet.' }); }
  const p = (a.pending || {})[code];
  if (!p || (typeof p.expiresAt === 'number' && p.expiresAt < Date.now())) return sendJSON(res, 404, { ok: false, error: 'That code is not waiting any more. Send the bot another message for a new one.' });
  a.allowFrom = Array.isArray(a.allowFrom) ? a.allowFrom : [];
  if (!a.allowFrom.includes(p.senderId)) a.allowFrom.push(p.senderId);
  delete a.pending[code];
  const dir = path.dirname(TELEGRAM_ACCESS_PATH);
  fs.writeFileSync(TELEGRAM_ACCESS_PATH, JSON.stringify(a, null, 2) + '\n', { mode: 0o600 });
  fs.mkdirSync(path.join(dir, 'approved'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'approved', String(p.senderId)), String(p.chatId == null ? p.senderId : p.chatId));
  sendJSON(res, 200, { ok: true, paired: a.allowFrom.length });
}

// POST /api/telegram-token { value } -- writes the bot token where the official
// Telegram plugin reads it.
//
// This is deliberate, and it reverses an earlier decision in this file. The
// documented path is `/telegram:configure` inside a Claude session, which is
// fine for a developer and a wall for everyone else. The token is one line in
// one file; asking someone to open a terminal to place it there is not caution,
// it is just a worse product. Pairing still belongs to `/telegram:access`, and
// this never touches access.json.
const TELEGRAM_ENV_PATH = path.join(os.homedir(), '.claude', 'channels', 'telegram', '.env');

async function handleTelegramToken(req, res) {
  let body;
  try {
    body = JSON.parse((await readBody(req)) || '{}');
  } catch {
    return sendJSON(res, 400, { ok: false, error: 'invalid JSON' });
  }
  const value = String(body.value || '').trim();
  // BotFather tokens look like 123456789:AA... -- check the shape so a
  // mistyped paste fails here rather than silently later.
  if (!/^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(value)) {
    return sendJSON(res, 400, { ok: false, error: 'that does not look like a bot token' });
  }

  try {
    saveTelegramToken(TELEGRAM_ENV_PATH, value);
  } catch (e) {
    return sendJSON(res, 500, { ok: false, error: 'could not save it: ' + e.message });
  }

  sendJSON(res, 200, { ok: true, saved: true, masked: '\u2022'.repeat(8) + value.slice(-4) });
}

// --- Shufi makes the Telegram bot itself (setup/botfather.mjs) ------------------------------------------
// POST /api/telegram/auto-create { name? } starts it (one press = the person's yes) and answers at once;
// the work takes about a minute. GET /api/telegram/auto-status says how it is going. Neither ever returns
// the token: it goes from the Chrome session straight into the Telegram plugin's .env (mode 0600).
// The only input taken from the page is a display name for the bot, cleaned to plain text; the username is
// generated here, and the prompt, the flags and the paths are fixed.
const telegramAuto = { state: 'idle', all: false, phase: '', username: '', retryAt: 0, retryAfter: 0, reason: '', waitUntil: 0, extensionUrl: EXTENSION_URL };

// "Install-all" = the whole Telegram flow behind the one yes at the start of the install (body { install_all: true }):
// bun -> make the bot -> if Telegram Web is not signed in, open it and wait for the sign-in (at most 4 tries) -> phone link on -> the
// page shows the pairing code. Each wait is bounded; nothing here ever blocks the rest of the install (the launcher
// only starts it and moves on). Timings can be shortened for tests.
// Each retry is a full `claude -p --chrome` model call, so the wait for a Telegram Web sign-in is capped at 4 calls:
// the first, then one after each pause of the back-off list (default 60, 120, 180 s: about 6.5 minutes in all).
const LOGIN_BACKOFF_MS = String(process.env.SHUFI_TG_LOGIN_BACKOFF_SECONDS || '60,120,180').split(',').map((x) => Math.max(0, Number(x) || 0) * 1000).slice(0, 3);
const TG_WEB = 'https://web.telegram.org/k/';
const noOpen = () => Boolean(process.env.SHUFI_NO_OPEN || process.env.SHUFI_TG_NO_OPEN);
let selfUrl = '';

// Open a page in the person's Chrome (the same Chrome Claude drives); silent, best effort, never in tests.
function openInChrome(url) {
  if (noOpen() || !IS_MAC) return;
  const plain = () => { try { const c = spawn('open', [url], { stdio: 'ignore', detached: true }); c.on('error', () => {}); c.unref(); } catch { /* the page says where to go */ } };
  try {
    // the profile Claude can drive, when there is more than one: a sign-in in another profile would not help
    const prof = chromeState().openProfile;
    const c = spawn('open', prof ? ['-na', 'Google Chrome', '--args', '--profile-directory=' + prof, url] : ['-a', 'Google Chrome', url], { stdio: 'ignore', detached: true });
    c.on('error', plain); c.on('exit', (code) => { if (code) plain(); }); c.unref();
  } catch { plain(); }
}

function autoView() {
  const v = { ok: true, installAll: telegramAuto.all || undefined, state: telegramAuto.state, phase: telegramAuto.phase || undefined, username: telegramAuto.username || undefined, reason: telegramAuto.reason || undefined, extensionUrl: EXTENSION_URL };
  if (telegramAuto.state === 'rate_limited') v.retryAfter = Math.max(0, Math.ceil((telegramAuto.retryAt - Date.now()) / 1000));
  if (telegramAuto.state === 'waiting_login') v.waitSeconds = Math.max(0, Math.ceil((telegramAuto.waitUntil - Date.now()) / 1000));
  if (telegramAuto.state === 'idle' && phoneTokenSaved()) v.state = 'already';
  return v;
}

function handleTelegramAutoStatus(req, res) { sendJSON(res, 200, autoView()); }

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

// Always asks the launcher (`shufi bun`): it looks where the phone LaunchAgent will look, which is not this
// process's PATH, and downloads the pinned copy only when that is empty.
async function ensureBunForTelegram() {
  if (!IS_MAC) return false;
  telegramAuto.phase = 'bun';
  const r = await runAsync('/bin/sh', [path.join(PLUGIN_ROOT, 'bin', 'shufi'), 'bun'], { timeout: 600_000 });
  return r.ok;
}

// Once the phone link is on, bring the setup page forward the first time someone writes to the bot (that is when
// the pairing code is waiting for the one press). Gives up after 20 minutes.
function watchForPairing() {
  let n = 0;
  const t = setInterval(() => {
    n += 1;
    let pending = 0;
    try { const a = JSON.parse(fs.readFileSync(TELEGRAM_ACCESS_PATH, 'utf8')); pending = Object.keys(a.pending || {}).length; } catch { /* nobody wrote yet */ }
    if (pending && selfUrl) { clearInterval(t); openInChrome(selfUrl); }
    else if (n > 400) clearInterval(t);
  }, 3000);
  t.unref();
}

async function runTelegramInstallAll(displayName) {
  const finish = (state, reason = '') => { telegramAuto.state = state; telegramAuto.reason = reason; telegramAuto.phase = ''; };
  const cs = chromeState();
  if (!(cs.chrome === 'yes' && cs.extension === 'yes')) return finish('no_chrome', cs.chrome === 'yes' ? 'extension' : 'chrome');
  if (!(await ensureBunForTelegram())) return finish('no_bun');
  let opened = false;
  for (let attempt = 0; ; attempt++) {
    telegramAuto.phase = 'bot';
    if (telegramAuto.state === 'waiting_login') telegramAuto.state = 'running';
    const r = await createBot({ displayName, envPath: TELEGRAM_ENV_PATH, fetchFn: telegramFetch, claudeBin: claudeBin(), onTick: () => { lastHeartbeat = Date.now(); } });
    if (r.status === 'not_logged_in') {
      if (!opened) { opened = true; openInChrome(TG_WEB); }
      if (attempt >= LOGIN_BACKOFF_MS.length) return finish('not_logged_in');
      telegramAuto.state = 'waiting_login'; telegramAuto.phase = 'login';
      telegramAuto.waitUntil = Date.now() + LOGIN_BACKOFF_MS.slice(attempt).reduce((a, b) => a + b, 0);
      await sleepMs(LOGIN_BACKOFF_MS[attempt]);
      continue;
    }
    if (r.status === 'ok') telegramAuto.username = r.username || '';
    if (r.status === 'rate_limited') { telegramAuto.retryAfter = r.retryAfter || 0; telegramAuto.retryAt = Date.now() + (r.retryAfter || 3600) * 1000; }
    if (r.status !== 'ok' && r.status !== 'already') return finish(r.status, r.reason || '');
    break;
  }
  finishPhoneLink();
}

// The last part of the flow; runs again from the trust button when that was the one thing missing.
function finishPhoneLink() {
  const finish = (state, reason = '') => { telegramAuto.state = state; telegramAuto.reason = reason; telegramAuto.phase = ''; };
  telegramAuto.phase = 'phone';
  const ph = startPhoneLink();
  if (ph.needsTrust) { finish('needs_trust'); if (selfUrl) openInChrome(selfUrl); return; }
  if (!ph.ok) return finish(IS_MAC ? 'phone_failed' : 'ok', IS_MAC ? ph.error : '');
  watchForPairing();
  finish('ok');
}

const telegramFetch = (u, o) => fetch(u.replace('https://api.telegram.org', process.env.SHUFI_TELEGRAM_API || 'https://api.telegram.org'), o);

async function handleTelegramAutoCreate(req, res) {
  let ask;
  try { ask = JSON.parse((await readBody(req)) || '{}'); } catch { return sendJSON(res, 400, { ok: false, error: 'invalid JSON' }); }
  if (telegramAuto.state === 'running' || telegramAuto.state === 'waiting_login') return sendJSON(res, 409, { ...autoView(), ok: false, error: 'already running' });
  const installAll = ask.install_all === true;
  telegramAuto.all = installAll;
  if (!installAll && phoneTokenSaved()) { telegramAuto.state = 'idle'; return sendJSON(res, 200, { ...autoView(), state: 'already' }); }
  if (telegramAuto.state === 'rate_limited' && telegramAuto.retryAt > Date.now()) return sendJSON(res, 429, { ...autoView(), ok: false, error: 'BotFather asked to wait' });
  telegramAuto.state = 'running'; telegramAuto.username = ''; telegramAuto.reason = ''; telegramAuto.phase = '';
  if (installAll) {
    runTelegramInstallAll(cleanDisplayName(ask.name)).catch(() => { telegramAuto.state = 'error'; telegramAuto.reason = 'crashed'; telegramAuto.phase = ''; });
    return sendJSON(res, 202, autoView());
  }
  createBot({
    displayName: cleanDisplayName(ask.name), envPath: TELEGRAM_ENV_PATH, fetchFn: telegramFetch, claudeBin: claudeBin(),
    onTick: () => { lastHeartbeat = Date.now(); },   // a minute of waiting is not an idle page
  }).then((r) => {
    telegramAuto.state = r.status; telegramAuto.reason = r.reason || '';
    if (r.status === 'ok') telegramAuto.username = r.username || '';
    if (r.status === 'rate_limited') { telegramAuto.retryAfter = r.retryAfter || 0; telegramAuto.retryAt = Date.now() + (r.retryAfter || 3600) * 1000; }
  }).catch(() => { telegramAuto.state = 'error'; telegramAuto.reason = 'crashed'; });
  sendJSON(res, 202, autoView());
}

function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  clearInterval(idleChecker);
  clearTimeout(hardCap);
  server.close();
  // Don't let lingering keep-alive sockets hold the process open.
  setTimeout(() => process.exit(code), 250).unref();
}

const idleChecker = setInterval(() => {
  // Before the first heartbeat, "idle" just means the human hasn't opened
  // the link yet -- that round trip (read the URL, switch apps, open a
  // browser) can take a first-time user a while, so it gets a long grace.
  // Once a heartbeat has landed we know a tab is open, so the shorter idle
  // timeout (tab closed) applies.
  const limit = heartbeatReceived ? HEARTBEAT_IDLE_MS : FIRST_HEARTBEAT_GRACE_MS;
  if (Date.now() - lastHeartbeat > limit) {
    const reason = heartbeatReceived
      ? `no heartbeat for ${minutes(HEARTBEAT_IDLE_MS)} minutes (tab closed)`
      : `no heartbeat within ${minutes(FIRST_HEARTBEAT_GRACE_MS)} minutes of starting (link never opened)`;
    console.log(`[shufi-setup] ${reason} -- shutting down.`);
    shutdown(0);
  }
}, HEARTBEAT_CHECK_MS);

const hardCap = setTimeout(() => {
  console.log(`[shufi-setup] ${minutes(HARD_CAP_MS)} minute hard cap reached -- shutting down.`);
  shutdown(0);
}, HARD_CAP_MS);

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

server.listen(0, '127.0.0.1', () => {
  port = server.address().port;
  lastHeartbeat = Date.now();
  // The token stays first so every reader of this line (agent.mjs, bin/shufi) still matches
  // `?t=<token>`; the language rides after it.
  const OPEN_STEP = /^[a-z]{3,12}$/.test(process.env.SHUFI_OPEN_STEP || '') ? process.env.SHUFI_OPEN_STEP : '';
  const url = `http://127.0.0.1:${port}/?t=${TOKEN}${PAGE_LANG ? '&lang=' + PAGE_LANG : ''}${OPEN_STEP ? '&step=' + OPEN_STEP : ''}`;
  selfUrl = url;
  console.log(say('Shufi setup is running:', 'ההתקנה של Shufi רצה:'));
  console.log('');
  console.log(`  ${url}`);
  console.log('');
  console.log(say(
    `Open that in a browser. This waits up to ${minutes(FIRST_HEARTBEAT_GRACE_MS)} minutes for that first open, then\n`
    + `waits ${minutes(HEARTBEAT_IDLE_MS)} minutes after the tab closes, and shuts down after ${minutes(HARD_CAP_MS)} minutes\n`
    + 'no matter what. Closing this terminal also stops it. To come back, run\n'
    + '`shufi start` again.',
    `פתחו את הקישור בדפדפן. ההתקנה מחכה עד ${minutes(FIRST_HEARTBEAT_GRACE_MS)} דקות לפתיחה הראשונה,\n`
    + `ואחרי סגירת הלשונית עוד ${minutes(HEARTBEAT_IDLE_MS)} דקות, ונסגרת לגמרי אחרי ${minutes(HARD_CAP_MS)} דקות.\n`
    + 'כדי לחזור, פתחו שוב את ההתקנה (shufi start).',
  ));

  // commands/shufi-setup.md tells the AGENT not to open this link itself
  // (it's a page the human interacts with, not something to fetch) -- this
  // is different: the SERVER opening the human's actual browser for them,
  // same as `npm create vite` or similar CLIs do. Best-effort and silent;
  // the URL above is printed either way so there's always a fallback.
  // Agent-driven runs (setup/agent.mjs) and tests set JARVIS_NO_OPEN=1: an
  // agent talks to the API directly, so a browser tab per run is just noise.
  if (!process.env.JARVIS_NO_OPEN) try {
    const opener = IS_MAC
      ? ['open', [url]]
      : IS_WIN
        // not `cmd /c start`: cmd would cut the URL at its "&" (the page may add &lang=he)
        ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
        : ['xdg-open', [url]];
    const child = spawn(opener[0], opener[1], { stdio: 'ignore', detached: true });
    // A machine with no `open` / `xdg-open` (a headless Linux box) reports ENOENT as an async 'error'
    // event, which the try/catch cannot see and which would kill the server. The printed URL is the fallback.
    child.on('error', () => {});
    child.unref();
  } catch {
    // ignore -- the printed URL is the fallback
  }

  const failing = PREFLIGHT.filter((c) => c.required && !c.ok);
  const optionalMissing = PREFLIGHT.filter((c) => !c.required && !c.ok);
  console.log('');
  if (failing.length) {
    console.log('Preflight found issues (fix commands also shown on the page):');
    for (const c of failing) console.log(`  - ${c.label}: ${c.detail}`);
  } else {
    console.log('Preflight: all required tools look good.');
  }
  if (optionalMissing.length) {
    console.log('Optional, not required: ' + optionalMissing.map((c) => c.label).join(', ') + ' not found.');
  }
});
