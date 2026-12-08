#!/usr/bin/env node
// Runs the Shufi memory-injection eval against a LOCAL Ollama model. Costs nothing.
//
//   npm run promptfoo:eval                     all cases, gemma3:4b
//   npm run promptfoo:eval -- --filter-first-n 2     any promptfoo eval flag after --
//   SHUFI_PF_PROVIDER=ollama:chat:qwen2.5:1.5b npm run promptfoo:eval
//
// Guard rails, all on purpose:
//   - promptfoo is pinned (npx runs downloaded code; bump it by hand after reading the changelog);
//   - telemetry, update checks, sharing and remote red-team generation are switched off;
//   - its config/cache folder is a temp dir, not ~/.promptfoo;
//   - a provider that is not `ollama:` is refused unless SHUFI_PF_ALLOW_PAID=1 (you then pay for it);
//   - if Ollama is not running or the model is not pulled, it stops and says how to fix that.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const PROMPTFOO_VERSION = '0.127.0';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_PROVIDER = 'ollama:chat:gemma3:4b';
const provider = (process.env.SHUFI_PF_PROVIDER || DEFAULT_PROVIDER).trim();

function ollamaModels() {
  return new Promise((resolve) => {
    const host = process.env.OLLAMA_HOST ? process.env.OLLAMA_HOST.replace(/^https?:\/\//, '') : '127.0.0.1:11434';
    const [h, p] = host.split(':');
    const req = http.get({ host: h, port: Number(p) || 11434, path: '/api/tags', timeout: 2000 }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; });
      res.on('end', () => { try { resolve(JSON.parse(d).models.map((m) => m.name)); } catch (e) { resolve(null); } });
    });
    req.on('error', () => resolve(null)); req.on('timeout', () => { req.destroy(); resolve(null); });
  });
}

async function main() {
  if (!provider.startsWith('ollama:') && process.env.SHUFI_PF_ALLOW_PAID !== '1') {
    console.error('Refusing provider "' + provider + '": it may bill you. Use an ollama: provider, or set SHUFI_PF_ALLOW_PAID=1 if you mean it.');
    process.exit(2);
  }
  if (provider.startsWith('ollama:')) {
    const model = provider.replace(/^ollama:(chat:|completion:|embeddings:)?/, '');
    const have = await ollamaModels();
    if (!have) { console.error('Ollama is not running on this machine. Start it (open the Ollama app, or `ollama serve`) and run this again.'); process.exit(2); }
    if (!have.includes(model)) { console.error('Model "' + model + '" is not pulled. Run: ollama pull ' + model); process.exit(2); }
  }
  const cfgDir = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-promptfoo-'));
  const env = {
    ...process.env,
    PROMPTFOO_CONFIG_DIR: cfgDir,
    PROMPTFOO_DISABLE_TELEMETRY: '1',
    PROMPTFOO_DISABLE_UPDATE: '1',
    PROMPTFOO_DISABLE_SHARING: '1',
    PROMPTFOO_DISABLE_REDTEAM_REMOTE_GENERATION: 'true',
    PROMPTFOO_DISABLE_REMOTE_GENERATION: 'true',
    PROMPTFOO_SELF_HOSTED: '1',
    npm_config_update_notifier: 'false',
  };
  const extra = process.argv.slice(2);
  const args = ['--yes', 'promptfoo@' + PROMPTFOO_VERSION, 'eval', '-c', path.join(HERE, 'promptfooconfig.yaml'), '--no-share',
    ...(provider !== DEFAULT_PROVIDER ? ['--providers', provider] : []), ...extra];
  const child = spawn('npx', args, { stdio: 'inherit', env, cwd: HERE });
  child.on('exit', (code) => process.exit(code === null ? 1 : code));
}

main();
