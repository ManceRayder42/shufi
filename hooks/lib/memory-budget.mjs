// shufi: what the SessionStart hook injects when the memory index does not fit.
//
// Claude Code caps a hook's stdout at 10,000 characters. Above that it saves the text to a file and
// shows Claude only a path and the first 2,000 characters, so an over-size memory silently shrinks to
// its first few lines. This module keeps the injected text under a character budget instead:
//   - whole index lines only, never a cut line;
//   - ranked by section (User and Feedback first, then Project, then Reference) and by whether the
//     line names the folder the session was started in (Hebrew-aware: "בפרדס" matches "פרדס");
//   - printed back in the file's own order, under their own headings;
//   - always ending with how many lines were left out and where the full index is.
// Ideas only from claude-mem (Apache-2.0): fit by measuring rather than counting, index first with
// details on demand. No code from it. See docs/memory-budget.md.
// Pure functions, no I/O: the hook passes text in and prints what comes back. Never throws on odd input.

import path from 'node:path';
import { NIQQUD, HE_TOKEN, matchesWithPrefix } from './hebrew.mjs';

export const HOOK_CAP = 10000;        // Claude Code's documented cap on hook output, in characters
export const DEFAULT_BUDGET = 9500;   // room below the cap for the host note Codex and Cursor get (~200 characters)
const MIN_BUDGET = 2000;

// JARVIS_MEMORY_BUDGET (characters) may lower the budget; it never goes past the cap.
export function budgetFrom(env = process.env) {
  const n = parseInt(String(env.JARVIS_MEMORY_BUDGET || ''), 10);
  if (!Number.isFinite(n) || n <= 0) return DEFAULT_BUDGET;
  return Math.max(MIN_BUDGET, Math.min(n, HOOK_CAP - 500));
}

const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
const heNorm = (w) => w.replace(/[ךםןףץ]/g, (c) => FINALS[c]);

// Words in folder names that say nothing about a project.
const STOP = new Set(['users', 'user', 'home', 'desktop', 'documents', 'downloads', 'projects', 'project', 'repos', 'repo',
  'src', 'code', 'dev', 'work', 'git', 'tmp', 'temp', 'private', 'var', 'folders', 'volumes', 'library', 'main', 'master',
  'app', 'apps', 'the', 'and', 'new', 'old', 'test', 'tests', 'files', 'onedrive', 'icloud', 'drive', 'mobile',
  'פרויקט', 'פרויקטים', 'תיקייה', 'תיקיה', 'מסמכים', 'עבודה', 'חדש', 'ישן', 'שלי', 'הורדות', 'שולחן']);

// The words that name the session's folder: its last two path parts below home, split on - _ . and spaces.
// Nothing when the session starts in home, in the filesystem root, or inside the memory hub itself.
export function folderTerms(cwd, home, hub) {
  try {
    if (!cwd) return [];
    const abs = path.resolve(cwd);
    if (hub) {
      const rel = path.relative(path.resolve(hub), abs);
      if (!rel.startsWith('..') && !path.isAbsolute(rel)) return [];
    }
    let parts = abs.split(/[\\/]+/).filter(Boolean);
    if (home) {
      const h = path.resolve(home).split(/[\\/]+/).filter(Boolean);
      if (h.length && h.every((x, i) => parts[i] === x)) parts = parts.slice(h.length);
    }
    const terms = new Set();
    for (const part of parts.slice(-2)) {
      for (const w of part.replace(NIQQUD, '').split(/[\s\-_.,()[\]{}]+|(?<=[a-z])(?=[A-Z])/)) {
        if (/[א-ת]/.test(w)) { for (const m of w.matchAll(HE_TOKEN)) if (m[0].length >= 3 && !STOP.has(m[0])) terms.add(heNorm(m[0])); continue; }
        const lw = w.toLowerCase();
        if (lw.length >= 3 && !/^\d+$/.test(lw) && !STOP.has(lw)) terms.add(lw);
      }
    }
    return [...terms];
  } catch (e) { return []; }
}

// Does this line name any of the folder words? Latin: whole words, any case. Hebrew: whole words,
// final letters folded, 1-3 prefix letters allowed.
export function mentions(line, terms) {
  if (!terms.length) return false;
  const latin = terms.filter((t) => !/[א-ת]/.test(t));
  const heb = terms.filter((t) => /[א-ת]/.test(t));
  if (latin.length) {
    const words = new Set(line.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
    if (latin.some((t) => words.has(t))) return true;
  }
  if (heb.length) {
    for (const m of line.replace(NIQQUD, '').matchAll(HE_TOKEN)) {
      const tok = heNorm(m[0]);
      if (heb.some((t) => matchesWithPrefix(tok, t))) return true;
    }
  }
  return false;
}

// Section weight from its heading, English or Hebrew. Unknown sections sit with Project.
function sectionWeight(heading) {
  const h = heading.toLowerCase();
  if (/feedback|rules?\b|preferences?|משוב|כללים|העדפות|תיקונים/.test(h)) return 3;
  if (/\buser\b|about me|^#+\s*me\b|משתמש|עליי|עלי\b|מי אני/.test(h)) return 3;
  if (/reference|links?\b|sources?|קישורים|מקורות|הפניות/.test(h)) return 1;
  return 2;
}

const isItem = (l) => /^\s*[-*]\s/.test(l);
const isHeading = (l) => /^\s*#/.test(l);

// Pick index lines to fit `room` characters. Returns { text, shown, total, matched }.
export function fitIndex(content, room, terms = []) {
  const lines = String(content || '').split('\n');
  let section = { line: null, weight: 2, idx: -1 };
  const items = [];
  const headings = [];
  lines.forEach((l, idx) => {
    if (isHeading(l)) {
      const level = (/^\s*(#+)/.exec(l) || ['', '#'])[1].length;
      headings.push({ idx, line: l, level });
      if (level >= 2) section = { line: l, weight: sectionWeight(l), idx };
      return;
    }
    if (isItem(l)) items.push({ idx, line: l, section: section.idx, match: mentions(l, terms), weight: section.weight });
  });
  const byWeight = (a, b) => (b.weight - a.weight) || (a.idx - b.idx);
  const title = headings.find((h) => h.level === 1);
  let used = title ? title.line.length + 1 : 0;
  const chosen = new Set();
  const openSections = new Set();
  const take = (it, limit) => {
    if (chosen.has(it.idx)) return;
    const head = it.section >= 0 && !openSections.has(it.section) ? lines[it.section].length + 2 : 0;
    const cost = it.line.length + 1 + head;
    if (used + cost > limit) return;   // a shorter line further down may still fit
    used += cost;
    chosen.add(it.idx);
    if (it.section >= 0) openSections.add(it.section);
  };
  // Lines about this folder go first, but take at most a third of the room, so a word that is
  // everywhere in the memory cannot push out the User and Feedback lines.
  const matchLimit = used + Math.floor(Math.max(0, room - used) / 3);
  items.filter((i) => i.match).sort(byWeight).forEach((it) => take(it, matchLimit));
  [...items].sort(byWeight).forEach((it) => take(it, room));
  const out = [];
  if (title) out.push(title.line);
  lines.forEach((l, idx) => {
    if (openSections.has(idx)) { if (out.length) out.push(''); out.push(l); }
    else if (chosen.has(idx)) out.push(l);
  });
  return { text: out.join('\n'), shown: chosen.size, total: items.length, matched: items.filter((i) => i.match && chosen.has(i.idx)).length };
}

// The whole over-budget block: header, chosen lines, working rules (or a pointer to them), footer.
export function renderOverBudget({ hub, content, rulesBlock, budget, terms }) {
  const memPath = hub + '/MEMORY.md';
  const header = '# Shufi memory index (' + memPath + ': ' + content.length + ' characters, over the '
    + budget + '-character session-start budget; index-first, the lines most likely to matter here)\n\n';
  // Working rules go in whole when they take at most half the budget; otherwise one pointer line.
  const rules = rulesBlock && rulesBlock.length <= budget * 0.5
    ? rulesBlock
    : (rulesBlock ? '\n\n# Working rules: read ' + hub + '/working-rules.md before acting (' + rulesBlock.length + ' characters, too long to load here).' : '');
  const footerFor = (shown, total, matched) => '\n\n[shufi] Showing ' + shown + ' of ' + total + ' memory lines'
    + (matched ? ' (' + matched + ' about this folder first)' : '') + '. '
    + (total > shown ? (total - shown) + ' more in ' + memPath + ': search it (grep) when the task touches something not listed. ' : '')
    + 'Each line links a file: read it only when the task needs that detail.\n';
  const reserve = footerFor(99999, 199999, 99999).length;   // the longest footer: every clause, wide numbers
  const room = Math.max(0, budget - header.length - rules.length - reserve);
  const fit = fitIndex(content, room, terms);
  return header + fit.text + rules + footerFor(fit.shown, fit.total, fit.matched);
}
