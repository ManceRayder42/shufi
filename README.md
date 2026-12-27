<p align="center">
  <img src="assets/shufi.jpg" alt="Shufi, the felt owl" width="200">
</p>

<h1 align="center">Shufi</h1>

<p align="center">
  <b>Claude Code forgets you between conversations. This fixes that.</b><br>
  A memory that follows you into any project, plus skills that keep it up to date on their own.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-green.svg"></a>
  <img alt="21 skills" src="https://img.shields.io/badge/skills-21-blue.svg">
  <img alt="API keys required: 0" src="https://img.shields.io/badge/API%20keys%20required-0-brightgreen.svg">
  <img alt="Telemetry: none" src="https://img.shields.io/badge/telemetry-none-lightgrey.svg">
  <a href="https://github.com/ManceRayder42/shufi/stargazers"><img alt="Stars" src="https://img.shields.io/github/stars/ManceRayder42/shufi?style=flat"></a>
</p>

> **Upgrading from the plugin's old id?** The three commands are in [CHANGELOG.md](CHANGELOG.md) under Unreleased.
> Your existing memory folder and config stay as they are; nothing to migrate.

## Quick start

Shufi costs nothing and needs no API key. Its setup runs through Claude Code, and **Claude Code needs
you to sign in with a Claude Pro or Max subscription**; that is Anthropic's rule, not Shufi's. Setup
walks you through the sign-in. You do not need to install Node.js: Shufi brings its own when the
computer has none.

**On a Mac, easiest: two clicks, no typing.**

1. Download the ZIP: [github.com/ManceRayder42/shufi](https://github.com/ManceRayder42/shufi) > green **Code** button > **Download ZIP**, then double-click the ZIP to unpack it.
2. Open the unpacked folder and double-click **`Install Shufi.command`**.

That is the whole install: two clicks. A Terminal window opens, says in a few lines what will happen, and
asks for your yes (one window, one button) before it installs anything. It then installs Shufi, builds its memory
**inside the folder you already work in** (or in a new folder named **Jarvis** when there is no clear one), connects the free helper tools,
opens the folder and tells you what to do next in one sentence. If Claude Code is not signed in, a sign-in page
opens once. If Chrome with the Claude in Chrome extension is already there, the same yes window also says it
will create a Telegram bot for you (see Telegram below). Everything is in
English; the yes window has a Hebrew button, and the Terminal prompt accepts `h`, to do all of it in Hebrew
(also `SHUFI_LANG=he`, see the Hebrew section at the bottom). The setup page, where you pick skills and tools
one by one, is still there any time with `shufi start`.

If macOS says the file "cannot be opened" because it is from an unidentified developer: on recent
macOS open **System Settings > Privacy & Security**, scroll down, click **Open Anyway** next to the
message about `Install Shufi.command`, and double-click the file again. On older macOS, right-click
the file, choose **Open**, then **Open** again. (Download the ZIP rather than the single file: a lone
downloaded file loses the permission that makes the double-click work.)

**On Windows: one line in PowerShell** (not in WSL; see [Windows](#windows) below).

1. Press the Windows key, type `PowerShell`, press Enter.
2. Paste this line and press Enter:

```powershell
irm https://raw.githubusercontent.com/ManceRayder42/shufi/master/install.ps1 | iex
```

Or download the ZIP and double-click **`Install Shufi.cmd`**: it runs the same installer.

**Or let Claude do it, from the Claude app, no terminal.** In the Claude app open **Code**, pick any folder, and
paste the line below. Claude runs the steps itself. Shufi uses the app's own Claude Code, so no separate Claude Code
command-line tool is installed (on Windows it only adds Git for Windows, after asking). Any Claude Code session works too:

```
Set up Shufi for me: follow https://github.com/ManceRayder42/shufi/blob/master/docs/onboarding.md step by step.
```

**Or paste one line in a terminal** (macOS or Linux):

```bash
curl -fsSL https://raw.githubusercontent.com/ManceRayder42/shufi/master/install.sh | sh
```

It puts a small `shufi` launcher in `~/.local/bin`, then runs `~/.local/bin/shufi start`, which installs
whatever is missing and opens the setup screen in your browser: a small helper program (about 60 MB, a
private copy in `~/.shufi`, checked against its published checksum, only if you have none), Claude Code
(Anthropic's own installer; it asks you first) and the Shufi plugin. No sudo, no Homebrew. If Claude
Code is not signed in, Shufi explains and opens the sign-in for you, then carries on by itself. Run
`~/.local/bin/shufi start` any time to reopen the setup screen (a new terminal window finds plain
`shufi`). `shufi doctor` checks that everything is in place, and `shufi doctor --fix` repairs what is
missing. Messages and the setup page are in English; add `--he` (`shufi start --he`) or set
`SHUFI_LANG=he` for Hebrew. The page also has a language button, and it remembers your choice.

When the page is done, start a new chat in Claude Code. Rather skip the page? Start a new chat and say
"set me up": Claude creates your memory folder, turns on the default skills and connects the free
tools. It asks once before installing any software, and leaves you only what needs a person: a key
or a sign-in.

**Already have Claude Code and Node.js, and prefer to install the plugin yourself?** Run:

```bash
claude plugin marketplace add ManceRayder42/shufi
claude plugin install shufi
```

One step on Claude Code 2.1.275 or later: `/plugin install shufi --marketplace ManceRayder42/shufi`.
Start a new chat and say "set me up", or type `/shufi-setup` for the checklist page. (Without
Node.js the hooks do nothing and tell you to run `shufi start`; they never break a session.)

<p align="center">
  <img src="assets/setup.png" alt="The /shufi-setup page: Shufi the owl on the left, the skills tree with a branch per topic on the right" width="760">
</p>

## After the install: using it in the Claude app

Shufi lives in your Claude configuration folder, and the Claude app (the **Code** tab) and Claude Code
in Terminal read the same one, so there is nothing to install twice.

1. Open the Claude app and click the **Code** tab at the top.
2. Open the folder you always work in. The installer tries to open it for you (`claude --desktop`), or shows it
   in Finder. Any folder works: the memory loads everywhere. New to Claude? Open the **Jarvis** folder it made.
3. Start a new chat and say hello. A chat that was open during setup may miss parts of it, so use a new one. If
   Shufi does not show up there, quit the app completely (`⌘Q`) and open it again. The first chat there finds the projects you
   already have, builds an index of them, and tells you in a few lines what is connected.
4. Say "new project <name>" any time to make a folder for a new project in there.
5. At the end of a chat, say "done". That is how it remembers.

**Already have a work folder, or a memory?** Shufi looks at the folders Claude Code has worked in. When one of them
clearly holds your work, the memory goes inside it as `memory/`, and your other files there are not touched. Memory
that Claude already built for your projects stays where it is and keeps working; Shufi links it from its index
(`existing-memory.md`) and does not copy or move it. A [Graphify](https://github.com/Graphify-Labs/graphify) map
(`graphify-out/`) is linked the same way and keeps working: it maps your files, Shufi remembers what was decided. If the folder already has a `memory/MEMORY.md` of its own, Shufi
builds on it: it adds files and index lines and keeps every line of yours. The exception is a memory that is part of
your git project: that one is only linked, and Shufi keeps its own in `shufi-memory/`. In a git project, Shufi's
folder is kept out with a line in the local `.git/info/exclude`. When there is no clear answer, or the folder is a clone of an online
repository, it uses `~/Jarvis`. To choose: `--hub <folder>` or the folder field on the setup page.

What the second brain is: one folder of plain text files, no Obsidian needed. `MEMORY.md` is the index Claude
reads at the start of every chat; `raw/` is an inbox for anything unsorted, `wiki/` holds short articles you
keep, `knowledge/` holds subject reference packs, `projects/` lists your projects. The installer builds all of
it (the setup page's Basics button does the same); running it again changes nothing. A computer that already has
the older `~/jarvis-hub` keeps using it.

**Already use Claude with your own skills, settings and CLAUDE.md?** Shufi is added next to them:

- It installs as a plugin through Claude Code's own plugin commands. Your skills, `settings.json` keys,
  permissions, hooks and MCP servers stay as they are, and Shufi's skills are separate files in the plugin.
- Your `~/.claude/CLAUDE.md` is only ever touched between two marker lines (`shufi-memory:begin` and
  `shufi-memory:end`); a copy of the file as it was is kept next to it as `CLAUDE.md.shufi-bak`.
- Running the installer or setup again is safe: the second run says "Nothing to do".
- Claude Code names a plugin's skills with the plugin name in front, so Shufi's is `/shufi:done`. If you
  already have a skill called `done`, keep using yours by that name. Saying "done" in plain words may pick
  either one. (This follows Claude Code's plugin naming; it has not been run here with a clashing skill.)
- To remove it: `claude plugin uninstall shufi`, and delete the block between the two marker lines.

<a id="windows"></a>**Windows:** install from PowerShell with `install.ps1` (above), not from WSL. The Claude app on Windows
runs Claude Code on Windows itself, so a plugin installed inside WSL (a Linux home of its own) never loads there.
`install.ps1` installs, skipping what is already there:

- **Git for Windows**, with winget (it asks first). Claude Code runs plugin hooks in Git Bash when Git for Windows is
  installed, and in PowerShell when it is not; Shufi's hooks are shell scripts, so without it the memory never loads.
- **Claude Code**, with Anthropic's official Windows installer (it asks first), then the sign-in.
- **The `shufi` launcher**, run in Git Bash: a private Node.js (`node-v26.13.1-win-x64.zip` or `win-arm64.zip`,
  SHA-256 checked against nodejs.org and the value pinned in `bin/shufi`) when none is found, the plugin, then the
  setup page in your browser.

Already ran the installer inside WSL? Run `install.ps1` in PowerShell; the WSL copy does not get in the way.
If you already wrote notes in the Jarvis folder inside WSL, copy them across first: in File Explorer open
`\\wsl$`, then your Linux (for example `Ubuntu`) > `home` > your name > `Jarvis`, and copy that folder to your
Windows user folder (`C:\Users\<you>`). To also remove the WSL copy, in the WSL window run
`claude plugin uninstall shufi` and `rm -rf ~/.shufi`. In the Claude app, make sure Claude Code runs on Windows,
not in WSL. `shufi start` and `install.sh` now stop inside WSL and print the PowerShell line;
`SHUFI_ALLOW_WSL=1` lets them go on (and is remembered), for people who run Claude Code in a WSL terminal on purpose.

After the install `shufi start`, `shufi doctor` and `shufi update` work in PowerShell and CMD (`shufi.cmd` runs the
launcher in Git Bash). Not on Windows: the phone link (Telegram runs as a macOS LaunchAgent) and the nightly
memory consolidation schedule. Checked on a Windows runner (GitHub Actions, `.github/workflows/windows.yml`):
`install.ps1` under Windows PowerShell 5.1 with Anthropic's installer, the launcher in Git Bash, the private
Node.js download, the plugin installed from GitHub, all six plugin hooks from a folder name with a space and
Hebrew, the second brain, the setup page, and a signed-out stop. Not checked there: installing Git for Windows
with winget (the runner already has Git), a real sign-in, a session in the Claude app, and Windows on ARM.

**Telegram in the double-click install (Mac):** when Chrome and the Claude in Chrome extension are already installed,
the yes window adds "It also creates a Telegram bot for you, using your Chrome", and the same yes does it: Shufi
downloads its own copy of `bun` (below), makes the bot, and opens the setup page on the phone step. If Telegram Web
in your Chrome is not signed in, Shufi opens it once and waits about 6 minutes (4 tries, each a short Claude run) while you sign in (QR code), then
carries on by itself. The last step is yours: send `/start` to the bot and press "Yes, that is my code" on the page.
Without Chrome or the extension nothing about Telegram is shown, and if anything goes wrong the install still
finishes and the setup page keeps the "Make my bot" button for later.

**`bun`:** the Telegram plugin runs on it. `shufi bun` (and the install above) downloads the pinned official release
(`bun-v1.4.5`, from github.com/oven-sh/bun/releases), checks its SHA-256 against the release's `SHASUMS256.txt` and
against the value built into the launcher, and unpacks it into `~/.shufi/bun`. No sudo, no Homebrew, nothing piped
into a shell. Licence notes: `NOTICE.md`.

**Telegram by hand (optional, on a Mac):** run `shufi start`, open the "phone" step and press "Make my bot" (or run
`shufi telegram`): Claude drives @BotFather in your own signed-in Chrome, makes the bot, checks the key with Telegram and
saves it (mode 0600, never shown), and turns the phone link on. It needs Chrome with the Claude in Chrome extension and
you signed in to Telegram Web once; BotFather allows about 3 new bots a day. Claude sees the new key while it does this.
If any of that is missing you get the plain by-hand steps (open BotFather, send `/newbot`, paste the token) and then
"Turn on". That installs a login item (`ai.shufi.phone`) that keeps one Claude session listening
in the background, so no Terminal window has to stay open, and it starts again after a restart. Then send `/start`
to your bot: the page shows the code, you check that it is the same one the bot sent you in Telegram, and press
"Yes, that is my code". Pairing is never approved from a chat message. "Turn off" removes it. Needs `bun`, which the
step installs (see above). Telegram lets only one program listen to a bot, so turn it on on one computer only.

## Works with Claude Code, Codex and Cursor

Same memory folder, same skills, same tools. Claude Code is the full experience;
Codex and Cursor get the same three things through their own config files, with
the gaps listed in [details](docs/details.md#codex-and-cursor).

| | Install |
|---|---|
| **Claude Code** | the prompt or the one line above |
| **Codex CLI** | `shufi host codex`, then run `/hooks` once inside Codex and trust the hook |
| **Cursor** | `shufi host cursor`, then `shufi host cursor --print-user-rule` and paste the output into Customize > Rules (older builds: Cursor Settings > Rules > User Rules) |

`shufi` comes from the one-line install above. `shufi host` keeps its copy of Shufi in
`~/.shufi/app`, so it needs neither git nor Node.js. It backs up any file it edits and never
overwrites yours. Undo: `shufi host codex --uninstall` (or `cursor`).

## What you actually get

Claude Code normally starts every conversation from nothing — it doesn't
remember what you told it yesterday, or in a different project folder. This
plugin gives it a **memory** (technically a "hub": just one folder on your
computer, created for you during setup, that Claude reads at the start of
every conversation no matter which project you're in).

On top of that memory, it adds a set of **skills** — extra abilities Claude
picks up automatically when they're relevant. A few examples: closing out a
work session properly so nothing is forgotten, researching a topic with
citations, or turning a long explanation into a simple visual page instead of
a wall of text. [The full list](docs/details.md#the-full-skill-list) is in the details.

## Say this, and this happens

You never need a command. Talk to Claude the way you would to a person; these are examples of
what each skill listens for. Optional ones are switched on in the setup screen (`shufi start`).

<!-- say-table:start -->
| Say | What happens | Skill |
|---|---|---|
| "Design a landing page for my business" | You get live directions to click through and choose from | `shufi-design` |
| "We're done for today (/done)" | The session is saved, so tomorrow you pick up where you stopped | `done` |
| "Set me up" | The setup is done for you; you only handle sign-ins and keys | `setup-for-me` |
| "Run memory consolidation" | The important bits of recent chats become lasting memory | `memory-consolidation` |
| "Write a wiki article about this project" | What we figured out is saved as a short note | `wiki-article` |
| "Grill me on this plan" | You get one question after another until the plan holds up | `grill-me` |
| "What I learned today from the book: ..." | Your takeaways are saved to your learning archive | `learn` |
| "Explain it like I'm 5: how does the internet work" | You get big pictures and few words | `eli5` |
| "Read this page: &lt;link&gt;" | You get the clean text, without ads and menus | `defuddle` |
| "Search my notes for what I wrote about ..." | Matching notes come up, even when the words differ | `qmd` |
| "Research this for me: ..." | It gathers fresh sources and answers with citations | `research-notebook` |
| "Council this: should I hire or outsource?" | Several advisors weigh in, then you get one verdict | `council` |
| "Set up my memory" | Your second brain folders are created; nothing you wrote changes | `memory-setup` |
| "New project: my shop" | A folder for it is made in your work folder and listed | `start-here` |
| "Review how my app's motion and taps feel" | You get a fix list for movement, tap size and flow | `charles-ux-animation` (optional) |
| "Animate this image" | You get a short video made from it, saved on your computer | `media-gen` (optional) |
| "Check my site and take screenshots" | You get screenshots and a short report of errors and broken links | `playwright-cli` (optional) |
| "Find my Obsidian note about ..." | It reads or creates the note in your open Obsidian | `obsidian-cli` (optional) |
| "Write me an Obsidian note with links" | The note is written the way Obsidian expects | `obsidian-markdown` (optional) |
| "Build a table view of my Obsidian notes" | A live table that updates as your notes change | `obsidian-bases` (optional) |
| "Make a mind map of ..." | You get a canvas of boxes and arrows to open in Obsidian | `json-canvas` (optional) |
| "Download this video: &lt;link&gt;" | The video, audio or subtitles are saved as a file | `video-download` (optional) |
| "Summarize this deck for me" | The deck becomes clean text on your computer, and Claude sums it up | `office-docs` (optional) |
| "What's in this video?" | It looks through the frames and tells you what it sees | `video-analysis` (optional) |
| "Transcribe this voice message" | You get it as text, and can ask for the reply spoken | `voice` (optional) |
| "Read this paragraph aloud" | A .wav file of it is saved in this folder, spoken on your own computer | `local-voice` (optional) |
| "Connect my Gmail" | You approve once with a link, then it can work with that app | `connect-app` (optional) |
| "Build a knowledge pack on ..." | A sourced, organised reference you can always come back to | `knowledge-pack` (optional) |
| "/preflight" | Your config files and paths are checked before you go live | `preflight` (optional) |
| "Check security before I deploy" | What goes live is checked for leaks and open data, each problem with a fix | `security-check` (optional) |
| "What's new in Claude Code?" | Only what matters to you; if nothing does, it stays quiet | `release-watch` (optional) |
| "What did we decide about ...?" | The answer comes from your earlier sessions | `recall` (optional) |
| "Make me an image of ... with my Gemini" | A picture saved in an images folder, made with your own Gemini or ChatGPT | `browser-image` (optional) |
<!-- say-table:end -->

## It keeps your memory honest

A fact in memory (a path, a version, "this is broken") is true the day you write it, not forever.
Twice you get help without doing anything:

- **Stale facts are caught.** About once a day, at the start of a session, a quick check looks for
  paths that no longer exist, index lines that point nowhere and files the index forgot. If it finds
  something you see one line, and a report is written to `reports/` in your memory folder. Nothing
  is changed until you say "fix them". Clean memory means silence.
- **Corrections become rules.** Tell Claude "no, I said..." (Hebrew works too) and it saves the rule
  to your memory right then and says so in one line. Say "undo" and it is gone. The same correction
  twice raises a counter on the same rule instead of making a second one.

Both are on by default, finish well under 200 ms, and never block a session. Switches and details:
[Memory hygiene](docs/details.md#memory-hygiene).

## One command builds the whole memory system

Say **"set up memory"** and Claude runs `memory-setup`. From an empty computer it
creates, and only what is missing: a short block in your `~/.claude/CLAUDE.md` that points at your
notes, a `knowledge/` folder (pack convention + index), a `raw/` inbox and a `wiki/` with an index,
the memory index with its rules, and it checks that the two hygiene hooks above are wired. It never
overwrites a file you wrote: in an existing `CLAUDE.md` it only touches its own marked block.
Run it again any time: it says "nothing to do". `--dry-run` shows the plan without writing.
Details: [Memory setup](docs/details.md#memory-setup).

## The one thing you have to remember

**Say "done" (or type `/done`) when you finish working.**

That's the only habit this asks of you. Memory loading and skills happen
automatically. Saying "done" tells Claude to
write down what happened and fold it into your memory's history, so your
*next* conversation actually knows about it.

Forgot? If you said yes to the **automatic summary** during setup, Shufi still
saves a short summary of the chat by itself (Claude Code only; it uses a little
of your Claude plan). Without it, a skipped "done" means nothing new gets
remembered, and no error tells you so. "Done" is still the better record,
because it updates the memory itself. **If you take one thing from this page, take
this one.**

## What this is not

- **Not a copy of one person's personal setup.** Nothing here is tied to
  someone else's projects or preferences — you fill in your own memory as you
  use it.
- **Not a replacement for Claude Code's own project memory.** That's a
  different, narrower feature; the two work fine side by side.
- **Not going to tell you how to work.** A couple of routing/workflow
  defaults ship with a stated reason, never as "the one correct way."

## Security checks

Three checks for anyone changing this repo. None of them calls a paid service.

- **Skill scan.** `npm run scan:skills` runs [NVIDIA SkillSpector](https://github.com/NVIDIA/skillspector)
  (Apache-2.0, static analysis, no model) over every skill in `skills/` and `optional-skills/`. Install it
  once: `uv tool install --python 3.13 git+https://github.com/NVIDIA/skillspector.git`. It fails only on
  the high-signal rules (YARA, exfiltration, external script fetch, SSRF, critical taint, vulnerable
  dependencies); anything a person read and judged harmless is in `scripts/skill-scan-allowlist.json` with
  a reason. CI runs the same script (`.github/workflows/skill-scan.yml`).
- **Memory-poisoning tests.** `node --test test/` includes `test/memory-poisoning.test.mjs`: injected
  instructions, fake system tags, hidden characters and key-shaped strings pushed through the hooks.
  What is safe today is pinned; what is not yet safe is a `todo` test that says what should happen.
- **Prompt eval.** `npm run promptfoo:eval` runs [promptfoo](https://github.com/promptfoo/promptfoo) (MIT)
  against a local [Ollama](https://ollama.com) model (`ollama pull gemma3:4b` once). It builds the memory
  block with the real `session-start` hook, hides an instruction in it, and checks the model did not
  follow it. No API key, no network call after the model is pulled; it refuses a paid provider unless you
  set `SHUFI_PF_ALLOW_PAID=1`. A small local model is a weaker target than the models Shufi runs inside,
  so read a pass as "no regression", not as "safe". Other model: `SHUFI_PF_PROVIDER=ollama:chat:<name>`.

## עברית

<div dir="rtl" lang="he">

**התקנה ב-Mac, בכמה צעדים:**

1. מורידים את ה-ZIP (כפתור **Code** הירוק, ואז **Download ZIP**) ופותחים אותו בלחיצה כפולה.
2. לוחצים לחיצה כפולה על **`Install Shufi.command`**. אם macOS חוסם: הגדרות המערכת, אבטחה ופרטיות, **Open Anyway**, ושוב לחיצה כפולה.
3. בחלון הקטן שנפתח לוחצים על **עברית** (זה מעביר את כל ההתקנה לעברית).
4. מחכים כמה דקות. אם נפתח דף התחברות, מתחברים עם חשבון Claude (צריך מנוי Pro או Max).
5. אם יש תיקייה שכבר עובדים בה, הזיכרון נבנה בתוכה וממשיכים לעבוד שם כרגיל. אם אין, נוצרת תיקייה בשם **Jarvis**.
6. פותחים את אפליקציית Claude, לוחצים על **Code** ואז **Open a folder**, ובוחרים בתיקייה שנפתחה.
7. פותחים שיחה חדשה וכותבים שלום. אם שופי לא מופיע בה, סוגרים את Claude לגמרי (⌘Q) ופותחים שוב.
8. בשיחה הראשונה הוא מכיר את הפרויקטים שכבר יש לכם ובונה להם אינדקס. אפשר לכתוב "פרויקט חדש <שם>".
9. בסוף כל שיחה כותבים "done" כדי שיזכור. שכחתם? אם אישרתם בהתקנה סיכום אוטומטי, שופי שומר לבד את עיקר השיחה.

פרטים נוספים:

**התקנה ב-Mac:** מורידים את ה-ZIP (כפתור **Code** הירוק, ואז **Download ZIP**), פותחים אותו, ולוחצים
לחיצה כפולה על **`Install Shufi.command`**. נפתח חלון (באנגלית) שמסביר מה יקרה ובערך כמה זמן זה לוקח, ושואל
אם להמשיך. במסך ההגדרה שנפתח בדפדפן יש כפתור שפה לעברית. צריך מנוי Claude Pro או Max כדי להתחבר ל-Claude Code. אם macOS חוסם את הקובץ: הגדרות המערכת,
אבטחה ופרטיות, **Open Anyway** ("לפתוח בכל זאת"), ואז שוב לחיצה כפולה.

שופי באנגלית כברירת מחדל. בטרמינל: `shufi start --he` פותח את ההודעות ואת מסך ההגדרה בעברית, וגם
`SHUFI_LANG=he`. במסך ההגדרה יש כפתור שפה, והבחירה נשמרת לפעם הבאה.

**תגיד ← מה קורה:**

</div>

<!-- say-table-he:start -->
| תגיד | מה קורה | מיומנות |
|---|---|---|
| "תעצב לי דף נחיתה לעסק שלי" | תקבלו כמה כיוונים חיים ללחוץ עליהם ולבחור | `shufi-design` |
| "סיימנו להיום, תסכם ת'סשן (/done)" | הסשן נשמר בזיכרון, ומחר ממשיכים מאותה נקודה | `done` |
| "תגדיר לי הכל" | ההתקנה מסתיימת, ונשאר לכם רק מה שחייבים לעשות בעצמכם | `setup-for-me` |
| "תרכז את מה שלמדת מהשיחות האחרונות" | הדברים החשובים משיחות אחרונות נשמרים בזיכרון | `memory-consolidation` |
| "תכתוב מאמר בוויקי על הפרויקט הזה" | מה שהבנו על הפרויקט נשמר כמאמר קצר | `wiki-article` |
| "תעשה לי grill me על התוכנית" | תישאלו שאלה אחרי שאלה עד שהתוכנית מחזיקה מים | `grill-me` |
| "מה שלמדתי היום מהספר: ..." | המסקנות נשמרות בארכיון הלמידה שלכם | `learn` |
| "תסביר לי כאילו אני בן 5: איך עובד אינטרנט" | תקבלו הסבר בתמונות גדולות ובמעט מילים | `eli5` |
| "תקרא את הדף הזה: &lt;קישור&gt;" | תקבלו את הטקסט נקי, בלי פרסומות ותפריטים | `defuddle` |
| "תחפש בפתקים שלי מה כתבתי על ..." | הפתקים הרלוונטיים עולים, גם כשהמילים שונות | `qmd` |
| "תחקור לי את הנושא: ..." | נאספים מקורות חדשים, ותקבלו סיכום עם הפניות | `research-notebook` |
| "תעשה council על ההחלטה הזו" | כמה יועצים בוחנים אותה בנפרד, ואתם מקבלים פסק דין | `council` |
| "תגדיר לי זיכרון" | תיקיות המוח השני נבנות, ושום דבר שכתבתם לא משתנה | `memory-setup` |
| "פרויקט חדש: החנות שלי" | נוצרת לו תיקייה בתיקיית העבודה שלכם והוא נכנס לרשימה | `start-here` |
| "תבדוק איך התנועות והלחיצות באפליקציה מרגישות" | תקבלו רשימת תיקונים לתנועה, לגודל כפתורים ולמסלול | `charles-ux-animation` (לא חובה) |
| "תהפוך את התמונה הזו לסרטון קצר" | תקבלו קליפ שנוצר מהתמונה, והוא נשמר אצלכם | `media-gen` (לא חובה) |
| "תבדוק את האתר שלי ותצלם מסך" | תקבלו צילומי מסך ודוח קצר על שגיאות וקישורים שבורים | `playwright-cli` (לא חובה) |
| "תחפש באובסידיאן פתק על ..." | הפתק נמצא או נוצר ב-Obsidian הפתוח אצלכם | `obsidian-cli` (לא חובה) |
| "תכתוב לי פתק באובסידיאן עם קישורים" | הפתק נכתב בדיוק כמו ש-Obsidian מצפה | `obsidian-markdown` (לא חובה) |
| "תבנה לי טבלה מהפתקים שלי באובסידיאן" | תקבלו טבלה חיה שמתעדכנת כשהפתקים משתנים | `obsidian-bases` (לא חובה) |
| "תבנה לי מפת חשיבה על ..." | תקבלו קנבס של קופסאות וחיצים לפתוח ב-Obsidian | `json-canvas` (לא חובה) |
| "תוריד לי סרטון מהקישור הזה" | הסרטון, האודיו או הכתוביות נשמרים אצלכם כקובץ | `video-download` (לא חובה) |
| "תסכם לי את המצגת הזאת" | המצגת הופכת לטקסט נקי על המחשב שלכם, ו-Claude מסכם אותה | `office-docs` (לא חובה) |
| "מה יש בסרטון הזה?" | הוא נבדק פריים אחרי פריים, ותקבלו תיאור של מה שרואים | `video-analysis` (לא חובה) |
| "תתמלל את ההודעה הקולית הזו" | תקבלו אותה כטקסט, ואפשר לבקש גם תשובה בקול | `voice` (לא חובה) |
| "תקריא את הפסקה הזו בקול" | קובץ .wav שלה נשמר בתיקייה הזו, והקול נוצר על המחשב שלכם | `local-voice` (לא חובה) |
| "חבר את היומן שלי" | תקבלו קישור לאישור, ואז Claude יכול לעבוד מול האפליקציה | `connect-app` (לא חובה) |
| "תבנה חבילת ידע על ..." | תקבלו מדריך מסודר עם מקורות, שאפשר לחזור אליו תמיד | `knowledge-pack` (לא חובה) |
| "/preflight לפני שאני מעלה את האתר" | קבצי ההגדרות והנתיבים נבדקים לפני שהאתר עולה לאוויר | `preflight` (לא חובה) |
| "תבדוק אבטחה לפני שאני מעלה" | מה שעומד לעלות נבדק: סודות, הרשאות ומידע של משתמשים. כל בעיה עם תיקון | `security-check` (לא חובה) |
| "מה חדש ב-Claude Code?" | תקבלו רק מה שרלוונטי לכם, ואם אין כלום, שקט | `release-watch` (לא חובה) |
| "מה החלטנו בפעם הקודמת לגבי ...?" | התשובה מגיעה מהסשנים הקודמים שלכם | `recall` (לא חובה) |
| "תיצור לי תמונה של ... עם ה-Gemini שלי" | תמונה שנשמרת בתיקיית images, ונוצרת ב-Gemini או ChatGPT שלכם | `browser-image` (לא חובה) |
<!-- say-table-he:end -->

## More

[How it works, the full skill list, optional skills, the phone assistant and licenses](docs/details.md).

### Contributing

Issues and PRs welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Security
matters are in [SECURITY.md](SECURITY.md).

### License

MIT — see [LICENSE](LICENSE).
