# Changelog

All notable changes to this project are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

## [0.8.1] - 2026-12-27

### Security (automatic summary)

- A chat that contained `@` followed by a full path made Claude Code attach that file to the summary call. The `@` no longer
  reaches it. Before this, the content of such a file could go to Claude and into the note. Update if you turned the summary on.

### Fixed (instructions)

- After installing, a new chat is enough. Quitting Claude completely is only the fallback.

### Added (Graphify)

- A Graphify map (`graphify-out/`) in a project is linked from the memory next to memory that is already there. It is never
  changed, and Graphify's own hooks and `CLAUDE.md` section stay as they are.
- The memory folder gets a `.graphifyignore`, so personal notes and chat summaries do not end up in a map.

### Changed (automatic summary)

- The automatic chat summary is no longer experimental. Setup asks once, on the page and through `setup-for-me`, and it stays
  off until the person says yes. `agent.mjs summary on|off` changes it later.
- Chats that end without a SessionEnd event (a closed app window, a shutdown) are caught up at the next chat.
- One note per chat: a continued chat rewrites its note, a chat that was only reopened costs nothing. `claude -p` jobs are skipped.
- Failed calls are tried again, and after two failures in a row the next chat says why (for example, signed out).
- The call runs in an empty folder, so a project's own settings and hooks do not run in it.
- A new chat is told where the notes of its project's recent chats are.

### Changed (work where you already work)

- Setup builds the memory inside the folder the person already works in (`<folder>/memory`) instead of making a new
  one to work from. `setup/workspace.mjs` picks the used folder that already has a memory, else the folder that holds
  more than half of the used projects, else the only one in use. No clear answer, or a clone of an online repository: `~/Jarvis`,
  as before. Existing installs do not move.
- Memory Claude already keeps for those projects is linked from `MEMORY.md` through `existing-memory.md`; it is never
  copied, moved or edited. A correction about a project that has its own memory is saved there, not in both places.
- In a git project Shufi's memory is kept out with `.git/info/exclude`. A memory that is part of the person's own
  repository is linked, not written to, and `/done` never commits in a repository that is not the memory's own.
- "New project" makes the folder in the work folder. The installer opens the work folder.
- `SECURITY.md` lists what runs, when, and what it reads and writes.

### Fixed

- The launcher says "download failed" when curl reports success without saving a file.
- A memory folder with a space in its path was not found by `/done`, voice and the Telegram bridge.

### Added (start-here page)

- `START-HERE.md` at the top of the memory folder: where to work (hub, each `projects/<name>/`, `raw/`, `wiki/`,
  `knowledge/`), what to say for every skill, what each connected tool is for, what runs by itself and the terminal
  commands. `setup/guide.mjs` builds it from the catalogs and what is really installed, and rewrites only its
  marked block after setup, after a skill or tool is added, and on "new project".

### Changed (Claude app, no CLI)

- Shufi works from the Claude desktop app with no Claude Code CLI installed. The launcher, `install.ps1`, the setup
  server, the recall worker and the memory scheduler use the Claude Code of the session (`CLAUDE_CODE_EXECPATH`) or
  the app's own copy on disk (`~/Library/Application Support/Claude/claude-code`, `%APPDATA%\Claude\claude-code`)
  before they would install one. `/shufi-setup` runs the launcher itself when Node.js is missing instead of sending
  the user to a terminal.

## [0.8.0] - 2026-12-20

### Added (Windows)

- Windows is supported natively: `install.ps1` (`irm .../install.ps1 | iex`, or double-click `Install Shufi.cmd`)
  installs Git for Windows with winget when missing (Claude Code runs plugin hooks in Git Bash), Claude Code with
  Anthropic's Windows installer, signs in, then runs `install.sh` and `shufi start` in Git Bash.
- `bin/shufi` runs in Git Bash: the private Node.js is the pinned `win-x64` / `win-arm64` zip (SHA-256 pinned),
  `bin/shufi-node` finds its `node.exe`, Claude Code is found as `claude.exe`.
- `.gitattributes` checks every text file out with LF, so a plugin cloned by Git for Windows keeps working shell scripts.

### Fixed (Windows)

- Inside WSL, `install.sh` and `shufi start` used to install into the WSL home, which the Claude app on Windows never
  reads, so Shufi looked installed but never loaded. They now stop with the PowerShell line (exit 7);
  `SHUFI_ALLOW_WSL=1` keeps the old behaviour. Every "on Windows use WSL" message is gone.
- The setup page opens on Windows even when its link has `&lang=he` (`cmd /c start` cut the link at `&`).
- The Obsidian link to the hub is a junction on Windows (a folder symlink needs admin rights or Developer Mode).
- The Telegram helper run of `claude` no longer opens an empty console window on Windows.

### Fixed (first real install)

- Telegram: the hidden phone session stopped forever at "Trust this folder?", so the bot never answered. The page now
  asks with one button, and the phone link does not start before the answer. Every failure has its own one-line message.
- The installer's link to the phone step opened the Telegram / WhatsApp choice instead of Telegram.
- Telegram Web opens in the Chrome profile that has the Claude extension when there are several profiles.

### Changed (first real install)

- "Install all" is the first and main button; picking items is the second. It takes only free items with no key or sign-in.
- On a desktop the step's options use the wide side of the page; scrollbars are visible and nothing is cut off sideways.

### Added (Install-all with Telegram)

- bun is installed by Shufi itself: `shufi bun` (and the setup page's Install button for it) downloads the pinned
  official release `bun-v1.4.5` for darwin-aarch64 or darwin-x64 from github.com/oven-sh/bun/releases, checks its
  SHA-256 against the release's `SHASUMS256.txt` and the value pinned in `bin/shufi`, and unpacks it into
  `~/.shufi/bun/bin` (the phone LaunchAgent already looks there). The pin is the newest release at least 7 days old
  (`bun-v1.4.5`, 2026-11-19), not the latest. No sudo, no Homebrew, no `curl | sh`. `NOTICE.md`
  records bun's licence (MIT, with LGPL-2 JavaScriptCore) from the upstream raw `LICENSE.md`.
- Telegram in Install-all. When Chrome and the Claude in Chrome extension are already installed, the yes window of
  `Install Shufi.command` says it will also create a Telegram bot, and the same yes runs
  `shufi start --quick --telegram`: bun, the BotFather driver, then the setup page opens on the phone step. If Telegram
  Web is not signed in, Shufi opens it once and retries with a back-off of 30, 60, 120 and 180 seconds (at most 4 model
  calls, about 6.5 minutes; no button), then turns
  the phone LaunchAgent on, and brings the page forward when the pairing code is waiting; the person presses
  "Yes, that is my code". Nothing about Telegram can block the install: any failure ends in one line and the page's
  "Make my bot" button. New: `POST /api/telegram/auto-create { install_all: true }` (states `waiting_login`, `no_bun`,
  `phone_failed`), `?step=phone` on the page, `shufi telegram --all`, `docs/human-steps.md`, two "where to click"
  drawings in `setup/assets/guide/`.
- `CLAUDE.md` and a CONTRIBUTING section: the install standard (agents do everything possible; one yes plus at most
  3 human steps; minimal text; a short visual and automatic detection for each human step).

### Changed (install text)

- The installer's terminal text, yes window and finish message are much shorter, as are the Node.js download lines and
  three Telegram page strings; technical detail moved to log lines.

### Changed

- `media-gen` (needs a paid fal.ai key) is now really off by default: its folder moved from `skills/` (always
  loaded) to `optional-skills/`, so Claude only sees it after you switch it on in the setup page's Skills.
  Anyone who used it before needs to switch it on once; nothing else about it changed.

### Removed

- Context7: dropped from the tools catalog, goal bundles and the one-yes extras.

### Added

- A short "can-do" rule in what Shufi ships: before saying "I can't" or "blocked", Claude tries two workarounds (a
  fresh `claude -p --chrome` that drives the person's own browser, another tool or route), reports a blocker only
  with what it tried and the one thing that unblocks it, and does what the person says it can do. It is one
  line in the always-on block of `~/.claude/CLAUDE.md` (refreshed by the Basics button; the block cap went from
  600 to 1,000 bytes) and a short section in the memory template's `working-rules.md`; the same block says
  never to send the person to BotFather: with their one yes, run the phone step of the `setup-for-me` plan, which
  is now an "ask" step with a command (`agent.mjs telegram`), not a "go to the page". New launcher command
  `shufi telegram`.
- Shufi makes the Telegram bot itself. The phone step has a **Make my bot** button (and `node setup/agent.mjs
  telegram` does the same from a terminal): a fresh `claude -p --chrome` process drives @BotFather in Telegram Web
  in the person's own signed-in Chrome (/newbot, a name, a random free username with retries), the server checks the
  token with Telegram's getMe, saves it to the Telegram plugin's `.env` with mode 0600, never shows it, then turns the
  phone link on (Mac) and continues with the existing pairing step. The child process gets only the Chrome tools
  (`--allowedTools mcp__claude-in-chrome`), keeps no session transcript, and its only answer that counts is one
  `SHUFI_RESULT` line. Named outcomes, each with a plain message and the old by-hand steps as the way on:
  Telegram Web not signed in (sign in once, press again), BotFather's limit (about 3 bots a day), Chrome or the
  Claude in Chrome extension missing (checked before any model call), names taken, token refused, no `claude`.
  A bot key that is already saved is never replaced. New: `setup/botfather.mjs`, `/api/telegram/auto-create`,
  `/api/telegram/auto-status`, `test/botfather.test.mjs` (stand-in `claude`; nothing touches Telegram or Chrome).
  The manual paste route now shares the same writer.
- Two image options on the setup page, both off by default and in no bundle or install-all: **Images through your
  own browser** (`browser-image`, original to this project): Claude Code's Chrome integration (`claude --chrome`)
  types your prompt into the Gemini or ChatGPT website in your own signed-in Chrome and saves the picture, free
  with the subscription or free tier you already have. It states its limits up front (needs Chrome and the
  Claude in Chrome extension, you signed in, the site's own limits and terms, one image at a time) and always
  ends in a fallback. **Higgsfield**: an external install card (copy two `claude plugin` commands; MIT, read from
  the upstream LICENSE files; needs a Higgsfield account and its credits). `test/optional-media.test.mjs`.
- Telegram without a Terminal window (Mac): the phone step's "Turn on" installs a login item (`ai.shufi.phone`,
  `bridge/shufi-phone.sh`) that keeps a Claude session with the Telegram channel running in the background and
  restarts it if it stops; the first pairing is a button on the page after the person checks the code matches
  the one the bot sent. New endpoints `/api/phone/{status,start,stop,approve}`; `test/phone.test.mjs`.
- The one yes also switches on the free extras (skills and tools with `"quick": true` in the catalogs: no paid
  key, no account, no Homebrew, no sudo). `start-here` and `memory-setup` are in the skills catalog.
- The first chat in the memory folder runs `start-here` (session-start hook line, once).
- Two-click install on a Mac: the one yes in `Install Shufi.command` now also builds the second brain. The
  launcher has `shufi start --quick` (no setup page): it installs what is missing, runs the Basics steps, prints
  `Hub: <folder>`; the installer opens that folder in Finder and ends with two sentences about opening it in the
  Claude app (Code tab, Open a folder). The setup page is still there with `shufi start`.
- The installer's yes window has an "עברית" button and its Terminal prompt accepts `h`: Hebrew by choice, English stays the default.
- New installs use a folder named `Jarvis` in the home folder; an existing `~/jarvis-hub` keeps being used.
- The Basics button (and `agent.mjs setup`) now builds the whole second brain (`knowledge/`, `raw/`, `wiki/`, the
  block in `~/.claude/CLAUDE.md` with a backup) by running the memory-setup script; before, that needed a
  separate "set up memory" in Claude. The memory folder also gets a `CLAUDE.md`, so a chat opened in it runs the new
  `start-here` skill first.
- `start-here` skill: finds the projects you already work on (folders Claude Code has used, names only), writes
  `projects/index.md` and one line in `MEMORY.md`, reports what is connected, and creates new projects ("new project <name>").
- The setup page's last step shows the Claude app steps (Code tab, project folder, restart) before the Terminal ones.
- `test/second-brain.test.mjs`: a user with their own skills, settings, CLAUDE.md and MCP config presses Basics twice; nothing of theirs changes.

### Fixed

- On a Mac without Apple's developer tools, `/usr/bin/git` is a stub that opens an install window. Setup now counts it as missing and never runs it.

### Added earlier in this release

- Security checks for contributors: `npm run scan:skills` scans every shipped skill with NVIDIA SkillSpector
  (static, no model) and fails only on high-signal findings, with reviewed exceptions in
  `scripts/skill-scan-allowlist.json` and a pinned CI workflow; `test/memory-poisoning.test.mjs` pins how the
  hooks treat injected text, hidden characters and secrets, with the gaps as `todo` tests; `npm run
  promptfoo:eval` runs a local-Ollama prompt-injection eval (no paid calls). Nothing ships to users.
- Local voice: a new original optional skill `local-voice` and its own part in Advanced, "Local voice
  (Chatterbox)". Your assistant can speak, in any voice, free and fully on your Mac. On request it installs
  Chatterbox (Resemble AI, MIT, `chatterbox-tts==0.1.7`) into `~/.local/share/chatterbox/venv` with `uv`,
  with `setuptools<81` pinned for Perth's `pkg_resources` and `HF_HUB_DISABLE_XET=1` for the downloads. It
  adds a `shufi-say` command (text, `--lang`, `--voice ref.wav`, `-o`). Honest notes on the card: upstream
  is retired (August 2026), every file carries an inaudible Perth watermark, and it takes about 20 minutes
  (about 3.6 GB on a Mac). It only shows on an Apple Silicon Mac or with an NVIDIA card; other machines see
  "Not for this computer", and the server refuses to switch it on there. The page never starts the
  download. It switches the skill on, and shows the prompt and the command to copy. Hebrew is a separate
  opt-in step that names exactly what it fetches: the Dicta vowel-marking model (CC-BY-4.0), via the
  `dicta-onnx` wrapper, which has no licence file. Nothing of Chatterbox or Dicta is bundled. Voice cloning
  needs your own voice or the speaker's consent, and the microphone is never opened.
- Security: a new original optional skill `security-check`. Before you ship, merge or deploy (or when you ask
  "is my app secure?"), it reviews the diff or the whole app: secrets in the repo or the browser bundle, a login
  check on every API route, other users' data behind a changed id (IDOR), public storage buckets, SSRF, rate
  limits on login and AI routes, security headers, prompt injection into AI features, and `npm audit` /
  `pip-audit`. Each finding: file:line, the risk in plain words, the fix. Only your own apps, static review
  first, no traffic to a live site without your yes. It points to Claude Code's built-in `/security-review`
  for diffs and to the external Claude BugHunter (MIT, `elementalsouls` only) for deep checks.
- Setup page: a Security card in Recommended extras, `security-check` in the Coding goal bundle,
  and a Claude BugHunter card that only shows its install commands to copy (never run, in no bundle).
- Hook `ship-check` (UserPromptSubmit), OFF until you ask for it ("remind me before every deploy", or the
  same in Hebrew, creates `~/.shufi/security-check.on`; env `JARVIS_SECURITY_CHECK=1|0`).
  When on and you say you are about to ship ("deploy it", "merge the PR", "להעלות לאוויר"), it adds one line
  asking Claude to offer the check; once per session, never blocking, no network.
- Memory at session start stays under a 9,500-character budget (Claude Code replaces hook output over
  10,000 characters with a 2,000-character preview, so a large memory used to arrive as its first few lines
  and without the working rules). Over budget it is index-first: whole lines, User and Feedback first, then
  lines that name the current folder (Hebrew-aware), then Project and Reference, with a closing line that
  says how many were left out and where. Long working rules become a pointer line. `JARVIS_MEMORY_BUDGET`
  lowers the budget. Hebrew memory is measured in characters, not bytes, so it no longer drops to the
  index at half the text. Ideas from claude-mem, no code: see `docs/memory-budget.md`.
- Recommended extra: AnyDoc (Firecrawl, MIT), installed with `npm install -g @firecrawl/anydoc`. Turns Word,
  PowerPoint and Excel files into clean text on your computer. Its card warns in Hebrew and English that
  `--ocr hosted` uploads the whole file to Firecrawl. The same press switches on the new original skill
  `office-docs`, which runs `anydoc <file>` for .docx/.pptx/.xlsx. Added to the Research and Making content
  goal bundles. A `cli` tool can now carry `skills` (switched on once the program is installed), and any
  tool can carry a `warn` line shown on its card and detail. A tool that is already installed but whose skill
  is off shows its button, and the press only switches the skill on.
- Setup page: goal bundles above the tree on the Recommended extras step (Morning briefing, Research, Making
  content, Website design, Coding), defined in `setup/goal-bundles.json` from existing catalog ids. Each card
  says what you get, what is inside, the time, and whether a key or sign-in is needed. One press installs
  only what needs no key, no sign-in and no separate OK; the rest is listed with its reason and confirmed
  one by one.
- Recommended extra: Find Skills (Vercel, MIT), shown as a card with its install command
  (`npx skills add vercel-labs/skills --skill find-skills -g -y -a claude-code codex cursor`); not bundled.
- Setup page: three tiers (one-button basics, recommended extras as cards, advanced), "Step X of Y" with
  Back and Next on every step, plain copy, a key field with a Check button, and a real
  finish step that says how to open Claude Code.
- "Connect your apps" card (Composio plugin, MIT): installed only by its own press, never by an install-all
  button; it switches on the new optional skill `connect-app`.
- Part-by-part summary (brain, memory, skills, tools, connections → "N ready, M to set up, K broken") in
  `shufi doctor`, `agent.mjs layers` and the setup page.
- "Say this, and this happens" for every skill: on the setup cards, the finish step and the README
  (generated by `scripts/say-table.mjs`).
- Optional skill `charles-ux-animation` (Charles Liu, MIT, bundled with its LICENSE; off by default), listed under Design > Animation in the setup page.

### Changed

- Memory hardening. Memory text that reaches the model (session-start, the session-recall index, the recall
  worker's digest) loses invisible characters (Unicode tag characters, zero-width, bidi overrides; Hebrew
  LRM/RLM are kept) and fake harness tags (`</system-reminder>`, `<system>`, ...) are turned into text.
  `redact()` covers 11 more key shapes and keys split by a zero-width character. The memory check reports
  `secret_in_memory` (file:line and kind, never the value), and its report no longer repeats free text from a
  `check:` line. The recall worker fences the transcript digest as quoted data, and six capture skills
  (learn, done, research-notebook, wiki-article, memory-consolidation, recall) say that captured text is
  data, not instructions.
- `memory-setup` skill: its frontmatter description was not valid YAML (a quoted phrase followed by more text), so
  strict parsers, and the SkillSpector scan, read the skill as unnamed. Same triggers, now a plain description.
- English by default for everyone. The setup page no longer picks Hebrew from the browser language, and
  `shufi start` / `shufi doctor` / `install.sh` no longer read the OS locale (AppleLanguages, LANG). Hebrew
  only when asked: `shufi start --he` (also `doctor --he`, `install.sh --he`) or `SHUFI_LANG=he`, `?lang=he`
  on the page, or the page's language button, which the setup server now remembers in
  `~/.shufi/setup-lang` (each run gets a new port, so the browser's own storage could not).
  `memory-setup` also defaults to English (`--lang he` or `JARVIS_LANG`/`SHUFI_LANG=he` for Hebrew).
- One installer, `Install Shufi.command`, in English (Hebrew with `SHUFI_LANG=he`). The separate Hebrew
  double-click installer was dropped before release.
- Every bundled skill is English-first: Hebrew appears only as extra trigger phrases at the end of a
  description, never as a body table or a default instruction. `memory-setup` writes English files unless
  the user explicitly asks for Hebrew (it no longer picks Hebrew because the user wrote in Hebrew).
- README: English first; the Hebrew install note and the Hebrew "say -> what happens" table moved to a
  `עברית` section near the end (generated by `scripts/say-table.mjs`). Catalog and goal texts list English
  first; the `security-check` skill is English, with Hebrew only as extra trigger phrases.
- Setup page motion and touch pass, following `charles-ux-animation`: buttons scale to 0.97 while pressed;
  hover effects run only on real pointers; the primary button no longer moves under the cursor;
  `transition: all` replaced by named properties; one pair of easing curves; the side drawer is 280ms in and
  200ms out; the detail panel animates out; the progress seam animates with `clip-path` instead of `width`;
  the owl's pose swap no longer dips in opacity; the "new" pulse stops after three beats; the theme switch
  changes every colour at once; the toggle thumb moves with `translate`; a spinner keeps turning under
  reduced motion; targets are at least 40px (44px on touch); no more `/favicon.ico` 403 in the console.

## [0.7.0] - 2026-11-21

### Added

- **No Node.js needed.** `install.sh` (one line: `curl -fsSL https://raw.githubusercontent.com/ManceRayder42/shufi/master/install.sh | sh`)
  installs a `shufi` launcher in `~/.local/bin`. `shufi start` installs what is missing, in order: a
  private Node.js (the pinned official release from nodejs.org, checked against its
  `SHASUMS256.txt` and a hash pinned in the launcher, unpacked into `~/.shufi/runtime`; used only
  when the computer has no Node.js 18 or newer), Claude Code (Anthropic's installer) and the Shufi
  plugin (from a downloaded copy when git is missing), then opens the setup screen. Also
  `shufi doctor`, `shufi update`, `shufi host codex|cursor` and `shufi uninstall-runtime`. No sudo,
  nothing outside `~/.shufi` and `~/.local/bin`.
- `docs/onboarding.md`: the steps for an AI agent that is asked to "set up Shufi" from a pasted link.

### Changed

- Every command Shufi runs or registers goes through `bin/shufi-node`: the five plugin hooks, the
  Codex and Cursor hooks, `/shufi-setup`, the `setup-for-me`, `memory-setup`, `recall` and
  `playwright-cli` skills, and the commands in the plan output. It uses `node` on PATH when that is
  18 or newer, otherwise the private copy. With neither, a hook exits 0 and says `Run: shufi start`
  (a session never breaks); a command exits 1. `/shufi-setup` now needs `Bash(sh:*)` instead of `Bash(node:*)`.
- Codex and Cursor: the README no longer clones into `~/.shufi` (that folder now also holds the
  private Node.js); use `shufi host codex|cursor`, or clone into `~/.shufi/app`. Re-running
  `install-host` rewrites old `node ...` hook entries in place.
- `setup/server.mjs` no longer dies on a machine with no `open` or `xdg-open` (a headless Linux
  box): the failed browser launch was an unhandled error. The printed URL is the fallback.
- `setup/agent.mjs` waits for stdout to drain before exiting; on Node 18 and 20 a large `--json`
  print to a pipe was cut off at 64 KB.

- **Renamed from Jarvis OS to Shufi** (a felt owl; the name comes from the Hebrew for owl). The
  plugin is `shufi`, the repository is `ManceRayder42/shufi`, the slash command `/jarvis-setup` is
  now `/shufi-setup`, and the namespaced skill `/jarvis-os:done` is now `/shufi:done`. Hook
  messages start with `[shufi]` instead of `[jarvis-os]`. New icon and social preview.
- Nothing on disk moves: the memory folder (`~/jarvis-hub` by default), the pointer file
  `~/.jarvis-hub-path`, `<hub>/jarvis-config.json`, the `JARVIS_*` environment variables and the
  `com.jarvis.*` launchd labels keep their names, so an existing setup keeps working. The voice
  transcript cache moved to `~/.cache/shufi/` (it is only a cache; the old one can be deleted).

### Upgrading from `jarvis-os`

1. `claude plugin uninstall jarvis-os`
2. `claude plugin marketplace add ManceRayder42/shufi`
3. `claude plugin install shufi`

Restart Claude Code. Your hub and config stay as they are. GitHub redirects the old repository
URL, but update any clone or bookmark to `ManceRayder42/shufi`.

## [0.6.0]

### Added

- **Memory check** (`hooks/memory-check.mjs`, SessionStart). Once every 24 hours it looks through
  the hub for things that went stale, writes `<hub>/reports/memory-check-YYYY-MM-DD.md`, and
  prints one line: `[jarvis-os] memory check: N possibly-stale items -> <report> (ask me to fix them)`.
  Silent when nothing is found. It never edits memory and never calls a model. Checks:
  - paths in memory files that no longer exist (only unambiguous paths: absolute, `~/...` or a
    drive letter; a path on a line that says moved, gone, archived, הועבר or נמחק is listed under
    "Not counted", not reported);
  - `MEMORY.md` lines that link to a missing file, and memory files with no index line;
  - an optional `check:` line in a memory file's frontmatter, with a closed vocabulary:
    `exists <path>`, `absent <path>`, `grep <path> <text>`. Nothing else is ever run; an unknown
    verb is reported as such;
  - `patterns.md` records past their `review` date or missing `claim`, `evidence` or `review`.
  Stops scanning at about 150 ms and says "partial". Does nothing when no hub is set up. Off:
  `JARVIS_MEMORY_CHECK=0` or an empty file `<hub>/.memory-check.off`. Manual run:
  `node hooks/memory-check.mjs --force`.
- **Correction to rule in one step** (`hooks/correction-capture.mjs`, UserPromptSubmit). When a
  message sounds like a correction of Claude's behaviour, in Hebrew or English ("no, I said",
  "stop doing that", "don't ever", "לא, אמרתי", "תפסיק", "לא, אל תשנה", "שוב טעית"), one short
  instruction (214 bytes, about 60 to 80 tokens) is added to that turn: save a feedback rule in the
  hub now, bump `violations:` if the rule already exists, and answer with one line ending
  "(say 'undo' to remove)". The only step for the user is the correction already typed.
  Precision rules, tuned on a replay of 1760 real prompts (35% of fires were real corrections
  before, 100% on that sample after): "I told/asked you" and "אמרתי לך / ביקשתי ממך" count only
  when the clause starts there ("the folder that I asked you to" and "הפירוט שביקשתי ממך" are
  references); a plain negative imperative ("אל תשנה כלום", "stop opening tabs") is an instruction
  and fires only next to a marker (לא, שוב, כבר, again, please, "I repeat"); text inside
  `<pasted_content>` is never read; always/never/תמיד/אף פעם need a directive in a message of at
  most 200 characters. Hebrew prefix letters (ו ה ב כ ל מ ש) are stripped only
  when what is left is a whole term (אמרתי and ביקשתי take only ו). Telegram `<channel>` prompts are unwrapped; other `<` prompts
  and slash commands are skipped. At most once per 4 prompts per session. Fails open. Off:
  `JARVIS_CORRECTION_CAPTURE=0` or an empty file `<hub>/.correction-capture.off`. Tune:
  `JARVIS_CORRECTION_COOLDOWN=<prompts>`.
- **`violations:` on records.** Feedback rules in the memory template carry `violations: 0`;
  `patterns.md` records may carry `- violations: N`. It counts corrections AFTER the rule was in
  place, separate from `count`. An accepted action flips `status` to `applied`.
  `skills/memory-consolidation/references/record-format.md` is the format.
- `working-rules.md` (new hubs) gains three lines on stale facts: check before you trust, fix with a
  dated note, one rule per correction. About 120 to 150 tokens per session.
- `test/memory-core.test.mjs` (27 tests, every hook run as a subprocess in a fake HOME) and
  `test/fresh-install.sh` (no hub, empty hub, hub from `setup`, seeded hub). Correction fixtures,
  Hebrew and English, in `test/fixtures/correction-fixtures.json`.

- **`memory-setup` skill** (`skills/memory-setup/`). "Set up memory" / "תגדיר זיכרון" builds the whole
  memory system for a fresh user with one script (`scripts/memory-setup.mjs`, Node stdlib only):
  a marked block `<!-- shufi-memory:begin v1 -->` in the user-level `CLAUDE.md` (about 450 bytes,
  about 110 tokens per session, pointer lines "MUST read ... before ..."), `<hub>/knowledge/`
  (README, index, `memory-conventions.md`), `<hub>/raw/` and `<hub>/wiki/` with READMEs and a wiki
  index, the memory index seeded from `memory-template/` for a hub with no `MEMORY.md`. Detects
  `qmd` and prints the optional index command (installs nothing). Verifies that the memory-check and
  correction-capture hooks are wired, runs the checker once read-only, and prints the kill switches.
  Zero config (works with no env and an empty home), idempotent (a second run prints "Nothing to do"
  and changes no file), never overwrites a user file (existing files are reported as "exists, left as
  is"; an existing `CLAUDE.md` keeps every byte outside the block and is backed up once as
  `CLAUDE.md.shufi-bak`), `--dry-run` writes nothing, `--lang he|en`. Tests: `test/memory-setup.test.mjs`
  (21) and section 5 of `test/fresh-install.sh`.

### Known limits

- `memory-setup` ships in `skills/` and is on by default, but it is not listed in `setup/skills-catalog.json`
  (`setup/` is untouched in this change), so the setup page does not show it and the "21 skills" badge
  does not count it.
- The two hooks are registered for Claude Code only. Codex and Cursor still get the memory load; the
  checker and the correction hook need a host adapter entry (`setup/` is untouched in this change).
- Hubs created before this change keep their `working-rules.md` (nothing already there is
  overwritten). The checker and the correction hook work without it.

## [0.5.0]

### Added

- **Animation branch under Design, and Modern Web Guidance, on the Skills step.** Six
  recommended animation installs (GSAP, Motion, motion design principles, Rive,
  Three.js, Impeccable animate) and Google Chrome's Modern Web Guidance (Design
  group), each with its upstream install command to copy. Animation is a
  sub-branch of Design: new optional `subgroup` field on a catalog row, drawn
  as an indented branch under its category. New optional
  `install` array in `setup/skills-catalog.json`: such rows have no switch and
  are never enabled or toggled by the server.
- **Codex CLI and Cursor.** `node setup/agent.mjs install-host codex|cursor`
  connects either host to the same memory folder, skills and tool list:
  - Codex: a `SessionStart` hook (matcher `startup|resume|clear`) in
    `~/.codex/hooks.json`, a managed block in `~/.codex/AGENTS.md` (or a
    non-empty `AGENTS.override.md`), `[mcp_servers.*]` tables (stdio servers
    get `startup_timeout_sec = 60` and `npx -y`) in `~/.codex/config.toml`, skills linked into `~/.agents/skills/`.
  - Cursor: a `sessionStart` hook in `~/.cursor/hooks.json`, `mcpServers`
    entries in `~/.cursor/mcp.json`, skills copied to `~/.cursor/skills/`,
    optional per-project `.cursor/rules/jarvis-hub.mdc`, and
    `--print-user-rule` for Cursor's User Rules (`~/.cursor/rules` is only
    partly supported by Cursor, so install-host does not write there).
  Idempotent, backs up every file it edits, never overwrites user content,
  `uninstall-host` reverses it, `host-status` reports it, `--dry-run` previews.
  Per-host mechanism, doc links and the gaps are in `docs/details.md`.
- `hooks/session-start.mjs --host codex|cursor` (plain text / Cursor JSON).
  Without the flag the output is byte-for-byte what it was.
- `--host codex|cursor` on `setup`, `status`, `plan` and `connect`: Claude Code
  is no longer a required check, and `connect` adds the server to that host.
- `test/hosts.test.mjs` (`node --test test/`): every adapter against a fake
  HOME, including idempotency, user-content preservation and uninstall.
- Plugin icon (`assets/jarvis-os.jpg`), version in `marketplace.json`, and the
  one-step install line in the README.

### Fixed

- Six vendored `SKILL.md` files (`defuddle`, `qmd`, and four Obsidian skills)
  started with an HTML licence comment before the frontmatter, so
  `claude plugin validate` reported "no frontmatter" and strict parsers could
  skip them. The notice now sits below the frontmatter. Text unchanged.

### Known limits (Codex and Cursor)

- Not run against real Codex or Cursor builds by the author. To verify on a
  real install: Codex: `install-host codex`, start `codex`, run `/hooks`,
  trust the hook, start a new session and ask what is in your memory.
  Cursor: `install-host cursor`, restart Cursor, check Settings, MCP and the
  skills list, add the User Rule.
- Cursor documents `sessionStart` as fire-and-forget and gives no CLI
  guarantee. The Agents Window drops its `additional_context` (known Cursor
  issue); one unconfirmed report says CLI 2026.11.05 ignores
  `~/.cursor/hooks.json`. The User Rule (or `--project` rule) is the reliable
  path; for the CLI the documented sources are `.cursor/rules` or a
  project-root `AGENTS.md`. Cursor CLI also needs MCP approval
  (`agent mcp enable <id>` or `--approve-mcps`).

## [0.4.0]

### Changed

- **`CONTEXT.md` stays small.** `## Active Projects` is now an index: one
  status line per project (360 characters at most). Each project's history
  goes to `<hub>/projects/<name>.md`, newest first. `/done` and memory
  consolidation replace the status line and append to the history file; they
  never add a second line for a project. Without this the file only grows,
  and every session pays to load it.
- `update-context.py` has a project mode:
  `--project NAME --status TEXT [--history TEXT|-]`. It is idempotent, moves
  stray duplicate lines into the history file instead of dropping them, and
  writes atomically. The session-line mode is unchanged.
- Resolved or stale Open Threads are moved verbatim to
  `<hub>/archive/open-threads-archived-YYYY-MM-DD.md`, with a reason. When in
  doubt, a thread stays.
- Context7 is no longer connected by default. It stays available in the Tools step.
- The README is shorter and leads with "set me up"; reference material moved to `docs/details.md`.
- The setup page header shows the Jarvis OS logo.

### Added

- `skills/memory-consolidation/scripts/split-context.py`: one-time migration
  for an existing hub with a long Active Projects section. Dry run by default;
  `--apply` backs up `CONTEXT.md` to `archive/` first and moves every original
  entry verbatim. Re-running it changes nothing.
- **`recall` (optional, experimental, off by default).** A `SessionEnd` hook
  starts a detached worker that writes a session note to
  `<hub>/staging/session-notes/` with one `claude -p` call; a `SessionStart`
  hook lists the last six sessions; the skill searches notes and transcripts.
  Both hooks do nothing unless you opt in (`<hub>/.session-recall` or
  `JARVIS_SESSION_RECALL=1`; `JARVIS_SESSION_RECALL=0` always wins). Notes go
  to staging only, so you review them before trusting them. Known limits:
  `SessionEnd` is not verified when a Claude Desktop window closes, the
  worker needs a valid `claude` login, and secret redaction is regex-only.

## [0.3.1]

### Added

- **Agents can do the setup.** `setup/agent.mjs` runs every step of the setup
  page from the terminal (`plan`, `setup`, `enable`, `install`, `connect`,
  `status`, `--json` everywhere) by driving the same local server the page
  uses, so both paths behave identically. `plan` marks each remaining step
  `agent`, `ask` (installs software — get a yes first) or `person` (keys,
  sign-ins), with an absolute command for each.
- `setup-for-me` skill (default on): say "set me up" and Claude does it,
  asking once for the batch of installs and handing back only the human steps.
- `AGENTS.md`: the same contract for any agent.
- Keys stay out of agents' hands: `connect` reads a key from a hidden prompt,
  or from the clipboard with `--from-clipboard` (for Claude Code's `!`
  prefix), never from an argument, and never prints it.
- The "not set up yet" session note now suggests letting Claude do it.

### Fixed

- `knowledge-pack` and `preflight` lived in `skills/`, which Claude Code always
  loads, so switching them off did nothing. They are in `optional-skills/` now.

## [0.3.0]

### Changed

- The setup page is rebuilt around one idea: a numbered checklist on the left,
  the open step on the right, and one obvious action per step. It opens on the
  first step that still needs you, shows progress across the essential steps,
  and every step says in one line what it is for. The hold-to-start emblem,
  the HUD dock and the inlined video backdrop are gone (the page dropped from
  ~347 KB to ~46 KB).
- Background is the moving knowledge graph from the ChatGP project: drifting
  sky-blue dots joined by faint lines, one static frame under reduced motion,
  paused while the tab is hidden.
- Catalog links point at `master`, the repo's real default branch.

### Added

- **Tools step** (`setup/tools-catalog.json`): eleven programs and
  connections — Context7, Playwright, GitHub CLI, git, qmd, defuddle,
  NotebookLM, ffmpeg, Obsidian, Supabase, Vercel — each detected live and
  installable or connectable with one press. MCP servers are added at user
  scope with `claude mcp add`; a key, when one is needed, is never logged or
  echoed back. "Create my memory" also connects the free, keyless defaults.
- **Profiles** (`setup/profile.json`): title, step order and closing text come
  from a profile, so a team edition is a different profile plus a few catalog
  entries, not a fork of the page. A `workspace` step renders team tools
  (shared MCP, private repos) when a profile asks for it.
- **Working rules** (`memory-template/working-rules.md`), loaded into every
  session: deliverable contract with a mandatory "what I did not check",
  reviewer rubrics, split by provable unit, model/effort routing,
  propose-only first week for new automations, retrieval order. Seeded into
  existing hubs on the next setup run without touching anything already there.
- Skills: `council` (default on), `knowledge-pack`, `preflight`, and the
  optional `release-watch`.

## [0.2.5]

### Changed

- Starting the install is a deliberate hold, not a click. Press and hold the
  emblem (or the button) and the ring fills; let go early and it retreats.
  Two accidental clicks during testing each ran a real install on the tester's
  own machine, which is exactly the mistake a one-click primary action invites.
- Backdrop is deep space rather than a lit floor: an almost-still plate and a
  locked-off loop where only the haze drifts, so nothing behind the interface
  moves enough to pull the eye.
- More air throughout — larger display type, a smaller and quieter dock.

## [0.2.4]

### Changed

- Redesigned around calm instead of density: the decorative HUD frame is gone,
  the emblem stands alone in the middle on a lit stage, and the six sectors sit
  in a dock along the bottom — one row, one word each, live state on the tile,
  and the reason to open it on the line above.
- Backdrop regenerated to suit that layout: an empty dark stage with a single
  pool of cool light, and a locked-off loop where only dust drifts. The previous
  loop breathed in and out, which read as the page scaling up and down.

## [0.2.3]

### Fixed

- Hovering the emblem painted a black box behind it. `mix-blend-mode: screen`
  composites against the nearest stacking context, and the hover transform
  created one — so the artwork stopped blending with the page and rendered its
  own black ground. The hover response is now a separate glow layer; nothing
  isolates the blended element.

### Changed

- The six sectors are real buttons, not a list at the edge: larger, with an
  icon block, and a line under each saying what it gives you and why you'd
  open it, plus its live state.

## [0.2.2]

### Changed

- The setup console fills the screen instead of floating in the middle of it:
  a status strip top and bottom, two rails of live readouts at the edges, and
  the emblem as the core. The ground is near-black so the emblem composites
  cleanly — the visible disc around it is gone.
- Backdrop is a generated blue HUD frame, still and moving, both inlined; the
  loop is deliberately near-static so it reads as depth rather than motion.
- "What is this?" is now a diagram of the actual problem — sessions that start
  empty versus sessions that read one memory folder — plus three one-line
  facts, instead of two paragraphs nobody reads.

## [0.2.1]

### Fixed

- git is no longer treated as required, the plugin no longer assumes macOS,
  and the setup page's hover hint no longer renders underneath a node. See the
  commit for detail.

## [0.2.0]

### Added

- **Telegram bridge (`bridge/`), opt-in.** Turns a `claude` session into a
  phone-reachable assistant: `telegram-bridge.sh` (tmux-hosted session,
  single-owner token guard), `telegram-watchdog.sh` (health — not just
  liveness — checker with a rival-poller reclaim and deaf-bridge recovery
  ladder), `jarvisctl` (`new/restart/model/effort/compact/context/status`),
  `tg-send.sh` (plain Bot API sendMessage, no MCP dependency),
  `telegram-set-commands.sh` (chat-scoped slash menu), launchd `.plist.tmpl`
  templates, `CLAUDE.bridge.md` (the block a hub's `CLAUDE.md` needs to route
  bridge commands), and `bridge/README.md` covering install, uninstall, and
  every tunable.
- **Voice (`optional-skills/voice/`), opt-in.** `tts-file.sh` (ElevenLabs → ogg/opus, default
  voice is ElevenLabs' public premade "George"), `say-voice.sh` (→ Telegram
  `sendVoice`), and `transcribe.sh` (ElevenLabs Scribe first, falling back to
  local `mlx-whisper` via `uv` on Apple Silicon — no manual model download).
- **`/done` now versions a fresh hub automatically.** `commit-hub.sh` used to
  exit silently (`nothing:hub`) forever if the hub wasn't already a git repo.
  It now runs `git init` the first time there's something real to commit, and
  reports a clear, actionable error if git identity (`user.name`/`user.email`)
  was never configured, instead of surfacing git's raw "Author identity
  unknown" failure.
- **One-time placeholder cleanup in `commit-hub.sh`.** The first time a
  session has real content to commit, the seeded `example-*.md` placeholders
  from `memory-template/` (and their index lines in `MEMORY.md`) are removed
  automatically, narrowly guarded so a file you've genuinely repurposed under
  the same name is never touched.
- **Four new skills:** `eli5` and `playwright-cli` (both Or's own work, ship
  default-on and default-off respectively — see below), and `obsidian-markdown`
  / `obsidian-bases` / `json-canvas` (vendored MIT from `kepano/obsidian-skills`,
  the same upstream `defuddle` comes from).
- **A real optional-skills gating mechanism** (`optional-skills/` +
  `setup/skills-materializer.mjs`), because a config flag alone can't hide a
  skill from Claude Code — it loads every directory under `skills/`
  regardless. `playwright-cli`, `obsidian-markdown`, `obsidian-bases`, and
  `json-canvas` ship under `optional-skills/<id>/` and are symlinked into
  `skills/<id>` only when enabled (setup page toggle, or
  `node setup/skills-materializer.mjs enable <id>` from a terminal) — falls
  back to a real copy on a filesystem that refuses symlinks. Verified against
  the actual Claude Code plugin/skill loader (2.1.261): a symlinked skill
  directory is discovered exactly like a real one, both via `--plugin-dir`
  and inside an already-installed plugin's cache directory.
- `CHANGELOG.md` (this file).

- **A setup page built as one screen instead of a form.** The plugin's emblem
  is the interface: it reports state, and pressing it runs the whole install.
  Six things orbit it — your Mac, memory, abilities, notes, phone, voice —
  each one word and a status dot, opening on click. 29 words visible on first
  paint, no scrolling, and no field to fill in on the default path. Written
  for someone who has never heard of git: no jargon on screen, every technical
  term available behind a disclosure. Zero network requests — the emblem and
  the moving backdrop are inlined.
- **`POST /api/setup-all`** — the entire install behind one press: creates and
  seeds the memory folder, starts its history, sets an author on that folder,
  finds Obsidian, switches on the default skills, and re-checks the machine.
  Every step is idempotent and reported separately, so one failure never
  aborts the rest.
- **`POST /api/install-tool`** — installs bun, tmux, ffmpeg or Obsidian through
  Homebrew on an explicit click, from a fixed allowlist; falls back to a
  copyable command when Homebrew is absent.
- **`POST /api/telegram-token`** — stores a bot token where the official
  Telegram plugin reads it (`~/.claude/channels/telegram/.env`, mode 600).
  Telling a non-technical user to run `/telegram:configure` in a terminal was
  a wall; the token is one line in one file. Pairing still belongs to
  `/telegram:access`, and this never touches `access.json`.

### Changed

- **git is no longer required.** The memory is a folder of plain text files
  and works without it; git only adds a history, and only `/done` uses it.
  Preflight marks it optional, and the one-press setup skips the history step
  with a note instead of failing when git is absent.
- **Not macOS-only.** Package suggestions, the one-click installer, browser
  opening and Obsidian detection now resolve per platform (Homebrew on macOS,
  winget on Windows, apt/dnf shown as a copyable line on Linux because a web
  page must never invoke `sudo` on someone's behalf). The Telegram bridge's
  launchd files remain macOS-specific and are labelled as such.

- **`setup/server.mjs`/`setup/page.html`** (a parallel pass over this same
  release): a 180s first-heartbeat grace period before the normal 15s idle
  timeout applies (the agent-to-human round trip of printing a URL and
  waiting for a browser tab routinely exceeds 15s); an Obsidian vault symlink
  (`<vault>/Jarvis` → the hub) so `obsidian_vault` actually does something;
  an "Auto-ELI5" toggle that writes/removes a `rules/auto-eli5.md` feedback
  rule and its `MEMORY.md` index line; a `/api/preflight` check (git, git
  identity, the `claude` CLI version, bun/tmux/ffmpeg) surfaced with exact
  fix commands instead of failing silently later; one-click `/api/git-init`
  and `/api/telegram-install` endpoints; and a `/api/telegram-status`
  read-only view of pairing state so setup can walk a user through pairing
  without a terminal. `ELEVENLABS_API_KEY` joined `FAL_KEY` in the secrets
  the setup page will write to `<hub>/.env`; `TELEGRAM_BOT_TOKEN` was
  deliberately removed from that list — the real Telegram bridge reads its
  token from `~/.claude/channels/telegram/.env` via `telegram:configure`,
  and a second copy in `<hub>/.env` would just be an unread, driftable
  duplicate.
- `skills/memory-consolidation/references/scheduling.md`'s launchd plist
  template now logs to `~/Library/Logs/` instead of `/tmp` (which macOS
  clears) and resolves the plugin's script path via a `__CLAUDE_PLUGIN_ROOT__`
  placeholder instead of a hand-edited `/path/to/jarvis-plugin` string. The
  Linux/cron snippet got the same placeholder treatment.
- README/SECURITY.md's "no daemon" claim is now scoped correctly: no daemon
  **by default** (the setup server still isn't one). The Telegram bridge and
  the memory-consolidation scheduler *are* real background processes once you
  opt into them — both docs now say so plainly, with install/uninstall
  instructions, instead of leaving the earlier absolute claim technically
  wrong the moment either is installed.

### Fixed

- Deleted stray untracked `skills/*/scripts/__pycache__/*.pyc` files (already
  gitignored, but shouldn't have been generated into a distributed skill
  directory to begin with).

[0.2.0]: https://github.com/ManceRayder42/shufi/compare/v0.1.0...HEAD

## [0.1.0]

Initial public release: memory hub, `SessionStart` hook, `/jarvis-setup`, and
the first set of vendored/ported skills.
