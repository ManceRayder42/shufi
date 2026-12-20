# The human steps in the install

The install standard (see `CLAUDE.md`): agents do everything possible, the person gives one yes and then does at
most three things that only a person can do. Each has a short "where to click" picture, and Shufi continues by itself
when it sees the step is done.

| # | Human step | When it happens | How Shufi detects it is done | Visual |
|---|---|---|---|---|
| 0 | **The yes** (one window, one button) | always, first | the button | none needed |
| 1 | Sign in to your Claude account | only if Claude Code is not signed in | the launcher re-checks `claude auth status` | **spec only**: `claude auth login` opens the browser in Terminal before Shufi has a page to show it on (spec A) |
| 2 | Sign in to Telegram Web (QR code from the phone) | only if Telegram Web in Chrome is not signed in | the server retries the bot step after 60, 120 and 180 s (4 model calls at most, about 6.5 min), no button | `setup/assets/guide/tg-signin.svg` (drawing, shown on the setup page while waiting); real screenshot: spec B |
| 3 | Send `/start` to the new bot and press "Yes, that is my code" | always, last | the page watches `access.json` for the code by itself and is brought forward when it appears | `setup/assets/guide/tg-pair.svg` (drawing, shown on the setup page); real screenshot: spec C |
| 4 | Press "Yes, trust my memory folder" | once, before the phone link starts | the button | none needed (one button on the page) |

Why step 4 exists: the phone session runs in a terminal nobody sees. In a folder Claude Code does not trust yet it stops
at "Trust this folder?" and waits forever, so the bot never answers and no error appears. Reproduced on 2026-12-20 in a
throwaway HOME. The page asks the same question and records the answer for the memory folder only. It stays a person's
press on purpose: trusting a folder lets Claude run what is in it.

Conditional human steps that are not in the table because Shufi cannot see or remove them (worst case, a first-time
Mac user hits all of them, so the honest worst case is the yes + 5 actions; the typical case with Claude Code already
signed in and the Chrome permission already granted is the yes + 2):

- **macOS Gatekeeper on `Install Shufi.command`**: "Open Anyway" in System Settings, only if macOS blocks the file
  (README explains it). Not something an installer can click for itself. Picture: spec E (not made).
- **Chrome's own "allow Claude on web.telegram.org" prompt**, the first time the Claude in Chrome extension is used on
  that site. Unanswered, the driver stalls and times out. The page's running line says "press Allow". Whether the
  prompt really appears in the current extension version was not observed. Picture: `setup/assets/guide/tg-allow.svg` (drawing); real capture: spec D.

Everything else is automatic: downloading Node.js and `bun` (checksum verified), installing Claude Code and the
plugin, building the Jarvis folder, making the bot through the person's own Chrome, installing the Telegram plugin,
turning the phone link on, bringing the page forward.

Steps that are not offered at all when they would add a human step: the Telegram bot is only part of Install-all
when Chrome and the Claude in Chrome extension are already installed (the Chrome Web Store click is a step Shufi does
not ask for).

The pairing check (step 3) stays human on purpose: it is the Telegram plugin's own guard against a stranger who
finds the bot, and it is the one thing Shufi must never approve from a chat message.

## Visuals: what exists and what is still needed

The two `.svg` files are **drawings** made for this repo (local, no third-party artwork), labelled "Drawing. A real
screenshot goes here." They are served by the setup server (`/assets/guide/<name>.svg`, a fixed name list) and shown
by the page only while the step is waiting. The real captures below replace them (keep the file name, remove the
caption line). Capture on a throwaway macOS user and a throwaway Telegram account, never the owner's.

- **Spec A: Claude sign-in** (`claude-signin.png`, not made). Browser window on claude.ai "Authorize Claude Code":
  highlight the **Authorize** button with a numbered badge "1"; nothing else. Needs a real `claude auth login` run in
  a signed-out throwaway account. Wiring: `bin/shufi` could `open` the picture before launching the sign-in; not wired
  because the file is not on disk yet at that point in a first install (the plugin comes after the sign-in).
- **Spec B: Telegram Web QR** (`tg-signin`, replace drawing). Left: Chrome window, tab "Telegram Web", the QR login
  screen. Right: an iPhone showing Telegram > Settings > Devices > "Link Desktop Device" with the camera open.
  Badges 1 to 4 as in the drawing. 640x340, PNG or a 4 s looping MP4.
- **Spec C: pairing** (`tg-pair`, replace drawing). Left: iPhone with the bot chat: "/start" sent, the bot's "Pairing
  code" reply. Right: the setup page card with the same code and the "Yes, that is my code" button highlighted.
  Badges 1 to 3. 640x340.
- **Spec D (not made): Chrome's "allow Claude on web.telegram.org" prompt** (and any macOS Automation prompt for
  controlling Chrome). Capture the real prompt with the **Allow** button circled. Not observed in a real run yet.
- **Spec E (not made): Gatekeeper "Open Anyway"**: System Settings > Privacy & Security with the **Open Anyway**
  button for `Install Shufi.command` circled.
