# Attribution

This plugin is MIT (see LICENSE). Several of the skills it bundles were
written by other people and are included under their own MIT terms,
unmodified in substance:

- **defuddle** — Steph Ango, MIT ("Copyright (c) 2026 Steph Ango (@kepano)"). Source:
  `github.com/obsidianmd/obsidian-skills` (formerly `kepano/obsidian-skills`, which now
  redirects there), `plugins/obsidian/skills/defuddle/`, at commit
  `9c9560a870fd490b0e1a847f2c8401a50e2d931d`. Copied unmodified; a licence notice sits
  below the frontmatter.
- **qmd** — Tobi Lutke, MIT ("Copyright (c) 2024-2026 Tobi Lutke"). Source:
  `github.com/tobi/qmd`, `skills/qmd/`, at tag `v2.9.0` (commit
  `aa247d0ee2e5dc3b83e1270714c0f06ca94e2514`). Copied unmodified, including
  `references/mcp-setup.md`; a licence notice sits below the frontmatter. (Earlier
  releases of this plugin shipped a trimmed fork of v2.0.0; that fork is gone.)
- **obsidian-markdown**, **obsidian-bases**, **json-canvas**, **obsidian-cli**
  — Steph Ango, MIT. Same source and commit as `defuddle`
  (`github.com/obsidianmd/obsidian-skills`, `plugins/obsidian/skills/<name>/`, SKILL.md
  and `references/` copied unmodified, plus the licence notice below the frontmatter).
  These four are optional — they only appear once you enable Obsidian support
  (Obsidian is detected, or absent that, you turn them on yourself), since
  they're dead weight in every session's skill list for anyone without
  Obsidian. See the README's "Optional skills" section.
- **charles-ux-animation** — Charles Liu, MIT ("Copyright (c) 2026 Charles Liu"). Source:
  `github.com/LemonFace0309/charles-skills/tree/main/skills/design/charles-ux-animation`.
  Optional, off by default: it ships in `optional-skills/charles-ux-animation/` with its LICENSE
  and is copied as is (SKILL.md and `references/` only; the upstream README, images and eval
  fixtures are left out).

## Recommended, but NOT bundled

These are genuinely good and worth installing — they are left out for license
reasons, not quality ones.

- **llm-council** — runs a decision past five independent advisors and
  synthesizes a verdict. By [Ole Lehmann](https://github.com/aiwithremy/claude-skills-llm-council),
  after Andrej Karpathy's LLM Council. Its repository ships no license file,
  which means no grant to redistribute it. Install it yourself from the source
  above.
- **nano-banana** — image generation and editing, with a free tier. By Ibrahim
  (`github.com/Ibrahim-3d/nano-banana-claude-plugin`). Licence history, checked in
  a clone of the upstream repository (`git log -- LICENSE`): MIT at first release
  (`fd8873d`), changed to AGPL-3.0 in commit `0e881fd` (2026-04-08), and MIT again
  from commit `aef3402` (2026-09-30, "restore MIT and document historical grants";
  its LICENSING.md says the restore is prospective and does not rewrite history).
  MIT today (upstream LICENSE at `aef3402`, "Copyright (c) 2026 Ibrahim-3d"). It
  stays a separate install, listed in the skills catalog, and is not bundled here.
  Anyone who installs a copy from the AGPL window (2026-04-08 to 2026-09-30) gets it
  under AGPL-3.0, so install the current release.

- **Find Skills** — finds a ready-made skill for what you want to do and installs the one
  you approve. By Vercel (`github.com/vercel-labs/skills`, `skills/find-skills/`), MIT
  ("Copyright (c) 2026 Vercel, Inc."), read from the upstream raw LICENSE on `main` at
  commit `281623211e5a315d8c60dc08bf5cd911c1d8fd46` (2026-11-30). Not bundled: the setup
  page's Recommended extras shows its install command,
  `npx skills add vercel-labs/skills --skill find-skills -g -y -a claude-code codex cursor`.

## Tools these skills call (not bundled)

- **bun** — JavaScript runtime by Oven (`github.com/oven-sh/bun`), the Telegram plugin's MCP server runs on it.
  "Bun itself is MIT-licensed" (upstream `LICENSE.md`, read from the raw file at tag `bun-v1.4.5`, the same MIT and
  LGPL-2 statements as `main` at `2af5bdfce96b03a9c33244c80c5138fbe29c6fbb`, read 2026-12-19). The same file says Bun
  statically links JavaScriptCore and WebKit, which are LGPL-2 ("If you statically link against an LGPL'd library,
  you must also provide your application in an object (not necessarily source) format"), and lists other
  statically linked libraries (BoringSSL, tinycc LGPL v2.1, and more) under their own licences. Nothing from bun is
  bundled in this repository: `shufi bun` downloads the **unmodified official release zip** of the user's own
  platform from `github.com/oven-sh/bun/releases` into the user's `~/.shufi/bun`, after checking its SHA-256
  against the release's `SHASUMS256.txt` and the value pinned in `bin/shufi`. The relink offer for the LGPL parts
  stays with upstream (`github.com/oven-sh/webkit`). Pinned release: `bun-v1.4.5` (published 2026-11-19; the newest release at least 7 days old when pinned, 2026-12-19).

- **yt-dlp** — Unlicense (public domain), `github.com/yt-dlp/yt-dlp`, checked against
  the upstream LICENSE at commit `da452a569fb3d04091468d920f9b9e68512e0373`. The
  `video-download` skill only runs the user's own installed copy. Note that
  yt-dlp's own README says its PyInstaller-bundled release executables include
  GPLv3+ code; the git repository and the PyPI source/wheel packages are
  Unlicense only.
- **Composio plugin** — MIT ("Copyright (c) 2026 Composio"),
  `github.com/ComposioHQ/composio-plugin-cc` (marketplace `composio`, plugin
  `composio@composio`), license read from the upstream LICENSE on 2026-11-30. The
  `connect-app` skill only drives the user's own installed copy; nothing from it is
  bundled here.

- **AnyDoc** — `anydoc` CLI by Firecrawl, npm `@firecrawl/anydoc` (`github.com/firecrawl/anydoc`),
  MIT ("Copyright (c) 2026 Sideguide Technologies Inc."), read from the upstream raw LICENSE
  on 2026-11-30 at commit `0a6a4fd29e5c0315972de348fa63de8e767f632e` (the build commit of
  npm 0.2.5) and on `main` at `6feb6c2aedd69b97fa8af112ffeb187dcf79986e`. The setup page
  installs the user's own copy with `npm install -g @firecrawl/anydoc` on request; the
  `office-docs` skill only calls it. Nothing from it is bundled. Its `--ocr hosted` option
  uploads the file to Firecrawl; the skill never uses it without an explicit yes.

- **Claude BugHunter** — skill bundle by Sachin Sharma (`github.com/elementalsouls/Claude-BugHunter`),
  MIT ("Copyright (c) 2026 Sachin Sharma"), read from the upstream raw LICENSE on 2026-11-30 at
  commit `08e7a233aef636d778555076f339270dd8f86928`. Recommended external install only: the setup
  page shows its two `claude plugin` commands to copy and never runs them; the `security-check`
  skill names it for deep checks. Nothing from it is bundled, and its skill files were not read
  while writing `security-check`. Install only from the owner `elementalsouls`: other accounts
  host same-named copies.

- **Chatterbox** — text-to-speech by Resemble AI (`github.com/resemble-ai/chatterbox`), MIT
  ("Copyright (c) 2025 Resemble AI"), read from the upstream raw LICENSE on 2026-12-01 at commit
  `ab55923c27757c90cfcc407baa57dc25a7d25217`. Its README: "As of August 2026, Chatterbox is retired
  research and is no longer maintained." Every file it generates carries Resemble AI's Perth
  watermark. The `local-voice` skill installs the user's own copy (`chatterbox-tts==0.1.7` from
  PyPI, weights from Hugging Face `ResembleAI/chatterbox`) only after a yes; no code or weights are
  bundled.
- **Dicta Hebrew vowel marks** (`local-voice`, Hebrew opt-in only) — model
  `dicta-il/dictabert-large-char-menaked`, CC-BY-4.0 (credit Dicta), via the `dicta-onnx` wrapper
  (PyPI 1.0.9, `github.com/thewh1teagle/dicta-onnx`), which has no licence file (repo LICENSE 404,
  no licence on GitHub or PyPI, checked 2026-12-01). Neither is bundled; the opt-in step tells the
  user this before anything downloads.

## Original to this project

**council**, **knowledge-pack**, **preflight**, **release-watch**, **video-download**,
**video-analysis**, **connect-app**, **office-docs**, **security-check**, **local-voice** and the
`working-rules.md` memory template are original work of this project, MIT.
`council` is an independent implementation of a publicly described method
(independent advisors, anonymous peer review, a chair's verdict); it contains no
text from the third-party skill listed above.

Nothing here phones home, and this plugin collects no telemetry.
