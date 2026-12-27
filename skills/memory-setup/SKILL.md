---
name: memory-setup
description: Set up memory, "build my memory system", Hebrew "תגדיר זיכרון", "תבנה לי מערכת זיכרון". Creates the layered CLAUDE.md block, knowledge pack, wiki/raw folders and checks the memory hooks.
---

# Memory setup

One deterministic script does all the work. Do not recreate its steps by hand.

1. Run it (add `--dry-run` first if the user asks what it would change). The files it writes are
   English. Add `--lang he` only when the user explicitly asks for Hebrew files; writing in Hebrew
   is not by itself a request:

   `sh "${CLAUDE_PLUGIN_ROOT}/bin/shufi-node" "${CLAUDE_PLUGIN_ROOT}/skills/memory-setup/scripts/memory-setup.mjs"`

2. Relay the summary table it prints, in the user's language, without rewriting the paths. Say in
   one line what changed: `created`, `updated` or "nothing to do".
   The memory is built inside the folder they already work in when there is a clear one, and memory Claude
   already keeps for their projects is linked, not copied. Never tell them to move their work.
3. If a row says `error` or `skipped`, quote that row and the fix it names. Never edit the user's
   `CLAUDE.md` yourself: the script only touches its own marked block.
4. Close with the one habit: just correct me ("no, I said...") and it becomes a rule, say "undo"
   to remove it; say "done" when a session ends.

It is safe to run again: a second run prints "Nothing to do". It never installs software; if `qmd`
is missing it only prints how to get it.
