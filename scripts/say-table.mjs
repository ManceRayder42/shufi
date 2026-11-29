#!/usr/bin/env node
// scripts/say-table.mjs -- writes the "Say -> what happens" table in README.md
// from setup/skills-catalog.json (each skill's `say` field), between the
// <!-- say-table:start --> and <!-- say-table:end --> markers. One source: the
// setup page reads the same fields. test/say-table.test.mjs fails when the
// README is out of date; fix it with `node scripts/say-table.mjs`.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const START = '<!-- say-table:start -->', END = '<!-- say-table:end -->';

export function sayTable(root = ROOT) {
  const { skills } = JSON.parse(fs.readFileSync(path.join(root, 'setup', 'skills-catalog.json'), 'utf8'));
  // what ships with Shufi: on from the start first, then the optional ones; external installs are left out
  const own = skills.filter((s) => s.say && !s.install);
  const rows = [...own.filter((s) => s.default), ...own.filter((s) => !s.default)];
  const cell = (t) => String(t).replace(/\|/g, '\\|').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const out = [START,
    '| Say | What happens | Skill |', '|---|---|---|',
    ...rows.map((s) => `| "${cell(s.say.en[0])}" | ${cell(s.say.en[1])} | \`${s.id}\`${s.default ? '' : ' (optional)'} |`),
    '',
    '<details><summary>בעברית: תגיד ← מה קורה</summary>',
    '',
    '| תגיד | מה קורה | מיומנות |', '|---|---|---|',
    ...rows.map((s) => `| "${cell(s.say.he[0])}" | ${cell(s.say.he[1])} | \`${s.id}\`${s.default ? '' : ' (לא חובה)'} |`),
    '',
    '</details>',
    END];
  return out.join('\n');
}

export function withTable(readme, table) {
  const a = readme.indexOf(START), b = readme.indexOf(END);
  if (a < 0 || b < 0) throw new Error('README.md has no say-table markers');
  return readme.slice(0, a) + table + readme.slice(b + END.length);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const p = path.join(ROOT, 'README.md');
  fs.writeFileSync(p, withTable(fs.readFileSync(p, 'utf8'), sayTable()));
  console.log('README.md: say table written');
}
