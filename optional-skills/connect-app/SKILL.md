---
name: connect-app
description: Connect one of the user's own apps (Gmail, Google Calendar, Google Drive, Slack, Notion, GitHub and more) so the assistant can work with it, through the Composio plugin for Claude Code. Use when the user says "connect my Gmail", "connect app", "connect my calendar", "link my Drive", "hook up Slack", or in Hebrew "חבר את היומן שלי", "תחבר את ה-Drive", "תחבר לי את הג'ימייל", "חבר אפליקציה". Walks the user through one approval link, proves the connection with a harmless read, and records it in memory. Never sends, posts, deletes or buys.
---

# Connect an app

The user wants the assistant to reach one of their own apps. The work is done by the Composio plugin (`composio@composio`, marketplace `composio`), which adds the `/composio-connect <app>` command and drives the `composio` command line. This skill is the careful path around it: one app, one approval, one safe check, one note in memory.

Talk in the user's language (Hebrew if they wrote Hebrew). Short lines, no jargon: say "app", "link", "approve", not "OAuth", "CLI" or "token".

## What it costs and where data goes

Say this once, in one plain line, before the first connection in a conversation: Composio's free plan is $0, no credit card, up to 10,000 actions a month (per composio.dev/pricing, read 2026-11-30), and what the app returns passes through Composio's hosted service. If the user hesitates, stop and let them decide.

## Steps

1. **Check the plugin is there.** Run `claude plugin list` and look for `composio@composio`; also check that a `composio` command exists (`command -v composio`).
   - If the plugin is missing, say so in one plain line and give the one-click way: run `shufi start`, go to the step "תוספות מומלצות" and press the card "לחבר את האפליקציות שלכם" (in English: "Connect your apps"). Then stop; do not improvise an install.
   - If only the `composio` command is missing, the plugin offers to install it behind the normal permission prompt. Let it, and let the user approve that prompt. Never run a `curl | bash` installer yourself.
   - First use also needs a sign-in: `composio login` opens the browser; the user signs in there. Tell them to expect it.

2. **Find the app.** Map the user's words to the app id: `gmail`, `googlecalendar`, `googledrive`, `googledocs`, `googlesheets`, `slack`, `notion`, `github`, `linear`, `outlook`, `dropbox`. If it is not obvious which app they mean, ask one short question and wait.

3. **Give the approval link.** Run `composio link <app> --no-browser` (this session cannot click for them). Show the link. Tell them exactly what to do: "לחצו על הקישור, בחרו את החשבון, ולחצו Allow / אישור" (in English: open the link, choose the account, press Allow). Then wait until they write that they are done. Do not poll or guess.

4. **Prove it works with ONE harmless read**, and show the result in one line. Read only; never change anything. Examples:
   - Gmail: `composio execute GMAIL_FETCH_EMAILS -d '{ max_results: 1 }'` (report that a message came back, not its content, unless the user asks)
   - GitHub: `composio execute GITHUB_GET_THE_AUTHENTICATED_USER -d '{}'`
   - Slack: `composio execute SLACK_LIST_CHANNELS -d '{}'`
   For other apps, pick the plainest "list" or "get me" action the plugin offers; if none looks harmless, say the link is approved and skip the check rather than risk a write. If the read fails, say so plainly and offer to redo the link.

5. **Record it in memory.** Find the hub: `JARVIS_HUB` env, else the path in `~/.jarvis-hub-path`, else `~/jarvis-hub`. Append one line to `<hub>/memory/connections.md`, creating the file with a short header if it is missing (for example `# Connected apps` and one line saying these are apps the user approved, checked with a read). Use the real date from `date +%F`:

   `- 2026-11-30 · gmail · connected via Composio · checked with a read`

   If the check was skipped, write `approved, not checked` instead of `checked with a read`. If there is no hub yet, say so and skip this step; do not create a hub here.

6. **Close warmly and briefly.** One or two lines: what is connected, one example of what they can now ask for (a read, such as "what is on my calendar tomorrow"). Offer the next app only if they seem to want more.

## Safety

- Never send, post, reply, delete, share, pay or buy through a connected app unless the user says an explicit yes in this conversation, for that specific action. A general "connect it" is not a yes to act.
- One connection per approval. Do not link several apps from one "yes".
- The checks in step 4 are reads only. Do not widen them.
- The user can disconnect any time at the Composio dashboard: https://dashboard.composio.dev
- Never print or store keys, tokens or the approval link itself in memory; the memory line holds only the date, the app and how it was checked.
