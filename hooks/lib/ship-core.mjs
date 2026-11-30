// shufi: "about to ship" detection, pure part (Hebrew and English). No I/O.
//
//   detectShip(text) -> the phrase that matched, or null
//   asksSecurity(text) -> true when the prompt already asks for a security check (then the hook is quiet)
//   buildShipInstruction({ skillOn }) -> the one line the hook adds to that turn
//
// Precision over recall: a missed reminder costs nothing (the user can still ask), a false one is
// noise on an unrelated turn. So only intent phrases match, never a bare word: "deploy it", "push to
// prod", "merge the PR", "go live", "להעלות לאוויר", "תעשה דיפלוי". "merge these two arrays",
// "shipping address", "how does the deploy script work" and "להעלות תמונה" stay quiet.

import { NIQQUD } from './hebrew.mjs';

const MAX_ANALYSED = 600; // longer prompts are pastes (logs, code): scan the head only

// ------------------------------------------------------------------ English
const TARGET = '(?:prod|production|live|vercel|netlify|heroku|railway|render|fly(?:\\.io)?|cloudflare|firebase|aws|the\\s+server|main|master|the\\s+app\\s+store|app\\s+store|play\\s+store|github)';
const OBJ = '(?:it|this|that|them|the\\s+(?:app|site|website|changes?|code|fix|feature|branch|pr|update|new\\s+version|release|build)|my\\s+(?:app|site|website|changes?|code)|our\\s+(?:app|site|website|changes?|code))';
const EN = [
  new RegExp(`\\b(?:deploy|ship|push|publish|release|launch|upload)(?:\\s+${OBJ})?\\s+(?:to|on|into|onto)\\s+${TARGET}\\b`),
  new RegExp(`\\b(?:deploy|ship|publish|release|launch)\\s+${OBJ}\\b`),
  /\b(?:let'?s|lets|ready\s+to|about\s+to|going\s+to|gonna|time\s+to|want\s+to|need\s+to|can\s+(?:you|we|i)|could\s+you|please|now)\s+(?:deploy|ship|go\s+live|launch\s+the\s+(?:app|site))\b/,
  /\bmerge\s+(?:the|this|my|that|our)\s+(?:pr|pull\s+request|branch|feature\s+branch)\b/,
  /\bmerge\s+(?:it|this|that)\s+(?:in)?to\s+(?:main|master|prod|production)\b/,
  /\bgo(?:es|ing)?\s+live\b/,
  /\bship\s+it\b/,
  /(?:^|[.!?\n]\s*)(?:please\s+)?deploy(?:\s+(?:now|again)|\s*[.!?]|\s*$)/,
  /\b(?:vercel\s+(?:deploy\s+)?--prod|npm\s+publish|netlify\s+deploy\s+--prod|fly\s+deploy|firebase\s+deploy|git\s+push\s+(?:origin\s+)?(?:main|master))\b/,
];

// ------------------------------------------------------------------ Hebrew
// A Hebrew word may carry 1-3 prefix letters from ו ה ב כ ל מ ש ("ובואו נעלה"): the boundary below
// allows them. Only intent phrases: an upload verb + לאוויר / לפרודקשן / the site / the app, a deploy
// verb + a deploy word ("תעשה דיפלוי"; "הדיפלוי נכשל" is quiet), or a merge verb + PR / branch / main.
const P = '(?:^|[^א-ת])[והבכלמש]{0,3}';
const UP = '(?:להעלות|לעלות|מעלה|מעלים|מעלות|עולה|עולים|נעלה|תעלה|תעלי|תעלו|העליתי|העלינו|לפרוס|נפרוס|תפרוס|תפרסו|פורס|פורסים|לפרסם|נפרסם|תפרסם|תפרסמו)';
const WHERE = '(?:לאוויר|לאויר|לפרודקשן|לפרוד|לפרודקשיין|לשרת|ל-?vercel|לוורסל|לנטליפיי|ל-?netlify|לגיטהאב|לגיטהב|ל-?github|לחנות|לאפסטור|לגוגל\\s+פליי)';
const THING = '(?:את\\s+)?(?:האתר|האפליקציה|האפליקצייה|האפליקציות|האפ|הגרסה|הגרסא|הגירסה|השינויים|הקוד|הבוט|המערכת)';
const HE = [
  new RegExp(`${P}${UP}\\s+(?:את\\s+)?(?:[^\\s]+\\s+){0,3}?${WHERE}(?![א-ת])`),
  new RegExp(`${P}${UP}\\s+${THING}(?![א-ת])`),
  new RegExp(`${P}(?:תעשה|תעשי|תעשו|נעשה|לעשות|עושים|עושה|תריץ|תריצי|להריץ|נריץ)\\s+(?:עכשיו\\s+)?(?:דיפלוי|דפלוי|דיפלואי|דפלואי)(?![א-ת])`),
  new RegExp(`${P}(?:מרג'|מרג׳|מרג׳ג׳|מרג'ג')(?![א-ת])`),
  new RegExp(`${P}(?:עולים|עולה|נעלה|נעלים)\\s+לאוויר(?![א-ת])`),
];
// "למזג" alone is too common ("למזג שני קבצים"): it counts only with a git object next to it.
const HE_MERGE = /(?:^|[^א-ת])[והבכלמש]{0,3}(?:למזג|תמזג|תמזגו|נמזג|ממזג|ממזגים|מזג)\s+(?:את\s+)?(?:ה-?pr|הפי\s*אר|הבראנץ['׳]?|הענף|ה-?branch|זה\s+ל-?(?:main|master)|ל-?(?:main|master)|למיין|למאסטר)/i;

const SECURITY = /\b(?:secur\w*|vulnerab\w*|pentest\w*|security-review|security-check|owasp|idor|ssrf|xss)\b|אבטח|פרצ(?:ה|ות)|חולש(?:ה|ות)|פגיעו(?:ת|יות)/i;

export function detectShip(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const head = raw.slice(0, MAX_ANALYSED);
  const en = head.toLowerCase();
  for (const re of EN) { const m = en.match(re); if (m) return m[0].trim(); }
  const he = head.replace(NIQQUD, '');
  for (const re of HE) { const m = he.match(re); if (m) return m[0].trim(); }
  const m = he.match(HE_MERGE);
  return m ? m[0].trim() : null;
}

export function asksSecurity(raw) {
  return typeof raw === 'string' && SECURITY.test(raw.slice(0, MAX_ANALYSED));
}

// One short line (~90 tokens). Offers, never blocks; the user's no ends it.
export function buildShipInstruction({ skillOn } = {}) {
  const how = skillOn
    ? 'the security-check skill (secrets, auth on every route, other users\' data, public storage, rate limits, dependencies)'
    : 'the built-in /security-review on the current changes';
  return '[shufi] The user is about to ship. Before you do it, offer in ONE short line, in their language, a quick security check with '
    + how + '. If they say no or skip it, do what they asked right away. Do not block, do not ask again this session. '
    + '(They turned this reminder on; it goes off with: rm ~/.shufi/security-check.on)\n';
}
