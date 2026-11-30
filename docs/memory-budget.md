# Memory budget at session start: what was borrowed, and why

Shufi's startup hook (`hooks/session-start.mjs`) puts `MEMORY.md` and
`working-rules.md` into every session. Two ideas for how it picks what to put in came
from studying [claude-mem](https://github.com/thedotmack/claude-mem) (Apache-2.0).
Shufi borrowed the **ideas only**. No code, text or structure was copied, and the
implementation (`hooks/lib/memory-budget.mjs`) was written from scratch for a folder of
markdown files. There is no database, worker or model call.

## The problem it fixes

Claude Code caps a hook's output at 10,000 characters. Above that it saves the text to a
file and shows Claude only the path and the first 2,000 characters (Claude Code hooks
documentation, "hook output" limits). Before this change Shufi had three gaps:

- Shufi capped `MEMORY.md` at 8 KB in **bytes**, so Hebrew (2 bytes a letter) fell back
  to index-only at about half the text.
- Over that size it printed **every** index line with no upper limit. A 320-line memory
  became about 29,600 characters. Claude saw a 2,000-character preview of about 24
  lines and none of the working rules.
- The working rules were checked separately. Both files could fit their own limit
  and still go over the cap together.

## Idea 1: fit by measuring, drop in a fixed order

claude-mem renders its context, measures it against a character budget, and drops
whole items in a fixed priority order until the text fits. It does not trust a fixed
item count.

In Shufi, everything the hook prints stays under **9,500 characters**. You can lower
that with `JARVIS_MEMORY_BUDGET`, but never raise it past the cap. The hook tries three
things in order:

1. **Both files fit:** load both whole. A memory that loaded whole before (each file
   under 8 KB, both together under the budget) prints the same output, byte for byte.
2. **The rules alone take more than half the budget, and the index fits:** load the
   index whole, plus one line saying where the rules are.
3. **Too big:** keep whole list lines only. Working rules load whole if they take at
   most half the budget; otherwise they become a pointer line. Lines are ranked like
   this:
   - Lines that name the current folder come first, but they get at most a third of the
     room, so a word that appears all over the memory cannot crowd out the rest.
   - Then lines from User and Feedback sections.
   - Then Project and other sections.
   - Then Reference.
   - Ties keep their file order.

   The chosen lines are printed in their original order, under their own headings.

## Idea 2: index first, details on demand

claude-mem injects a compact index: one line per memory. Claude fetches the full record
only when the task needs it.

Shufi's `MEMORY.md` already works this way: one line per memory, linking a file. What
was missing was telling Claude what it is **not** seeing. The over-budget output now
ends with a line like this:

> [shufi] Showing 57 of 312 memory lines (2 about this folder first). 255 more in
> <hub>/MEMORY.md: search it (grep) when the task touches something not listed. Each
> line links a file: read it only when the task needs that detail.

## Hebrew-aware relevance

claude-mem ranks by recency in a database. Shufi has no reliable dates: file times
reset on every git clone. It ranks by **the folder the session started in** instead:

- The words come from the last two parts of the folder path.
- A line matches when it contains one of those words:
  - Latin words must match whole, in any case.
  - Hebrew words are compared without niqqud, with final letters folded (ץ = צ), and
    may carry 1 to 3 prefix letters from ו ה ב כ ל מ ש. So a folder called `פרדס`
    finds "בפרדס החלטנו…".
- The prefix rule is shared with the correction hook, in `hooks/lib/hebrew.mjs`.

## Not borrowed, on purpose

- **A background worker, SQLite and vector search.** These break "markdown on disk,
  readable by a person" and the 200 ms hook budget.
- **Recency ranking and token counts per line.** There are no trustworthy dates here, and
  a characters-to-tokens guess is wrong for Hebrew. The budget is in characters
  because the Claude Code cap is in characters.
- **Per-prompt semantic injection.** It is off by default even in claude-mem, and it
  needs embeddings.

## Measured (fixture `test/fixtures/big-hub.mjs`, 20 runs, process start included)

| Case | Before | After |
|---|---|---|
| Template hub | 6,014 chars, p50 77 ms | identical output, p50 77 ms |
| 320-line Hebrew/English hub | 29,608 chars printed; Claude sees a 2,000-char preview (24 lines, no working rules, 0 of 2 lines about the folder) | 9,473 chars; 57 whole lines, working rules in full, 2 of 2 folder lines; p50 79 ms |
| Same hub, folder `פרדס` | the Hebrew line about it is not in the preview | found (prefix "ב" handled) |
| Hebrew `MEMORY.md`, 6,260 chars / 9,699 bytes | index-only (prose dropped) | loaded whole |
