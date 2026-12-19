# The human steps in the install

The install standard (see `CLAUDE.md`): agents do everything possible, the person gives one yes and then does at
most three things that only a person can do. Each has a short "where to click" picture, and Shufi continues by itself
when it sees the step is done.

| # | Human step | When it happens | How Shufi detects it is done | Visual |
|---|---|---|---|---|
| 0 | **The yes** (one window, one button) | always, first | the button | none needed |
| 1 | Sign in to your Claude account | only if Claude Code is not signed in | the launcher re-checks `claude auth status` | **spec only**: `claude auth login` opens the browser in Terminal before Shufi has a page to show it on (spec A) |
| 2 | Sign in to Telegram Web (QR code from the phone) | only if Telegram Web in Chrome is not signed in | the server retries the bot step every 30 s for up to 10 min, no button | `setup/assets/guide/tg-signin.svg` (drawing, shown on the setup page while waiting); real screenshot: spec B |
| 3 | Send `/start` to the new bot and press "Yes, that is my code" | always, last | the page watches `access.json` for the code by itself and is brought forward when it appears | `setup/assets/guide/tg-pair.svg` (drawing, shown on the setup page); real screenshot: spec C |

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
- **Spec D (not made): the yes window and any macOS permission prompt.** If macOS asks for permission to control
  Chrome (Automation) or shows Chrome's own "allow Claude on web.telegram.org" prompt during a real run, that is a
  fourth human step. It has not been observed (see the branch report) and would need its own picture.
