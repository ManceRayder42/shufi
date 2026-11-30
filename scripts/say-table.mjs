#!/usr/bin/env node
// scripts/say-table.mjs -- writes the "Say -> what happens" table in README.md
// from setup/skills-catalog.json (each skill's `say` field), between the
// <!-- say-table:start --> and <!-- say-table:end --> markers (English), and the
// Hebrew one between <!-- say-table-he:start --> / <!-- say-table-he:end --> in the
// README's lower "עברית" section. One source: the setup page reads the same fields.
// test/setup-phase2.test.mjs fails when the README is out of date; fix it with
// `node scripts/say-table.mjs`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const START = '<!-- say-table:start -->', END = '<!-- say-table:end -->';
const START_HE = '<!-- say-table-he:start -->', END_HE = '<!-- say-table-he:end -->';

function rowsOf(root) {
  const { skills } = JSON.parse(fs.readFileSync(path.join(root, 'setup', 'skills-catalog.json'), 'utf8'));
  // what ships with Shufi: on from the start first, then the optional ones; external installs are left out
  const own = skills.filter((s) => s.say && !s.install);
  return [...own.filter((s) => s.default), ...own.filter((s) => !s.default)];
}
const cell = (t) => String(t).replace(/\|/g, '\\|').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function sayTable(root = ROOT) {
  const rows = rowsOf(root);
  return [START,
    '| Say | What happens | Skill |', '|---|---|---|',
    ...rows.map((s) => `| "${cell(s.say.en[0])}" | ${cell(s.say.en[1])} | \`${s.id}\`${s.default ? '' : ' (optional)'} |`),
    END].join('\n');
}

// The same table in Hebrew, for the README's "עברית" section lower down.
export function sayTableHe(root = ROOT) {
  const rows = rowsOf(root);
  return [START_HE,
    '| תגיד | מה קורה | מיומנות |', '|---|---|---|',
    ...rows.map((s) => `| "${cell(s.say.he[0])}" | ${cell(s.say.he[1])} | \`${s.id}\`${s.default ? '' : ' (לא חובה)'} |`),
    END_HE].join('\n');
}

// Replaces the region between the table's own first and last lines (its markers).
export function withTable(readme, table) {
  const lines = table.split('\n'), start = lines[0], end = lines[lines.length - 1];
  const a = readme.indexOf(start), b = readme.indexOf(end);
  if (a < 0 || b < 0) throw new Error('README.md has no ' + start + ' / ' + end + ' markers');
  return readme.slice(0, a) + table + readme.slice(b + end.length);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const p = path.join(ROOT, 'README.md');
  fs.writeFileSync(p, withTable(withTable(fs.readFileSync(p, 'utf8'), sayTable()), sayTableHe()));
  console.log('README.md: say tables written (English, Hebrew)');
}
