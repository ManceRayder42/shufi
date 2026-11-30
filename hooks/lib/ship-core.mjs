// shufi: "about to ship" detection, pure part (English first, then Hebrew). No I/O.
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
// Targets are places that are "live" for users; a push to GitHub or main is a routine commit.
const TARGET = '(?:prod|production|live|vercel|netlify|heroku|railway|render|fly\\.io|cloudflare(?:\\s+pages)?|firebase(?:\\s+hosting)?|the\\s+app\\s+store|app\\s+store|play\\s+store|testflight)';
const OBJ = '(?:it|this|that|them|the\\s+(?:app|site|website|changes?|code|fix|feature|branch|pr|update|new\\s+version|release|build)|my\\s+(?:app|site|website|changes?|code)|our\\s+(?:app|site|website|changes?|code))';
const EN = [
  new RegExp(`\\b(?:deploy|ship|push|publish|release|launch|upload)(?:\\s+${OBJ})?\\s+(?:to|on|into|onto)\\s+${TARGET}\\b`),
  new RegExp(`\\b(?:deploy|ship)\\s+${OBJ}(?=\\s*(?:$|[.!?,]|(?:now|today|tonight|please|again|first|then)\\b))`),
  /\b(?:let'?s|lets|ready\s+to|about\s+to|going\s+to|gonna|time\s+to|want\s+to|need\s+to|can\s+(?:you|we)|could\s+you|please|now)\s+(?:(?:deploy|ship)(?=\s*(?:$|[.!?,]|(?:now|today|tonight)\b))|go\s+live\b(?!\s*-?reload))/,
  /\bmerge\s+(?:the|this|my|that|our)\s+(?:pr|pull\s+request|branch|feature\s+branch)\b/,
  /\bmerge\s+(?:it|this|that)\s+(?:in)?to\s+(?:main|master|prod|production)\b/,
  /\bgo(?:es|ing)?\s+live\b(?!\s*-?reload)/,
  /(?:^|[.!?,]\s*|\b(?:ok|okay|let'?s|so|just|then|now)\s+)ship\s+it\b/,
  /(?:^|[.!?\n]\s*)(?:please\s+)?deploy(?:\s+(?:now|again)|\s*[.!?]|\s*$)/,
  /\b(?:vercel\s+(?:deploy\s+)?--prod|npm\s+publish|netlify\s+deploy\s+--prod|fly\s+deploy|firebase\s+deploy)\b/,
];

// ------------------------------------------------------------------ Hebrew
// A Hebrew word may carry 1-3 prefix letters from ו ה ב כ ל מ ש ("ובואו נעלה"): the boundary below
// allows them. Only intent phrases: an upload verb + לאוויר / לפרודקשן / a host / the site / the app, a
// verb + a deploy word ("תעשה דיפלוי"; "הדיפלוי נכשל" is quiet), or a merge verb + PR / branch / main.
// Descriptions are quiet: "הלוגו עולה לאוויר", "תעלה את הקובץ לשרת".
const P = '(?:^|[^א-ת])[והבכלמש]{0,3}';
const UP = '(?:להעלות|לעלות|מעלה|מעלים|נעלה|תעלה|תעלי|תעלו|העליתי|העלינו|לפרוס|נפרוס|תפרוס|תפרסו|לפרסם|נפרסם|תפרסם|תפרסמו)';
const WHERE = '(?:לאוויר|לאויר|לפרודקשן|לפרוד|לפרודקשיין|ל-?vercel|לוורסל|לנטליפיי|ל-?netlify|לחנות|לאפסטור|לגוגל\\s+פליי)';
const THING = '(?:את\\s+)?(?:האתר|האפליקציה|האפליקצייה|האפליקציות|האפ|הגרסה|הגרסא|הגירסה|השינויים|הבוט|המערכת)';
const GIT_OBJ = "(?:ה-?pr|ה-?pull\\s+request|הפי\\s*אר|הבראנץ['׳]?|הענף|ה-?branch|זה\\s+ל-?(?:main|master)|ל-?(?:main|master)|למיין|למאסטר)";
const HE = [
  new RegExp(`${P}${UP}\\s+(?:את\\s+)?(?:[^\\s]+\\s+){0,3}?${WHERE}(?![א-ת])`, 'i'),
  new RegExp(`${P}${UP}\\s+${THING}(?![א-ת])`, 'i'),
  new RegExp(`${P}(?:תעשה|תעשי|תעשו|נעשה|לעשות|עושים|תריץ|תריצי|להריץ|נריץ)\\s+(?:עכשיו\\s+)?(?:דיפלוי|דפלוי|דיפלואי|דפלואי|מרג['׳](?:ג['׳])?)(?![א-ת])`, 'i'),
  // "למזג" / "מרג'" alone is too common ("למזג שני קבצים", "מרג' קונפליקט"): only with a git object next to it.
  new RegExp(`${P}(?:למזג|תמזג|תמזגי|תמזגו|נמזג|מזג|מרג['׳](?:ג['׳])?)\\s+(?:את\\s+)?${GIT_OBJ}`, 'i'),
];

// "don't deploy it", "how do I deploy?", "אל תעלה לאוויר", "איך מעלים לאוויר": not someone about to ship.
const EN_NOT = /\b(?:don'?t|do\s+not|never|not|won'?t|shouldn'?t|didn'?t|did\s+you|how|why|explain|what\s+if|before\s+we\s+can)\b[\w\s',]*$/;
const HE_NOT = /(?:^|[^א-ת])(?:אל|לא|בלי|איך|למה|מתי|האם|הסבר|תסביר)(?:\s+[^\s]+){0,2}\s*$/;

function hit(text, res, notRe) {
  for (const re of res) {
    const m = text.match(re);
    if (!m) continue;
    const before = text.slice(Math.max(0, m.index - 30), m.index + (m[0].length - m[0].trimStart().length));
    const lastClause = before.split(/[.!?\n;:]/).pop();
    if (notRe.test(lastClause)) continue;
    return m[0].trim();
  }
  return null;
}

export function detectShip(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const head = raw.slice(0, MAX_ANALYSED).replace(NIQQUD, '').toLowerCase();
  return hit(head, EN, EN_NOT) || hit(head, HE, HE_NOT);
}

const SECURITY = /\b(?:secur\w*|vulnerab\w*|pentest\w*|security-review|security-check|owasp|idor|ssrf|xss)\b|אבטח|פרצ(?:ה|ות)|חולש(?:ה|ות)|פגיעו(?:ת|יות)/i;

export function asksSecurity(raw) {
  return typeof raw === 'string' && SECURITY.test(raw.slice(0, MAX_ANALYSED));
}

// One short line (~90 tokens). Offers, never blocks; the user's no ends it.
export function buildShipInstruction({ skillOn } = {}) {
  const how = skillOn
    ? 'the security-check skill (secrets, auth on every route, other users\' data, public storage, rate limits, dependencies)'
    : 'the built-in /security-review on the current changes';
  return '[shufi] The user may be about to ship. If they are, before you do it, offer in ONE short line, in their language, a quick security check with '
    + how + '. If they say no or skip it, do what they asked right away. Do not block, do not ask again this session. '
    + '(They turned this reminder on; "stop reminding me" turns it off: delete ~/.shufi/security-check.on, or unset JARVIS_SECURITY_CHECK)\n';
}
