# Attribution

This plugin is MIT (see LICENSE). Several of the skills it bundles were
written by other people and are included under their own MIT terms,
unmodified in substance:

- **defuddle** — Steph Ango, MIT. Source: `github.com/kepano/obsidian-skills`.
- **qmd** — Tobi Lütke, MIT. Source: `github.com/tobi/qmd`. The bundled copy is
  a trimmed fork of v2.0.0; upstream has moved on to 2.2.0. Same tool and scope,
  shorter prose. If you want the current text, install from upstream.
- **obsidian-markdown**, **obsidian-bases**, **json-canvas**, **obsidian-cli**
  — Steph Ango, MIT. Same source as `defuddle`: `github.com/kepano/obsidian-skills`.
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
- **nano-banana** — image generation and editing, with a free tier. Licensed
  MIT again since 2026-09-30 (upstream LICENSE and LICENSING.md), after a short
  AGPL-3.0 period. It stays a separate install, listed in the skills catalog.

## Original to this project

**council**, **knowledge-pack**, **preflight**, **release-watch** and the
`working-rules.md` memory template are original work of this project, MIT.
`council` is an independent implementation of a publicly described method
(independent advisors, anonymous peer review, a chair's verdict); it contains no
text from the third-party skill listed above.

Nothing here phones home, and this plugin collects no telemetry.
