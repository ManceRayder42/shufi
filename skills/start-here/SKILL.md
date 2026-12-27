---
name: start-here
description: First run after Shufi is added, "get to know my projects", "new project <name>", Hebrew "תכיר את הפרויקטים שלי", "פרויקט חדש". Finds the projects you already work on, builds the project index in your memory, checks the skills and tools are connected, and creates new projects.
---

# Start here

A small first-run helper. It reads two things on this computer (the list of folders Claude Code has
worked in, and the folder names only), writes an index into the user's own memory folder, and reports.
It never edits a project, never reads project files, and sends nothing anywhere.

## First run

Do this when the memory folder has no `.start-here-done` file, or when the user asks to meet their projects again.

1. Run the finder (it prints a short summary and writes `projects/index.md` in the memory folder, plus one
   line in `MEMORY.md`; both are only added when missing). It also links memory Claude already built in those
   projects (`existing-memory.md`); that memory is never copied, moved or changed:

   `sh "${CLAUDE_PLUGIN_ROOT}/bin/shufi-node" "${CLAUDE_PLUGIN_ROOT}/skills/start-here/scripts/projects.mjs"`

2. Check what is connected:

   `sh "${CLAUDE_PLUGIN_ROOT}/bin/shufi-node" "${CLAUDE_PLUGIN_ROOT}/setup/agent.mjs" status`

3. Tell the user, in their language and in at most 6 short lines: how many projects you found and the 3 most
   recent by name; that the second brain is ready (memory, skills, tools, from the status output, quoted
   as it printed); and the one habit: say "done" at the end of a chat.
   Then point to `START-HERE.md` in the memory folder: where to work, and what to use when.
   If the finder says they work in a folder of their own, tell them to keep working there as always. Never ask
   them to move to another folder.
4. Offer the next step in one line: "Say 'new project <name>' and I will make a folder for it here."
5. If the finder found nothing, say so plainly. Do not invent projects.

## Where to work, what to use

When they ask where to work or what you can do, refresh the page and answer from it:

`sh "${CLAUDE_PLUGIN_ROOT}/bin/shufi-node" "${CLAUDE_PLUGIN_ROOT}/setup/guide.mjs"`

## New project

When the user says "new project <name>" (or the Hebrew equivalent), run:

`sh "${CLAUDE_PLUGIN_ROOT}/bin/shufi-node" "${CLAUDE_PLUGIN_ROOT}/skills/start-here/scripts/projects.mjs" --new "<name>"`

It creates the folder in their own work folder (or `projects/<name>/` when the memory is a folder of its own) with a short `CLAUDE.md`, and adds the project to the index.
It never overwrites a folder that exists. Relay the path it prints, then ask one question: what is this project for?
Write the answer into that folder's `CLAUDE.md`.
