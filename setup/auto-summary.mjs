// setup/auto-summary.mjs -- the switch for the automatic chat summary (hooks/session-recall.mjs).
//
// Off until the person says yes: each chat of 5 or more messages costs one short call to Claude on their
// own plan. The switch is one file in the memory folder, <hub>/.session-recall, so the hook can check it
// without loading anything, and deleting it by hand turns the feature off.
import fs from 'node:fs';
import path from 'node:path';

export const FLAG = '.session-recall';

const isFile = (p) => { try { return fs.lstatSync(p).isFile(); } catch { return false; } };

// The environment switch wins over the file, the same as in the hook.
function forced(env) {
  const v = String(env.JARVIS_SESSION_RECALL || '').trim().toLowerCase();
  return v === '1' || v === 'true' ? true : v === '0' || v === 'false' ? false : null;
}

export function setAutoSummary(hub, on) {
  const flag = path.join(hub, FLAG);
  if (on && !isFile(flag)) fs.writeFileSync(flag, 'Shufi writes a short summary after each chat. Delete this file to stop.\n', { flag: 'wx' }); // never through a link or over a file
  if (!on && isFile(flag)) fs.unlinkSync(flag);
  return isFile(flag);
}

// answer: what the person chose in setup (true, false, or null when nobody asked them yet)
export function autoSummaryState(hub, answer = null, env = process.env) {
  const f = forced(env);
  const on = f === null ? isFile(path.join(hub, FLAG)) : f;
  let st = {};
  try { st = JSON.parse(fs.readFileSync(path.join(hub, 'staging', '.recall', 'status.json'), 'utf8')) || {}; } catch { /* nothing ran yet */ }
  let notes = 0;
  try { notes = fs.readdirSync(path.join(hub, 'staging', 'session-notes')).filter((n) => n.endsWith('.md')).length; } catch { /* none yet */ }
  return { on, asked: on || f !== null || answer !== null, notes, last_ok: st.okAt || null, problem: on && st.fails ? st.kind || 'other' : null };
}
