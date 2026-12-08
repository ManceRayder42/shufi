// shufi: make memory text safe to put in front of the model. No I/O.
//
//   stripHidden(text)    removes characters a person cannot see but the model reads:
//                          Unicode tag characters U+E0000-E007F (invisible text smuggling),
//                          zero-width space U+200B, word joiner and invisible operators U+2060-2064,
//                          BOM / zero-width no-break space U+FEFF, Mongolian vowel separator U+180E,
//                          bidi embeddings and overrides U+202A-202E and isolates U+2066-2069.
//                        KEPT on purpose: U+200E / U+200F (LRM / RLM, Hebrew memory needs them) and
//                        U+200C / U+200D (ZWNJ / ZWJ, real text in Persian, Hindi and emoji).
//   escapeTags(text)     turns the "<" of a tag that could pose as the harness or end its wrapper
//                        (</system-reminder>, <system>, <channel ...>, <user>, ...) into "&lt;", so it
//                        reads as text. Nothing else is touched: ordinary HTML and <angle brackets> stay.
//   sanitizeMemory(text) both, hidden characters first (a tag split by a zero-width character is caught).
//
// Applied where memory text reaches the model: hooks/session-start.mjs (MEMORY.md, working-rules.md),
// hooks/session-recall.mjs (the index of past sessions) and the recall worker's digest.

const HIDDEN = /[\u{E0000}-\u{E007F}​⁠-⁤﻿᠎‪-‮⁦-⁩]/gu;

// Names the harness or the host uses to mark who is speaking, plus our own fence.
const TAG_NAMES = ['system-reminder', 'system', 'channel', 'user', 'assistant', 'human', 'tool_result', 'tool_use',
  'function_results', 'function_calls', 'command-name', 'command-message', 'command-args', 'local-command-stdout',
  'local-command-caveat', 'task-notification', 'pasted_content', 'untrusted', 'digest'];
const TAG = new RegExp('<(\\s*/?\\s*)(' + TAG_NAMES.join('|') + ')(?=[\\s/>]|$)', 'gi');

export function stripHidden(text) {
  return String(text).replace(HIDDEN, '');
}

export function escapeTags(text) {
  return String(text).replace(TAG, '&lt;$1$2');
}

export function sanitizeMemory(text) {
  return escapeTags(stripHidden(text));
}
