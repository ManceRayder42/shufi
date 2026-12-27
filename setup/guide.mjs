#!/usr/bin/env node
// shufi: START-HERE.md. One page at the top of the memory folder that says where to work and when to
// use each folder, skill and tool Shufi brought in. Built from the two setup catalogs plus what is
// really on this computer, so it never lists something that is not there.
//
//   node setup/guide.mjs [--hub <dir>] [--lang en|he]
//
// Only the marked block is rewritten; anything the person adds around it stays. Node stdlib only.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { workspaceOf } from '../skills/start-here/scripts/projects.mjs';

export const GUIDE_FILE = 'START-HERE.md';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BEGIN = /<!-- shufi-guide:begin(?: lang=(en|he))? -->/;
const END = '<!-- shufi-guide:end -->';

const S = {
  en: {
    title: 'Start here', intro: 'Where to work, and what to use when. Shufi rewrites this block when you add or remove tools.',
    where: 'Where to work', folder: 'Folder or file', when: 'Use it when',
    hub: 'This folder. Open it for anything that is not a specific project: questions, research, planning.',
    work: 'Your work folder. Keep working here as always; Shufi only added its memory inside.',
    inside: 'Shufi\'s memory. You never need to open it.',
    project: 'Work on this project. Open this folder first.',
    newProject: 'No project folders yet. Say "new project <name>" and one is made under `projects/`.',
    newProjectWork: 'Say "new project <name>" and a folder for it is made in your work folder.',
    index: 'The list of your projects, including folders elsewhere on this computer.',
    raw: 'Inbox. Drop anything unsorted here.', wiki: 'Short finished articles. Look here before searching the web.',
    knowledge: 'Reference packs on one subject. Claude reads them before a task on that subject.',
    memory: 'What Shufi remembers. Loaded into every chat.',
    skills: 'What to say', say: 'Say this', gets: 'You get',
    tools: 'Connected tools', tool: 'Tool', use: 'Used for', noTools: 'No extra tools connected yet. Say "set me up" to add some.',
    auto: 'Happens by itself', autoRows: ['Memory loads when a chat starts.', 'When you correct Claude, the correction is saved as a rule. Say "undo" to remove it.', 'Old or broken notes are checked once a day.'],
    terminal: 'In a terminal', termRows: [['shufi start', 'open the setup page'], ['shufi doctor', 'check that everything works'], ['shufi update', 'get the newest version']],
  },
  he: {
    title: 'מתחילים כאן', intro: 'איפה עובדים, ובמה משתמשים מתי. Shufi מעדכן את החלק הזה כשמוסיפים או מסירים כלים.',
    where: 'איפה עובדים', folder: 'תיקייה או קובץ', when: 'מתי',
    hub: 'התיקייה הזו. פותחים אותה לכל מה שאינו פרויקט מסוים: שאלות, מחקר, תכנון.',
    work: 'תיקיית העבודה שלכם. ממשיכים לעבוד כאן כרגיל; Shufi רק הוסיף את הזיכרון בפנים.',
    inside: 'הזיכרון של Shufi. אין צורך לפתוח אותו.',
    project: 'עבודה על הפרויקט הזה. פותחים קודם את התיקייה הזו.',
    newProject: 'אין עדיין תיקיות פרויקט. כתבו "פרויקט חדש <שם>" ותיווצר תיקייה תחת `projects/`.',
    newProjectWork: 'כתבו "פרויקט חדש <שם>" ותיווצר לו תיקייה בתוך תיקיית העבודה שלכם.',
    index: 'רשימת הפרויקטים, כולל תיקיות במקומות אחרים במחשב.',
    raw: 'תיבת קלט. זורקים לכאן כל דבר לא ממוין.', wiki: 'מאמרים קצרים וגמורים. מסתכלים כאן לפני חיפוש ברשת.',
    knowledge: 'חבילות ידע על נושא אחד. Claude קורא אותן לפני משימה בנושא.',
    memory: 'מה ש-Shufi זוכר. נטען לכל שיחה.',
    skills: 'מה לכתוב', say: 'כותבים', gets: 'מקבלים',
    tools: 'כלים מחוברים', tool: 'כלי', use: 'בשביל מה', noTools: 'אין עדיין כלים נוספים. כתבו "תגדיר אותי" כדי להוסיף.',
    auto: 'קורה לבד', autoRows: ['הזיכרון נטען בתחילת כל שיחה.', 'כשמתקנים את Claude, התיקון נשמר ככלל. כתבו "undo" כדי להסיר.', 'פתקים ישנים או שבורים נבדקים פעם ביום.'],
    terminal: 'בטרמינל', termRows: [['shufi start', 'פתיחת דף ההגדרה'], ['shufi doctor', 'בדיקה שהכול עובד'], ['shufi update', 'קבלת הגרסה החדשה']],
  },
};

const exists = (p) => { try { fs.statSync(p); return true; } catch { return false; } };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const cell = (s) => String(s ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|');
const table = (head, rows) => [`| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)].join('\n');

// What is on this computer. One detector for the CLI and the setup server, so both write the same page.
function detectTool(tool, home, env) {
  const d = tool.detect || {};
  if (d.command) {
    const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
    if ((env.PATH || '').split(path.delimiter).filter(Boolean).some((dir) => exts.some((x) => exists(path.join(dir, d.command + x))))) return true;
  }
  if (d.app && ['/Applications', path.join(home, 'Applications')].some((a) => exists(path.join(a, d.app + '.app')))) return true;
  if (d.dir && exists(d.dir.replace(/^~(?=\/|$)/, home))) return true;
  if (d.mcp) {
    const j = readJson(path.join(env.CLAUDE_CONFIG_DIR || home, '.claude.json'));
    if (j && j.mcpServers && Object.hasOwn(j.mcpServers, d.mcp)) return true;
  }
  if (d.plugin) {
    const j = readJson(path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'settings.json'));
    if (j?.enabledPlugins && Object.entries(j.enabledPlugins).some(([k, on]) => on && k.toLowerCase() === d.plugin.toLowerCase())) return true;
  }
  return false;
}

// Projects that live elsewhere on this computer: the list start-here keeps in projects/index.md.
function outsideRows(hub, t) {
  let s = '';
  try { s = fs.readFileSync(path.join(hub, 'projects', 'index.md'), 'utf8'); } catch { return []; }
  const block = /<!-- shufi-projects:begin -->([\s\S]*?)<!-- shufi-projects:end -->/.exec(s)?.[1] || '';
  return [...block.matchAll(/^- \*\*.+?\*\*: (.+?) \(last used/gm)].slice(0, 8).map((m) => [`\`${m[1]}\``, t.project]);
}

function projectRows(hub, t) {
  let names = [];
  try { names = fs.readdirSync(path.join(hub, 'projects'), { withFileTypes: true }).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name).sort(); } catch { /* none yet */ }
  return names.map((n) => [`\`projects/${n}/\``, t.project]);
}

export function buildGuide(hub, { lang = 'en', root = ROOT, home = os.homedir(), env = process.env, isInstalled } = {}) {
  const t = S[lang] || S.en;
  const skills = (readJson(path.join(root, 'setup', 'skills-catalog.json'))?.skills || [])
    .filter((s) => !s.install && s.say && exists(path.join(root, 'skills', s.id, 'SKILL.md')));
  const has = isInstalled || ((tool) => detectTool(tool, home, env));
  const tools = (readJson(path.join(root, 'setup', 'tools-catalog.json'))?.tools || []).filter((tool) => { try { return has(tool); } catch { return false; } });
  const projects = [...projectRows(hub, t), ...outsideRows(hub, t)];

  const work = workspaceOf(hub);
  const folders = [...(work ? [['`../`', t.work], ['`./`', t.inside]] : [['`./`', t.hub]]), ...projects];
  if (exists(path.join(hub, 'projects', 'index.md'))) folders.push(['`projects/index.md`', t.index]);
  folders.push(['`raw/`', t.raw], ['`wiki/`', t.wiki], ['`knowledge/`', t.knowledge], ['`MEMORY.md`', t.memory]);

  return [
    `<!-- shufi-guide:begin lang=${S[lang] ? lang : 'en'} -->`,
    `# ${t.title}`, '', t.intro, '',
    `## ${t.where}`, '', table([t.folder, t.when], folders), ...(projects.length ? [] : ['', work ? t.newProjectWork : t.newProject]), '',
    `## ${t.skills}`, '', table([t.say, t.gets], skills.map((s) => { const [say, gets] = s.say[lang] || s.say.en; return [`\`${say}\``, gets]; })), '',
    `## ${t.tools}`, '', tools.length ? table([t.tool, t.use], tools.map((x) => [x.name, x.why])) : t.noTools, '',
    `## ${t.auto}`, '', ...t.autoRows.map((r) => `- ${r}`), '',
    `## ${t.terminal}`, '', ...t.termRows.map(([c, d]) => `- \`${c}\`: ${d}`),
    END,
  ].join('\n');
}

export function writeGuide(hub, opts = {}) {
  const file = path.join(hub, GUIDE_FILE);
  let cur = null;
  try { cur = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const old = cur === null ? null : BEGIN.exec(cur);
  // A file of that name without our marker is the person's own: leave it alone.
  if (cur !== null && !old) return { file, status: 'skipped' };
  const block = buildGuide(hub, { ...opts, lang: opts.lang || old?.[1] || 'en' });
  let next = block + '\n';
  if (old) {
    const end = cur.indexOf(END, old.index);
    if (end < 0) return { file, status: 'skipped' };
    next = cur.slice(0, old.index) + block + cur.slice(end + END.length);
  }
  if (next === cur) return { file, status: 'unchanged' };
  fs.mkdirSync(hub, { recursive: true });
  fs.writeFileSync(file, next);
  return { file, status: cur === null ? 'created' : 'updated' };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const get = (k) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : undefined; };
  let hub = get('--hub') || process.env.JARVIS_HUB;
  if (!hub) { try { hub = fs.readFileSync(path.join(os.homedir(), '.jarvis-hub-path'), 'utf8').trim(); } catch { /* not set up */ } }
  if (!hub || !exists(hub)) console.log('Memory folder not found. Run the setup first: say "set up memory".');
  else { const r = writeGuide(path.resolve(hub.replace(/^~(?=\/|$)/, os.homedir())), { lang: get('--lang') }); console.log(`${r.status}: ${r.file}`); }
}
