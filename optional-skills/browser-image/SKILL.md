---
name: browser-image
description: Make an image with the Gemini or ChatGPT website, driven through the person's own logged-in Chrome (Claude Code's Chrome integration), so it uses their existing subscription and no API key. Use when they ask for an image/illustration/logo/visual and have no image key set up, or say "use my Gemini", "use my ChatGPT", "make it in the browser", "generate it through my account", "ליצור תמונה דרך הדפדפן", "עם החשבון שלי ב-Gemini". Not for bulk or automated generation, and not when an image API key already works (use nano-banana or media-gen then).
---

# browser-image: images from Gemini or ChatGPT, through your own browser

Original to this project (MIT). Nothing is borrowed. It uses a feature Claude Code already has, the
Chrome integration (`claude --chrome`, the "Claude in Chrome" extension), to type your prompt into the
Gemini or ChatGPT website, where you are already signed in, and save the picture it makes. No API key, no extra cost:
it is your own subscription, or the site's free tier, and the site's own limits apply.

## Honest limits (say them before starting, in one or two lines)

- Needs **Google Chrome**, the **Claude in Chrome** extension (Chrome Web Store, from Anthropic) and a
  Claude Code session with the Chrome tools on. You must already be **signed in** to Gemini
  (`gemini.google.com`) or ChatGPT (`chatgpt.com`) in that Chrome. Never ask for or type a password.
- It acts like a person using the site. Daily image limits, queues, "try again later" and content rules
  are the site's, not ours. Sites change their buttons; read the page each time, never assume a label.
- Automating a website may be against that site's terms. So: one image at a time, with the person asking
  for it, never in a loop or in bulk, never to get around a limit. If a site shows a block or a captcha,
  stop and tell them.
- Gemini and ChatGPT may add a watermark or hidden provenance data to images. Do not remove it.
- Slower than an API (about a minute per image) and it can fail halfway. The fallback below always exists.
- It cannot see a login or a payment page for them. If the site asks to sign in, they do it themselves.

## Step 0: are the Chrome tools here?

Look for the tools named `mcp__claude-in-chrome__*` (for example `tabs_context_mcp`, `navigate`,
`read_page`, `get_page_text`, `computer`). 

- Present: go to Step 1.
- Missing: this session simply started without them. Do not stop. Run the job in a fresh process that has
  them, from the same folder: `claude -p --chrome "<the Step 1-5 job, with the prompt>"`. If that says the
  extension is not connected, go to the Fallback.

## Step 1: pick the site and the prompt

- Gemini by default (`https://gemini.google.com/app`). ChatGPT (`https://chatgpt.com/`) if they say so or
  if Gemini is not signed in and ChatGPT is.
- Ask at most one question, only if the idea is too vague to draw. Otherwise write the prompt yourself:
  subject, style, colours, aspect (square, wide, tall), and "no text in the image" unless text is wanted.
  Keep the person's own words in it.
- Note the output folder: `images/` inside the folder you are working in (create it). Name the file
  `<short-topic>-<YYYYMMDD-HHMM>.png`; never overwrite an existing file.

## Step 2: open the site

1. `tabs_context_mcp`, then open a **new tab** (`tabs_create_mcp`) and `navigate` to the site. Never reuse
   or touch the person's other tabs.
2. Read the page (`read_page` or `get_page_text`). If you see a "Sign in" button or a login form instead of a
   prompt box: stop. Tell them: "Sign in to Gemini in your Chrome, then say continue." Wait. Do not click
   Sign in for them.
3. If a consent or welcome dialog covers the page, a plain "Got it" or "Close" is fine. Anything about
   payment, upgrading or sharing data: leave it and tell them.

## Step 3: ask for the image

- Gemini: if the tools menu has an image option (named like "Create image" or "Image"), choose it; otherwise
  just begin the prompt with "Generate an image of". Click the prompt box, type the prompt, send.
- ChatGPT: open the plus / tools menu and pick the image option if one is offered; otherwise begin the
  prompt with "Create an image of". Type, send.
- Type the prompt only. Never paste the person's private files or other tabs' text into it.

## Step 4: wait, then check the result

- Wait up to 2 minutes, re-reading the page every 10 to 15 seconds. A picture is done when an image appears
  in the reply and the "stop" button is gone.
- If the site says it cannot make that image, hit a limit, or asks to try later: report its words as they are,
  do not retry more than once, and go to the Fallback.
- Look at the image (screenshot the reply). If it is clearly wrong (wrong subject, garbled text), say so and
  offer one revised prompt, not a loop.

## Step 5: save it

1. Open the image's own download control (hover the image; a download icon or "Download" in its menu).
   Click it. Chrome saves the file, usually into `~/Downloads`.
2. Find it: the newest image file in `~/Downloads` modified in the last two minutes (`ls -t`). Check that
   it is an image (`file`), then `mv` it to `images/<name>`. Move only that one file, nothing else.
3. If there is no download control, or the file does not appear, take a screenshot of the picture only as a last
   resort and say it is a screenshot, lower in quality.
4. Tell the person the file path, the site used, and the exact prompt, in two lines. Close the tab you opened.

## Fallback (always say what you tried)

If Chrome, the extension or the sign-in is missing, or the site refused: do not report a dead end.

1. Say which step failed in one line, and give the single fix (install the extension from the Chrome Web
   Store, or sign in once).
2. Meanwhile offer these, cheapest first: the prompt you wrote, so they can paste it into the site by hand
   and drop the saved file into `images/`; the `nano-banana` skill (Gemini API, has a free tier, needs a
   key); `media-gen` (paid fal.ai key); or the Higgsfield skills (a Higgsfield account).
3. Never invent an image or a file path. If nothing was saved, say so.
