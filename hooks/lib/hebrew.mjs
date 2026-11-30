// shufi: the Hebrew word rules shared by the hooks (correction capture, session-start relevance).
// A Hebrew word may carry 1-3 prefix letters from ו ה ב כ ל מ ש ("ובפרדס" is "פרדס"), and only when
// what is left equals the term exactly: "לאמר" is not "אמרתי".

export const HE_PREFIX = new Set('והבכלמש');
export const NIQQUD = /[֑-ׇ]/g;
export const HE_TOKEN = /[א-ת]+/g;

// true when `tok` is `term` itself, or `term` behind 1-3 letters that are all in `prefixes`.
export function matchesWithPrefix(tok, term, prefixes = HE_PREFIX) {
  if (tok === term) return true;
  if (!prefixes || !tok.endsWith(term)) return false;
  const pre = tok.slice(0, tok.length - term.length);
  return pre.length >= 1 && pre.length <= 3 && [...pre].every((c) => prefixes.has(c));
}
