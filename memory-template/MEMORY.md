# Memory Index

_Routing index for your memory hub. Files are NOT auto-loaded in full — this
index is what the SessionStart hook injects into context. Keep entries to one
line each; the fact itself lives in the linked file._

_Last updated: (edit this whenever you add or change a memory)_

## User
- [Example User Fact](example-user-fact.md) — placeholder: replace with something true about you

## Project
- [Example Project Note](example-project-note.md) — placeholder: replace with an active project's context

## Feedback
- [How Claude works here](working-rules.md) — delegation contract, model/effort routing, retrieval order, brevity
- [Example Feedback Rule](example-feedback-rule.md) — placeholder: replace with a behavioral correction you've given Claude

## Reference
- (add pointers to external resources here — URLs, dashboards, tickets — as you collect them)

<!--
How this file works:

- One line per memory, format: `- [Title](filename.md) — one-sentence hook`.
- The hook is what a recall pass matches against, so make it specific enough
  to be useful, short enough to stay index-sized.
- Group by type (User / Project / Feedback / Reference) — matches the
  `metadata.type` field inside each linked file.
- This whole file gets injected into every session's context, so keep it
  lean. Together with working-rules.md it has a budget of 9,500 characters
  (Claude Code cuts hook output over 10,000). Past that, the SessionStart hook
  shows only list lines, whole ones: User and Feedback first, then lines that
  name the folder you started in, then Project, then Reference, and says how
  many it left out. Prose around them is not shown past that size.
- Delete these three example files and their index lines once you've
  replaced them with your own memories.
-->
