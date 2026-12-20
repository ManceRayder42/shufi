// CI only (.github/workflows/windows.yml): run every hook command of the installed plugin's plugin.json the
// way Claude Code runs a shell-form hook on Windows (Git Bash, ${CLAUDE_PLUGIN_ROOT} set), and require exit 0
// with no error text. Usage: node scripts/ci-windows-hooks.mjs <plugin root> <bash.exe>
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const [root, bash] = process.argv.slice(2);
const manifest = JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin', 'plugin.json'), 'utf8'));
let n = 0, bad = 0;
for (const [event, groups] of Object.entries(manifest.hooks)) {
  for (const g of groups) for (const h of g.hooks) {
    n++;
    const input = JSON.stringify({ hook_event_name: event, session_id: 'ci', cwd: process.cwd(), transcript_path: '', source: 'startup', prompt: 'hello', stop_hook_active: false });
    const r = spawnSync(bash, ['-c', h.command], { input, encoding: 'utf8', timeout: (h.timeout || 10) * 1000 + 5000, env: { ...process.env, CLAUDE_PLUGIN_ROOT: root } });
    const ok = r.status === 0 && !/error|not found|No such file|\r: command/i.test(r.stderr || '');
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${event}: exit ${r.status}${r.stderr ? ' stderr: ' + r.stderr.trim().slice(0, 300) : ''}`);
    if (event === 'SessionStart' && /session-start\.mjs/.test(h.command)) console.log('     stdout: ' + (r.stdout || '').slice(0, 160).replace(/\n/g, ' | '));
    if (!ok) bad++;
  }
}
console.log(`${n - bad} of ${n} hook commands ran cleanly`);
process.exit(bad || n === 0 ? 1 : 0);
