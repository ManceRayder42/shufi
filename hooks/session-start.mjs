#!/usr/bin/env node
// shufi — SessionStart hook
//
// Loads <hub>/MEMORY.md into every session's context, from any working
// directory. This exists because Claude Code's own auto-memory is keyed to
// git root and silently does not load outside it — the hub is a deliberate
// workaround, not a duplicate of that feature.
//
// Contract (verified against two real, working plugins before writing this):
//   - SessionStart hooks emit context by writing plain text to stdout. No
//     JSON envelope needed (confirmed in caveman's caveman-activate.js and
//     the official plugin-dev skill's load-context.sh example).
//   - stdin is NOT required. nano-banana's SessionStart hook (check_env.py)
//     never reads stdin at all and works in production. This hook has no
//     mid-session state to preserve (unlike caveman's mode flag), so it
//     re-reads the hub fresh every time and skips stdin entirely — simpler
//     and one less thing that can hang or throw.
//   - Hooks must be fast and must NEVER throw. A memory hook that breaks
//     session start is worse than no memory, so every failure path below
//     degrades to a silent `exit 0`.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { budgetFrom, folderTerms, renderOverBudget } from './lib/memory-budget.mjs';
import { sanitizeMemory } from './lib/sanitize.mjs';

// Host adapters (setup/hosts.mjs) register this same script for other agents:
//   node session-start.mjs --host codex    plain text on stdout (Codex adds it as developer context)
//   node session-start.mjs --host cursor   JSON {"additional_context": "..."} (Cursor's sessionStart output)
// No flag = Claude Code, byte-for-byte what it has always printed.
const hostArg = process.argv.indexOf('--host');
const HOST = hostArg >= 0 ? String(process.argv[hostArg + 1] || '') : 'claude';
const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = [];
function emit(text) { OUT.push(text); }
function flush() {
  let text = OUT.join('');
  if (!text) return;
  if (HOST !== 'claude') {
    // ${CLAUDE_PLUGIN_ROOT} is only set inside Claude Code. The skills mention it, so say what it means here.
    text += '\n\n[shufi] Plugin root on this host: ' + PLUGIN_ROOT + '. Where a skill says ${CLAUDE_PLUGIN_ROOT}, use this path.\n';
  }
  process.stdout.write(HOST === 'cursor' ? JSON.stringify({ additional_context: text }) : text);
}

// Everything this hook prints stays under this many characters (default 9,500; JARVIS_MEMORY_BUDGET
// may lower it). Claude Code replaces hook output over 10,000 characters with a file path and a
// 2,000-character preview, so an over-size memory used to reach Claude as its first few lines only.
const BUDGET = budgetFrom();

function expandHome(p) {
  if (!p) return p;
  if (p === '~') return os.homedir();
  if (p.startsWith('~/') || p.startsWith('~\\')) return path.join(os.homedir(), p.slice(2));
  return p;
}

function resolveHub() {
  // 1. Explicit override.
  const fromEnv = process.env.JARVIS_HUB;
  if (fromEnv && fromEnv.trim()) return expandHome(fromEnv.trim());

  // 2. Pointer file written by the setup server.
  const pointerPath = path.join(os.homedir(), '.jarvis-hub-path');
  try {
    if (fs.lstatSync(pointerPath).isFile()) {
      const raw = fs.readFileSync(pointerPath, 'utf8').trim();
      if (raw) return expandHome(raw);
    }
  } catch (e) {
    // Absent or unreadable — not configured.
  }
  return null;
}

function nudge() {
  if (HOST !== 'claude') {
    emit('[shufi] Not set up yet. Offer to do it for the user: sh "' + path.join(PLUGIN_ROOT, 'bin', 'shufi-node') + '" "' + path.join(PLUGIN_ROOT, 'setup', 'agent.mjs') + '" plan\n');
    return;
  }
  emit('[shufi] Not set up yet. Offer to do it for the user (setup-for-me skill: sh "$CLAUDE_PLUGIN_ROOT/bin/shufi-node" "$CLAUDE_PLUGIN_ROOT/setup/agent.mjs" plan), or they can run /shufi-setup for the page.\n');
}

// Working rules live next to MEMORY.md. Optional: absent or unreadable means
// nothing is added. Their size is weighed against the budget in emitMemory.
function readWorkingRules(hub) {
  try {
    // Hidden characters and fake harness tags are removed from memory text; everything else is verbatim.
    const rules = sanitizeMemory(fs.readFileSync(path.join(hub, 'working-rules.md'), 'utf8'));
    return '\n\n# Working rules (' + hub + '/working-rules.md)\n\n' + rules;
  } catch (e) {
    return '';
  }
}

function emitMemory(hub) {
  const memoryPath = path.join(hub, 'MEMORY.md');
  let content;
  try {
    content = sanitizeMemory(fs.readFileSync(memoryPath, 'utf8'));
  } catch (e) {
    // Hub is configured but MEMORY.md isn't there yet (e.g. setup was
    // interrupted, or the hub was pointed somewhere without a seeded index).
    // Same one-line nudge as "unconfigured" — no separate nagging state.
    nudge();
    return;
  }

  // 1. Everything fits: the whole index and the working rules, as always.
  const full = '# Shufi memory (' + hub + '/MEMORY.md)\n\n' + content;
  const rules = readWorkingRules(hub);
  if (full.length + rules.length <= BUDGET) {
    emit(full + rules);
    return;
  }
  // 2. The rules alone take more than half the budget and the index fits: the index, and where the rules are.
  // (Rules up to half the budget are always loaded whole, in step 1 or in step 3.)
  const pointer = rules ? '\n\n# Working rules: read ' + hub + '/working-rules.md before acting (too long to load here).' : '';
  if (rules.length > BUDGET * 0.5 && full.length + pointer.length <= BUDGET) {
    emit(full + pointer);
    return;
  }
  // 3. Too big: index lines only, the ones most likely to matter in this folder first, whole lines,
  // under the budget, and a closing line that says how many were left out (lib/memory-budget.mjs).
  emit(renderOverBudget({ hub, content, rulesBlock: rules, budget: BUDGET, terms: folderTerms(process.cwd(), os.homedir(), hub) }));
}

// The first chat in the memory folder itself (the Jarvis folder the installer opens) runs the start-here
// skill: it finds the person's projects and reports what is connected. One line, only in that folder, only
// until the skill has written its marker file. A CLAUDE.md line asks for the same; a hook line is followed.
function firstRunNudge(hub) {
  try {
    const here = fs.realpathSync(process.cwd());
    const home = fs.realpathSync(hub);
    // A memory inside a work folder (setup/workspace.mjs): the first chat is in that folder, not in the memory.
    const work = fs.existsSync(path.join(hub, '.shufi-workspace')) ? path.dirname(home) : null;
    if (here !== home && !(work && (here === work || here.startsWith(work + path.sep)))) return;
    if (fs.existsSync(path.join(hub, '.start-here-done'))) return;
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    if (!fs.existsSync(path.join(root, 'skills', 'start-here', 'SKILL.md'))) return;
    emit('[shufi] First chat ' + (work ? 'since Shufi was added to this work folder' : 'in the memory folder') + '. Before you answer anything, even a greeting, run the start-here skill (Skill tool, name shufi:start-here). Then tell the user what it found in a few short lines, in their language, and then answer them.');
  } catch (e) { /* never break a session start */ }
}

try {
  const hub = resolveHub();
  if (!hub) {
    nudge();
  } else {
    emitMemory(hub);
    firstRunNudge(hub);
  }
} catch (e) {
  // Never let a memory hook break session start.
}

try { flush(); } catch (e) { /* same rule */ }
process.exit(0);
