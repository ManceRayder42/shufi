---
name: shufi-setup
description: Launch the local setup page to configure the Shufi memory hub
allowed-tools:
  - Bash(sh:*)
---

Launch the Shufi setup server and hand the user its URL.

If the user would rather not click through a page ("just do it", "set it up
for me"), use the `setup-for-me` skill instead: it runs the same steps from
the command line via `setup/agent.mjs`.

## Task

1. Run:
   ```
   sh "${CLAUDE_PLUGIN_ROOT}/bin/shufi-node" "${CLAUDE_PLUGIN_ROOT}/setup/server.mjs"
   ```
   `bin/shufi-node` uses the Node.js on the computer or the private copy that
   `shufi start` installs, so nothing has to be installed first.
2. The server binds `127.0.0.1` on an OS-assigned port, mints a one-time
   token, and prints a single `http://127.0.0.1:<port>/?t=<token>` URL to
   stdout before it starts listening. Read that URL from the command output.
3. Tell the user to open the URL in their browser. Do not try to open it for
   them or fetch it yourself — it's a page they interact with directly (hub
   path, feature toggles).
4. The server is self-managing: it heartbeats with the open tab, exits on its
   own once the tab closes or after 10 minutes idle, and is a child of this
   session. Nothing else to start, stop, or clean up.
5. If the command fails to start (port bind error, etc.), show the actual
   error to the user rather than guessing at a fix. If it says Shufi found no
   Node.js, do not send the user to a terminal: run the launcher yourself,
   `sh "${CLAUDE_PLUGIN_ROOT}/bin/shufi" start --background --no-open`. It
   downloads a private Node.js (SHA-256 checked), uses the Claude Code of this
   session (the Claude app's own copy counts: no Claude Code CLI is installed),
   and prints `Setup screen: <URL>`. Hand that URL over as in step 3.
6. On Windows, if `sh` is not found (no Git for Windows yet; this session runs
   commands in PowerShell): ask the user once whether to install Git for
   Windows (Claude Code needs it to run Shufi's memory), then run in
   PowerShell
   `$env:SHUFI_NO_START='1'; $env:SHUFI_ASSUME_YES='1'; irm https://raw.githubusercontent.com/ManceRayder42/shufi/master/install.ps1 | iex`
   and then `shufi start --background --no-open`, and hand over the URL.
   Tell the user to start a new chat afterwards so the memory loads.

Do not run this server in the background and move on — its whole job is a
short-lived interactive setup, so wait for the user to confirm they've
finished (or tell you to cancel) before continuing with anything else.
