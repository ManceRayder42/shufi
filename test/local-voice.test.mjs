// local-voice optional skill: install scripts and shufi_say.py, checked in a sandbox HOME with stub binaries.
// Nothing real is downloaded: uv, curl, uname, sysctl, nvidia-smi and the venv python are stubs that log their argv.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SKILL = path.join(ROOT, 'optional-skills', 'local-voice');
const INSTALL = path.join(SKILL, 'scripts', 'install.sh');
const HEBREW = path.join(SKILL, 'scripts', 'install-hebrew.sh');
const SAY = path.join(SKILL, 'scripts', 'shufi_say.py');
const DICTA_URL = 'https://github.com/thewh1teagle/dicta-onnx/releases/download/model-files-v1.0/dicta-1.0.int8.onnx';

function write(file, body) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body, { mode: 0o755 });
}

// Builds {home, stubs, log, run(script, args)}. hw: 'mac' | 'intel' | 'nvidia' | 'nvidia-broken' | 'none'; uv: bool.
function sandbox({ hw = 'mac', uv = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-lv-'));
  const home = path.join(dir, 'home');
  const stubs = path.join(dir, 'stubs');
  const log = path.join(dir, 'calls.log');
  fs.mkdirSync(home, { recursive: true });
  fs.writeFileSync(log, '');
  const uname = { mac: ['Darwin', 'arm64'], intel: ['Darwin', 'x86_64'], nvidia: ['Linux', 'x86_64'], 'nvidia-broken': ['Linux', 'x86_64'], none: ['Linux', 'x86_64'] }[hw];
  write(path.join(stubs, 'uname'), `#!/bin/sh\ncase "$1" in -s) echo ${uname[0]};; -m) echo ${uname[1]};; *) echo ${uname[0]};; esac\n`);
  write(path.join(stubs, 'sysctl'), `#!/bin/sh\necho ${hw === 'mac' ? 1 : 0}\n`);
  if (hw === 'nvidia') write(path.join(stubs, 'nvidia-smi'), '#!/bin/sh\necho "GPU 0: stub"\n');
  if (hw === 'nvidia-broken') write(path.join(stubs, 'nvidia-smi'), '#!/bin/sh\nexit 9\n');
  write(path.join(stubs, 'curl'), `#!/bin/sh
echo "curl $*" >> "$STUB_LOG"
out=""
while [ $# -gt 0 ]; do case "$1" in -o) out="$2"; shift;; esac; shift; done
[ -n "$out" ] && echo stub-model > "$out"
exit 0
`);
  if (uv) write(path.join(stubs, 'uv'), `#!/bin/sh
echo "uv $*" >> "$STUB_LOG"
if [ "$1" = venv ]; then
  for last; do :; done
  mkdir -p "$last/bin"
  cat > "$last/bin/python" <<'PY'
#!/bin/sh
echo "venvpython HF_HUB_DISABLE_XET=$HF_HUB_DISABLE_XET $*" >> "$STUB_LOG"
exit 0
PY
  chmod +x "$last/bin/python"
fi
exit 0
`);
  const env = { PATH: `${stubs}:/bin:/usr/bin`, HOME: home, STUB_LOG: log, LANG: 'C' };
  const run = (script, args = [], extra = {}) =>
    spawnSync('/bin/bash', [script, ...args], { env: { ...env, ...extra }, encoding: 'utf8' });
  const calls = () => fs.readFileSync(log, 'utf8');
  return { dir, home, stubs, log, run, calls };
}

const cbHome = (sb) => path.join(sb.home, '.local', 'share', 'chatterbox');

test('install.sh without --yes: prints the plan, exits 2, creates nothing', () => {
  const sb = sandbox();
  const r = sb.run(INSTALL);
  assert.equal(r.status, 2, r.stderr);
  for (const w of ['3.6 GB', '20 minutes', 'retired', 'watermark', 'Apple Silicon']) assert.match(r.stdout, new RegExp(w, 'i'), w);
  assert.deepEqual(fs.readdirSync(sb.home), [], 'HOME untouched');
  assert.equal(sb.calls(), '', 'no tool was called');
});

test('install.sh --yes on unsupported hardware exits 3 and changes nothing', () => {
  for (const hw of ['intel', 'none', 'nvidia-broken']) {
    const sb = sandbox({ hw });
    const r = sb.run(INSTALL, ['--yes']);
    assert.equal(r.status, 3, hw + ': ' + r.stderr);
    assert.match(r.stderr, /Apple Silicon|NVIDIA/);
    assert.deepEqual(fs.readdirSync(sb.home), [], hw + ': HOME untouched');
    assert.equal(sb.calls(), '');
  }
});

test('install.sh --yes without uv exits 4, says where to get it, changes nothing', () => {
  const sb = sandbox({ uv: false });
  const r = sb.run(INSTALL, ['--yes']);
  assert.equal(r.status, 4, r.stderr);
  assert.match(r.stderr, /docs\.astral\.sh\/uv/);
  assert.deepEqual(fs.readdirSync(sb.home), []);
});

test('install.sh --yes on Apple Silicon: venv, pinned packages, wrapper, prefetch; no dicta', () => {
  const sb = sandbox();
  const r = sb.run(INSTALL, ['--yes']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const venv = path.join(cbHome(sb), 'venv');
  assert.ok(fs.existsSync(path.join(venv, 'bin', 'python')), 'venv created');
  const calls = sb.calls();
  assert.match(calls, new RegExp(`uv venv --python 3\\.11 ${venv.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  const pip = calls.split('\n').find((l) => l.startsWith('uv pip install'));
  assert.ok(pip, 'pip install ran');
  assert.ok(pip.includes(`--python ${path.join(venv, 'bin', 'python')}`));
  assert.ok(pip.includes('chatterbox-tts==0.1.7'));
  assert.ok(pip.includes('setuptools<81'));
  assert.ok(fs.existsSync(path.join(cbHome(sb), 'shufi_say.py')), 'helper copied');

  const wrapper = path.join(sb.home, '.local', 'bin', 'shufi-say');
  assert.ok(fs.statSync(wrapper).mode & 0o111, 'wrapper executable');
  const w = fs.readFileSync(wrapper, 'utf8');
  assert.match(w, /HF_HUB_DISABLE_XET=1/);
  assert.ok(w.includes(path.join(venv, 'bin', 'python')));
  assert.ok(w.includes(path.join(cbHome(sb), 'shufi_say.py')));

  assert.match(calls, /venvpython HF_HUB_DISABLE_XET=1 .*shufi_say\.py --prefetch/);

  assert.doesNotMatch(calls, /dicta/i, 'dicta never touched');
  assert.doesNotMatch(calls, /^curl /m, 'nothing downloaded with curl');
  assert.ok(!fs.existsSync(path.join(cbHome(sb), 'dicta')), 'no dicta dir');
  assert.match(r.stdout, /not on your PATH/, 'PATH hint (stub PATH lacks the bin dir)');
});

test('install.sh --yes is idempotent and --no-prefetch skips the model download', () => {
  const sb = sandbox();
  assert.equal(sb.run(INSTALL, ['--yes', '--no-prefetch']).status, 0);
  assert.doesNotMatch(sb.calls(), /--prefetch/);
  fs.writeFileSync(sb.log, '');
  const r = sb.run(INSTALL, ['--yes', '--no-prefetch']);
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotMatch(sb.calls(), /^uv venv/m, 'existing venv is kept');
});

test('install.sh --yes works on NVIDIA Linux and honours CHATTERBOX_HOME / SHUFI_BIN_DIR', () => {
  const sb = sandbox({ hw: 'nvidia' });
  const home2 = path.join(sb.dir, 'elsewhere');
  const bin2 = path.join(sb.dir, 'mybin');
  const r = sb.run(INSTALL, ['--yes', '--no-prefetch'], { CHATTERBOX_HOME: home2, SHUFI_BIN_DIR: bin2 });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(home2, 'venv', 'bin', 'python')));
  assert.ok(fs.existsSync(path.join(bin2, 'shufi-say')));
  assert.deepEqual(fs.readdirSync(sb.home), [], 'default locations untouched');
});

test('install-hebrew.sh without --yes: notice (no license, CC-BY-4.0, Dicta), exit 2, no changes', () => {
  const sb = sandbox();
  const r = sb.run(HEBREW);
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stdout, /no license/i);
  assert.match(r.stdout, /CC-BY-4\.0/);
  assert.match(r.stdout, /Dicta/);
  assert.deepEqual(fs.readdirSync(sb.home), []);
  assert.equal(sb.calls(), '');
});

test('install-hebrew.sh --yes without the venv exits 5 ("run install.sh first")', () => {
  const sb = sandbox();
  const r = sb.run(HEBREW, ['--yes']);
  assert.equal(r.status, 5);
  assert.match(r.stderr, /install\.sh first/);
  assert.equal(sb.calls(), '');
});

test('install-hebrew.sh --yes after install: dicta-onnx pinned, model fetched from the release URL, OPT-IN.txt written', () => {
  const sb = sandbox();
  assert.equal(sb.run(INSTALL, ['--yes', '--no-prefetch']).status, 0);
  fs.writeFileSync(sb.log, '');
  const r = sb.run(HEBREW, ['--yes']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const calls = sb.calls();
  assert.match(calls, /uv pip install .*dicta-onnx==1\.0\.9/);
  assert.ok(calls.includes('curl -fL --retry 3 -o'));
  assert.ok(calls.includes(DICTA_URL));
  const d = path.join(cbHome(sb), 'dicta');
  assert.ok(fs.existsSync(path.join(d, 'dicta-1.0.int8.onnx')), 'model moved into place');
  assert.ok(!fs.existsSync(path.join(d, 'dicta-1.0.int8.onnx.part')), 'no .part left');
  const optin = fs.readFileSync(path.join(d, 'OPT-IN.txt'), 'utf8');
  assert.match(optin, /\d{4}-\d{2}-\d{2}/);
  assert.match(optin, /CC-BY-4\.0/);
});

test('static: no recording code anywhere in the scripts', () => {
  const forbidden = [/(^|[\s;|&])rec\s/m, /ffmpeg\s+-f\s+avfoundation/, /avfoundation/i, /sounddevice/i, /pyaudio/i, /arecord/i, /InputStream/, /getUserMedia/];
  for (const f of fs.readdirSync(path.join(SKILL, 'scripts'))) {
    const s = fs.readFileSync(path.join(SKILL, 'scripts', f), 'utf8');
    for (const re of forbidden) assert.doesNotMatch(s, re, `${f}: ${re}`);
  }
});

test('static: no weights, no binaries and no upstream code bundled', () => {
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
  const files = walk(SKILL);
  assert.deepEqual(files.map((f) => path.relative(SKILL, f)).sort(),
    ['SKILL.md', 'scripts/install-hebrew.sh', 'scripts/install.sh', 'scripts/shufi_say.py']);
  for (const f of files) {
    assert.ok(fs.statSync(f).size < 64 * 1024, f + ' is small');
    const s = fs.readFileSync(f, 'utf8');
    assert.doesNotMatch(s, /class (ChatterboxMultilingualTTS|ChatterboxTTS|T3|S3Gen)\b/, f);
    assert.doesNotMatch(s, /def from_pretrained\(/, f);
    assert.doesNotMatch(f, /\.(pt|safetensors|onnx|bin|wav)$/);
  }
});

test('SKILL.md: frontmatter name + description, honest notes and credits present', () => {
  const s = fs.readFileSync(path.join(SKILL, 'SKILL.md'), 'utf8');
  assert.match(s, /^---\nname: local-voice\ndescription: .+\n---\n/);
  for (const w of ['retired', 'watermark', '3.6 GB', '6 GB', 'MIT', '2025 Resemble AI', 'CC-BY-4.0', 'models--ResembleAI--chatterbox', 'rm -rf ~/.local/share/chatterbox ~/.local/bin/shufi-say', 'install.sh --yes', 'install-hebrew.sh --yes'])
    assert.ok(s.includes(w) || new RegExp(w, 'i').test(s), 'mentions ' + w);
  assert.match(s, /Never open the microphone/);
});

// shufi_say.py: cheap checks must work without torch/chatterbox installed.
const py = spawnSync('python3', ['--version'], { encoding: 'utf8' });
const havePy = py.status === 0;

function say(args, extra = {}, input) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shufi-say-'));
  const env = { PATH: '/usr/bin:/bin', HOME: dir, CHATTERBOX_HOME: path.join(dir, 'cb'), SHUFI_SAY_DEVICE: 'cpu', ...extra };
  return spawnSync('python3', ['-I', SAY, ...args], { env, encoding: 'utf8', cwd: dir, input });
}

test('shufi_say.py --help exits 0', { skip: !havePy }, () => {
  const r = say(['--help']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /--lang/);
  assert.match(r.stdout, /never\s+records/);
});

test('shufi_say.py --lang he without the Dicta model exits 6 and points at install-hebrew.sh', { skip: !havePy }, () => {
  const r = say(['--lang', 'he', 'שלום']);
  assert.equal(r.status, 6, r.stderr);
  assert.match(r.stderr, /install-hebrew\.sh/);
});

test('shufi_say.py --voice with a missing file fails clearly before any engine import', { skip: !havePy }, () => {
  const r = say(['--voice', '/nonexistent/ref.wav', 'hello']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /does not exist/);
  assert.doesNotMatch(r.stderr, /Traceback|ModuleNotFound/);
});

test('shufi_say.py: empty text is a usage error; sentences are split under the limit', { skip: !havePy }, () => {
  const r = say(['-'], {}, '   \n');
  assert.equal(r.status, 2);
  const code = `
import sys, importlib.util
spec = importlib.util.spec_from_file_location('shufi_say', ${JSON.stringify(SAY)})
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
text = ('Hello there. ' * 60) + 'x' * 700
parts = m.split_text(text)
assert len(parts) > 3 and all(0 < len(p) <= 300 for p in parts), [len(p) for p in parts]
assert m.split_text('One. Two!\\n\\nThree?') == ['One. Two!', 'Three?'], m.split_text('One. Two!\\n\\nThree?')
print('ok')`;
  const s = spawnSync('python3', ['-I', '-c', code], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin' } });
  assert.equal(s.status, 0, s.stderr);
  assert.match(s.stdout, /ok/);
});
