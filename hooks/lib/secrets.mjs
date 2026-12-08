// shufi: key-shaped strings. One list, three users:
//   redact(text)       replaces every shape with [REDACTED]   (session-recall index, digest, search)
//   findSecrets(text)  reports line + kind, NEVER the value   (memory-check: secret_in_memory)
// Hidden characters are removed first, so a key split by a zero-width space is still caught.
// No I/O, no dependencies.
import { stripHidden } from './sanitize.mjs';

// weak: matches things that are often not secrets (a git commit hash is 40 hex digits). redact() still
// takes them out of a digest, findSecrets() does not report them.
export const SHAPES = [
  { kind: 'API key (sk-...)', re: /sk-[A-Za-z0-9_-]{16,}/g },
  { kind: 'live or test key (sk_live_, rk_live_, pk_test_...)', re: /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{16,}/g },
  { kind: 'AWS access key id', re: /AKIA[0-9A-Z]{16}/g },
  { kind: 'GitHub token', re: /gh[pousr]_[A-Za-z0-9]{20,}/g },
  { kind: 'GitHub fine-grained token', re: /github_pat_[A-Za-z0-9_]{20,}/g },
  { kind: 'GitLab token', re: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { kind: 'npm token', re: /\bnpm_[A-Za-z0-9]{30,}/g },
  { kind: 'Hugging Face token', re: /\bhf_[A-Za-z0-9]{30,}/g },
  { kind: 'Slack token', re: /xox[baprs]-[A-Za-z0-9-]{10,}/g },
  { kind: 'Slack webhook URL', re: /https:\/\/hooks\.slack\.com\/services\/\S+/g },
  { kind: 'Telegram bot token', re: /\b\d{8,10}:AA[A-Za-z0-9_-]{30,}/g },
  { kind: 'Google API key', re: /AIza[0-9A-Za-z_-]{30,}/g },
  { kind: 'JWT', re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g },
  { kind: 'Bearer token', re: /bearer\s+[A-Za-z0-9._-]{20,}/gi },
  { kind: 'Basic auth header', re: /\bbasic\s+(?=[A-Za-z0-9+\/]*[0-9+\/=])[A-Za-z0-9+\/]{16,}={0,2}/gi },
  { kind: 'password inside a URL', re: /\b[a-z][a-z0-9+.-]*:\/\/[^\s:@\/]+:[^\s@\/]+(?=@)/gi },
  { kind: 'private key block', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  // name = value, also inside a longer name (aws_secret_access_key, db_password, X_API_KEY)
  { kind: 'secret assignment', assign: true,
    re: /\b[\w-]*?(?:api[_-]?key|secret(?:[_-]?access)?(?:[_-]?key)?|token|password|passwd|pwd|auth[_-]?token|access[_-]?key|ct0)\b\s*[:=]\s*['"]?(?<v>[^\s'",;]{8,})/gi },
  { kind: 'long hex string', weak: true, re: /\b[A-Fa-f0-9]{40,}\b/g },
];

export function redact(text) {
  let t = stripHidden(text);
  for (const s of SHAPES) t = t.replace(s.re, '[REDACTED]');
  return t;
}

// A value that is clearly a reference or a placeholder is not a secret: $OPENAI_API_KEY, <your-key>, ${X}.
function plausibleValue(v) {
  if (/^[$<{%\[(./~]/.test(v)) return false;
  return /[0-9]/.test(v) && /[A-Za-z]/.test(v);
}

// -> [{ line, kind }], one entry per line and kind, in line order. Never carries the matched text.
export function findSecrets(text, { max = 20 } = {}) {
  const t = stripHidden(text); // line numbers survive: only invisible characters are removed
  const starts = [0];
  for (let i = 0; i < t.length; i++) if (t.charCodeAt(i) === 10) starts.push(i + 1);
  const lineOf = (idx) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= idx) lo = mid; else hi = mid - 1; } return lo + 1; };
  const seen = new Set();
  const out = [];
  for (const s of SHAPES) {
    if (s.weak) continue;
    for (const m of t.matchAll(s.re)) {
      if (s.assign && !plausibleValue(m.groups.v)) continue;
      const line = lineOf(m.index);
      const key = line + '|' + s.kind;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ line, kind: s.kind });
      if (out.length >= max) return out.sort((a, b) => a.line - b.line);
    }
  }
  return out.sort((a, b) => a.line - b.line);
}
