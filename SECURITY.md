# Security

## Reporting a vulnerability

Open a [private security advisory](https://github.com/ManceRayder42/shufi/security/advisories/new)
rather than a public issue. If that isn't available to you, open an issue that
describes the *class* of problem without a working exploit, and say you'd like
a private channel.

## What this plugin does with your data

Nothing leaves your machine.

- **No telemetry, analytics, or phone-home.** Not off by default — absent.
- **No network calls** from the hook or the setup server, except one download when you ask for it: the Telegram
  helper `bun` (`shufi bun`: pinned official release from github.com/oven-sh/bun, SHA-256 checked twice, unpacked
  into `~/.shufi/bun`). The only other code here
  that reaches the internet is a skill you explicitly enable and invoke
  (`defuddle` fetches a URL you give it; `research-notebook` talks to
  NotebookLM; `media-gen` calls fal.ai with your own key; `browser-image` drives your own Chrome to a site you
  name; "Make my bot" runs a Claude session that drives Telegram Web in your Chrome, so Claude, and therefore
  Anthropic, sees the new bot's key; it is then checked with `api.telegram.org` and saved with mode 0600,
  and the child session has only the Chrome tools and keeps no transcript).
- **Memory stays in your hub directory.** It is read into your own Claude Code
  session context and written back by `/done`. It is not uploaded anywhere.

## What runs, and when

The scripts the plugin runs by itself in Claude Code (`.claude-plugin/plugin.json` is the complete list):

| When | Script | Reads | Writes |
|---|---|---|---|
| a chat starts | `hooks/session-start.mjs` | `MEMORY.md`, `working-rules.md` | nothing |
| a chat starts, once a day | `hooks/memory-check.mjs` | your memory files; whether paths they name exist | a report in the memory folder |
| a chat starts or ends | `hooks/session-recall.mjs`, only if you said yes to the automatic summary | the saved chats Claude Code keeps on this computer | a short note per chat, and its log, in `staging/` in the memory folder |
| you send a message | `hooks/correction-capture.mjs` | that message, on this computer | a message counter in the temp folder |
| you send a message | `hooks/ship-check.mjs` | off unless you turn it on | nothing in your projects |

None of these opens your project files. Only the automatic summary uses the network: it sends the text of the chat
and one line per command or edited file, with tool results dropped and key-shaped strings removed, to Claude through your own Claude Code sign-in, with no tools and no connections (MCP servers)
allowed. What `session-start` prints becomes part of that chat,
so Claude sees it like anything you type. Setup also lists the folders Claude Code has worked in, to find your work
folder and link memory that is already there; it reads names and paths, not your files.

Asking an AI agent to install this? Many refuse to run an install script from a repository they do not know. That is a
sound rule, not a verdict on the code. Install it yourself with Claude Code's own plugin commands instead:
`claude plugin marketplace add ManceRayder42/shufi`, then `claude plugin install shufi`.

Setup also connects the free tools marked `default` in `setup/tools-catalog.json`. Those are other people's programs with
their own network use; see them with `claude mcp list` and drop one with `claude mcp remove <name>`.

To remove Shufi: `claude plugin uninstall shufi`, delete the block between the `shufi-memory` lines in
`~/.claude/CLAUDE.md`, and remove the tools above that you do not want. Also safe to delete: `~/.local/bin/shufi`, `~/.shufi`,
`~/.jarvis-hub-path`, and the Shufi line in a project's `.git/info/exclude` (only after moving the memory out of that
project). Turn the Telegram link off first if you use it. Your memory folder stays.

## Secrets

API keys submitted through the setup page are written to `<hub>/.env` with
mode `0600`, and `.env` is added to the hub's `.gitignore` automatically.

The server **never** returns a secret in a response, writes one to a log, or
echoes one back to the page. After you save a key, the page shows only a
masked confirmation (last four characters). Only a fixed allowlist of key
names is accepted; anything else is rejected.

If you'd rather not paste a key into a page at all, set the environment
variable yourself — the skills read the environment first and fall back to
`<hub>/.env`.

## The local setup server

`/shufi-setup` starts an HTTP server. Everything about it is designed around
one fact: **any website you visit can send requests to your localhost.** A
naive local config server is a real vulnerability, not a theoretical one.

Controls, all of them load-bearing:

- Binds `127.0.0.1` only, never `0.0.0.0`. Port `0`, so the OS assigns a free
  port and there is no predictable target.
- A one-time token is minted per launch and carried in the URL. Every request
  validates it with a **timing-safe** comparison.
- Every request also validates the `Host`/`Origin` header against the loopback
  address it bound to. Failures return `403` with an empty body.
- The page heartbeats every 3 seconds. **15 seconds without a heartbeat and
  the process exits** — closing the tab is enough to shut it down.
- Hard cap: it exits after 10 minutes regardless of activity.
- It is a child of the terminal session that launched it and dies with it. It
  never detaches, never forks, and is not registered with launchd, systemd, or
  any other supervisor.

There is no background process to find, audit, or remember to kill, because
there is no background process — for the setup server, and for the plugin as
installed by default. The exceptions are both opt-in and covered below.

One more way to start it: `shufi start --background` (used by an AI agent that must not block on
the page) runs the same server detached from the terminal, with output in `~/.shufi/setup.log`.
Nothing else changes: it still exits when the tab is closed or after 10 minutes.

## The launcher (`install.sh`, `bin/shufi`)

`install.sh` copies one script, `bin/shufi`, to `~/.local/bin` and, if that folder is not on your
`PATH`, appends one `export PATH=...` line to your shell's startup file and tells you which. It
needs no `sudo` and changes nothing else. `shufi start` then downloads, only when missing:

- **Node.js**, the official release tarball from `nodejs.org/dist`, for the version pinned in
  `bin/shufi`. It is unpacked only if its SHA-256 matches both that release's `SHASUMS256.txt`
  and the hash pinned in the script; any mismatch stops with exit 4 and installs nothing. The
  `SHASUMS256.txt.sig` signature is not checked. It lives in `~/.shufi/runtime` and is used only
  when no Node.js 18 or newer is on `PATH`.
- **Claude Code**, by running Anthropic's own installer (`curl -fsSL https://claude.ai/install.sh | bash`).
- **Shufi itself**, through `claude plugin marketplace add`, from GitHub. When git is missing it
  downloads the `master` tarball from GitHub into `~/.shufi/app` instead; that one is not hash
  checked, because `master` moves.

`curl ... | sh` runs whatever the URL serves, as you. Read `install.sh` first if you prefer; it is
short, and `sh install.sh` from a checkout installs that checkout's `bin/shufi` instead.

## The Telegram bridge is a real background process — read this before installing it

Unlike the setup server, `bridge/telegram-bridge.sh` and
`bridge/telegram-watchdog.sh` (see `bridge/README.md`) are exactly what
SECURITY posture elsewhere on this page argues against: a long-running tmux
session and a launchd-supervised loop, installed with one command and
surviving reboots. That tradeoff is deliberate and disclosed, not hidden —
you install it yourself, nothing in this plugin turns it on for you, and
`bridge/README.md` gives the exact uninstall commands.

Two things to weigh before you do:

1. **It runs with `--permission-mode auto`.** A session waiting on an
   interactive permission prompt never replies to a Telegram message, so the
   bridge can't run in the plugin's normal confirm-before-acting mode. That
   means the bridge session can take action without a per-step confirmation
   from you, over a channel (Telegram) that isn't this terminal.
2. **Telegram allows exactly one consumer of a bot token's `getUpdates` at a
   time.** If the telegram channel plugin is ever enabled a second way on the
   same machine — a project's `.claude/settings.json`, a second bridge, a
   dev session you forgot was still open — Telegram silently cuts one of them
   off. The loser keeps running and looks healthy from the outside; it is
   simply deaf, and every message that arrives while it's deaf is consumed by
   the winner and permanently unrecoverable, not delayed. `telegram-watchdog.sh`
   detects and recovers from this (see its header comment), but the safe
   default is structural: only ever enable the telegram plugin via
   `bridge/telegram-bridge.sh`'s own launch line, never in project settings.

## Scope

This plugin runs skills inside your own Claude Code session with whatever
permissions that session has. Read a skill before you enable it — that advice
applies to every plugin, including this one.
