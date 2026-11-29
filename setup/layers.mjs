// setup/layers.mjs -- the layer-by-layer summary, one line per part.
//
// One source for three readers: the setup server (GET /api/layers, shown on
// the page), `node setup/agent.mjs layers` and `shufi doctor` (which calls
// that). Pure: it takes the same snapshot the page reads (config, preflight,
// skills, tools) and returns, per layer, ready | setup | broken and a short
// plain line. "setup" means "not done yet, and that is fine"; only "broken"
// means something that was set up and now fails.

export const LAYERS = ['brain', 'memory', 'skills', 'tools', 'connections'];

const T = {
  en: {
    brain: 'Brain (Claude Code)', memory: 'Memory', skills: 'Skills', tools: 'Tools', connections: 'Connections',
    ready: 'ready', setup: 'to set up', broken: 'broken',
    brainOk: 'installed', brainMissing: 'not installed yet', brainOld: 'too old, needs an update', brainSignedOut: 'installed, not signed in yet', brainHook: 'installed, but Shufi does not start in it',
    memOk: 'in {0}', memMissing: 'not created yet', memGone: 'the memory folder {0} is missing',
    skOk: '{0} on', skPart: '{0} on, {1} basic ones still off', skNone: 'none on yet', skBad: '{0} on, {1} damaged',
    tlOk: 'all {0} basic tools ready', tlPart: '{0} of {1} basic tools ready', tlNone: 'none needed',
    cnOk: '{0} connected', cnNone: 'nothing connected yet (optional)',
    sum: '{0} ready, {1} to set up, {2} broken',
  },
  he: {
    brain: 'מוח (Claude Code)', memory: 'זיכרון', skills: 'מיומנויות', tools: 'כלים', connections: 'חיבורים',
    ready: 'מוכן', setup: 'להגדיר', broken: 'שבור',
    brainOk: 'מותקן', brainMissing: 'עוד לא מותקן', brainOld: 'גרסה ישנה, צריך עדכון', brainSignedOut: 'מותקן, עוד לא מחוברים', brainHook: 'מותקן, אבל שופי לא עולה בתוכו',
    memOk: 'בתיקייה {0}', memMissing: 'עוד לא נוצר', memGone: 'תיקיית הזיכרון {0} חסרה',
    skOk: '{0} פעילות', skPart: '{0} פעילות, {1} בסיסיות עוד כבויות', skNone: 'עוד אין פעילות', skBad: '{0} פעילות, {1} פגומות',
    tlOk: 'כל {0} הכלים הבסיסיים מוכנים', tlPart: '{0} מתוך {1} כלים בסיסיים מוכנים', tlNone: 'לא צריך כלים',
    cnOk: '{0} מחוברים', cnNone: 'עוד אין חיבורים (לא חובה)',
    sum: '{0} מוכנים, {1} להגדיר, {2} שבורים',
  },
};
const fmt = (s, ...a) => s.replace(/\{(\d)\}/g, (_, i) => String(a[i]));
const shortPath = (p) => String(p || '').replace(/^\/(Users|home)\/[^/]+/, '~');

// snapshot: { cfg, preflight, skills, tools, brain? }
// brain (optional) lets the launcher, which knows more (sign-in, the hook), override the brain layer:
//   'ready' | 'missing' | 'old' | 'signed-out' | 'hook'
export function computeLayers(snap, lang = 'en') {
  const t = T[lang] || T.en;
  const cfg = snap.cfg || {}, pf = snap.preflight || [], skills = snap.skills || [], tools = snap.tools || [];
  const out = [];
  const add = (id, state, line) => out.push({ id, label: t[id], state, word: t[state], line });

  // brain
  const c = pf.find((x) => x.id === 'claude');
  let b = snap.brain;
  if (!b) b = !c ? 'missing' : c.ok ? 'ready' : /not found/.test(c.detail || '') ? 'missing' : 'old';
  const brainLine = { ready: t.brainOk, missing: t.brainMissing, old: t.brainOld, 'signed-out': t.brainSignedOut, hook: t.brainHook }[b] || t.brainMissing;
  add('brain', b === 'ready' ? 'ready' : b === 'old' || b === 'hook' ? 'broken' : 'setup', brainLine);

  // memory: a hub that was chosen and recorded, but is gone from disk, is broken
  if (cfg.hub_exists) add('memory', 'ready', fmt(t.memOk, shortPath(cfg.hub)));
  else if (cfg.hub_recorded && cfg.hub) add('memory', 'broken', fmt(t.memGone, shortPath(cfg.hub)));
  else add('memory', 'setup', t.memMissing);

  // skills: the ones that live in this plugin (not the external installs)
  const own = skills.filter((s) => !s.install);
  const on = own.filter((s) => s.enabled).length;
  const damaged = own.filter((s) => s.damaged).length;
  const basicOff = own.filter((s) => s.default && !s.enabled).length;
  if (damaged) add('skills', 'broken', fmt(t.skBad, on, damaged));
  else if (!on) add('skills', 'setup', t.skNone);
  else if (basicOff) add('skills', 'setup', fmt(t.skPart, on, basicOff));
  else add('skills', 'ready', fmt(t.skOk, on));

  // tools: the basic programs (not connections, not team tools)
  const prog = tools.filter((x) => x.kind !== 'mcp' && x.kind !== 'plugin' && x.category !== 'workspace' && x.default);
  const pReady = prog.filter((x) => x.state === 'ready').length;
  if (!prog.length) add('tools', 'ready', t.tlNone);
  else add('tools', pReady === prog.length ? 'ready' : 'setup', pReady === prog.length ? fmt(t.tlOk, prog.length) : fmt(t.tlPart, pReady, prog.length));

  // connections: optional, so never broken; ready once at least one is there
  const conn = tools.filter((x) => (x.kind === 'mcp' || x.kind === 'plugin') && x.category !== 'workspace');
  const cReady = conn.filter((x) => x.state === 'ready').length;
  add('connections', cReady ? 'ready' : 'setup', cReady ? fmt(t.cnOk, cReady) : t.cnNone);

  const n = (s) => out.filter((x) => x.state === s).length;
  const counts = { ready: n('ready'), setup: n('setup'), broken: n('broken') };
  return { layers: out, counts, summary: fmt(t.sum, counts.ready, counts.setup, counts.broken) };
}

export function layersText(res) {
  const mark = { ready: '✓', setup: '·', broken: '✗' };
  const lines = res.layers.map((l) => `  ${mark[l.state]} ${l.label}: ${l.word}. ${l.line}`);
  return lines.join('\n') + '\n  ' + res.summary;
}
