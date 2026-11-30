// A large, mixed Hebrew/English memory hub for the session-start budget tests and the speed test.
// Deterministic: the same files every run. About 320 index lines, ~38,000 characters in MEMORY.md,
// plus the template's working-rules.md. The project "orchard" (Hebrew: "פרדס") is the folder the
// tests start Claude in; a few lines about it sit deep in the Project section and in Hebrew.
import fs from 'node:fs';
import path from 'node:path';

const EN = ['budget', 'invoice', 'landing page', 'newsletter', 'podcast', 'pricing', 'deploy', 'backup', 'calendar', 'mentor call'];
const HE = ['תקציב', 'חשבונית', 'דף נחיתה', 'ניוזלטר', 'פודקאסט', 'תמחור', 'העלאה לאוויר', 'גיבוי', 'יומן', 'שיחת חונכות'];

export function bigHubMemory() {
  const L = ['# Memory Index', '', '_Routing index. One line per memory._', ''];
  L.push('## User');
  for (let i = 0; i < 12; i++) L.push(`- [User fact ${i}](user-${i}.md) — ${i % 2 ? 'מעדיף תשובות קצרות בעברית, נושא ' + HE[i % 10] : 'prefers short answers about ' + EN[i % 10]}`);
  L.push('', '## Feedback');
  for (let i = 0; i < 50; i++) L.push(`- [Rule ${i}](feedback-${i}.md) — ${i % 3 ? 'תמיד לבדוק את ה' + HE[i % 10] + ' לפני שמסיימים, ולא להמציא מספרים' : 'always double-check the ' + EN[i % 10] + ' before saying done'}`);
  L.push('', '## Project');
  for (let i = 0; i < 170; i++) {
    let line = `- [Project note ${i}](project-${i}.md) — ${i % 2 ? 'פרויקט ' + HE[i % 10] + ': מה הוחלט, מי אחראי ומה הצעד הבא' : 'project ' + EN[i % 10] + ': what was decided, who owns it and the next step'}`;
    if (i === 120) line = '- [Orchard launch](project-orchard-launch.md) — orchard: launch checklist, the domain and who signs off';
    if (i === 150) line = '- [פרדס: החלטות](project-pardes.md) — בפרדס החלטנו על מחיר חודשי ועל שפה עברית קודם';
    if (i === 165) line = '- [Orchard data](project-orchard-data.md) — where the orchard data lives and how to refresh it';
    L.push(line);
  }
  L.push('', '## Reference');
  for (let i = 0; i < 80; i++) L.push(`- [Link ${i}](reference-${i}.md) — ${i % 2 ? 'קישור ל' + HE[i % 10] : 'dashboard for ' + EN[i % 10]}`);
  L.push('', '<!-- notes for the human: this comment is not an index line -->', '');
  return L.join('\n');
}

export function makeBigHub(dir, templateDir) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'MEMORY.md'), bigHubMemory());
  fs.copyFileSync(path.join(templateDir, 'working-rules.md'), path.join(dir, 'working-rules.md'));
  return dir;
}
