#!/bin/sh
# Install Shufi.command: double-click this file on a Mac to install Shufi.
#
# It explains in English what will happen, asks for a visible yes, then runs install.sh from
# this folder (when it sits next to bin/shufi) or from GitHub, then ~/.local/bin/shufi start.
# Nothing is installed before the yes. No sudo. After the install it builds the memory (in the
# folder they already work in, else a new Jarvis folder) with `shufi start --quick`, opens it in Finder, and prints one sentence.
# When Chrome with the Claude in Chrome extension is already there, the same yes also covers making a Telegram
# bot (`shufi start --quick --telegram`); the yes window says so. Without them, nothing about Telegram is shown.
# English by default. Hebrew only when asked: the macOS window has an "עברית" button, the Terminal
# prompt accepts h, or run it with SHUFI_LANG=he; then every line here, the setup messages and the
# page are Hebrew. There is one installer; no separate Hebrew file.
#
# Env (all optional): SHUFI_RAW_BASE (where install.sh comes from when this file is alone),
# SHUFI_LANG=he, SHUFI_NO_DIALOG=1 (skip the macOS yes/no window).

RAW_BASE="${SHUFI_RAW_BASE:-https://raw.githubusercontent.com/ManceRayder42/shufi/master}"
here=$(cd "$(dirname "$0")" 2>/dev/null && pwd)
case ${SHUFI_LANG:-} in he | en) export SHUFI_LANG ;; *) unset SHUFI_LANG ;; esac
he() { [ "${SHUFI_LANG:-}" = he ]; }

if [ -t 1 ] && [ -z "${SHUFI_NO_CLEAR:-}" ]; then clear 2>/dev/null; fi

# The same yes also makes the Telegram bot, but only when Chrome and the Claude in Chrome extension are already
# there (checked here, before anything is installed, with the same paths setup/botfather.mjs uses).
tg=0; mac=0
if [ "$(uname -s)" = Darwin ] && [ -z "${SHUFI_NO_TELEGRAM:-}" ]; then
  mac=1
  for d in "$HOME/Library/Application Support/Google/Chrome/Default" "$HOME/Library/Application Support/Google/Chrome"/Profile\ [0-9]*; do
    [ -d "$d/Extensions/fcoeoabgfenejglbffodgkkbkcdhcgfn" ] && tg=1
  done
  # a bot key that is already saved is never replaced, so there is nothing to offer
  if grep -q '^TELEGRAM_BOT_TOKEN=.\{10,\}' "$HOME/.claude/channels/telegram/.env" 2>/dev/null; then tg=0; mac=0; fi
fi

if he; then
  printf '\n  שופי: התקנה בלחיצה אחת\n\n  מה יקרה עכשיו:\n'
  printf '   1. נתקין את שופי, ואם חסר גם את Claude Code.\n   2. נבנה את הזיכרון בתיקייה שכבר עובדים בה.\n      אין תיקייה כזו? ניצור אחת בשם Jarvis.\n'
  if [ "$tg" = 1 ]; then printf '   3. ניצור לכם בוט בטלגרם.\n'; fi
  printf '  אם יבקשו, תתחברו לחשבון Claude (Pro או Max).\n  בערך 5 דקות. בלי סיסמה של המחשב.\n\n'
else
  printf '\n  Shufi: one-click install\n\n  What happens now:\n'
  printf '   1. Shufi is installed, and Claude Code if it is missing.\n   2. Its memory is built inside the folder you already work in.\n      No such folder? One named Jarvis is created.\n'
  if [ "$tg" = 1 ]; then printf '   3. A Telegram bot is created for you.\n'; fi
  printf '  If asked, sign in to your Claude account (Pro or Max).\n  About 5 minutes. No computer password.\n\n'
fi

yes=0
if [ -z "${SHUFI_NO_DIALOG:-}" ] && [ "$(uname -s)" = Darwin ] && command -v osascript >/dev/null 2>&1; then
  # A native window; it also shows Hebrew correctly even if this Terminal cannot do right-to-left text.
  if he; then
    b_no='לא עכשיו'; b_yes='התקן'; title='שופי'
    q='להתקין את שופי עכשיו? ייקח בערך 5 דקות. נתקין את שופי (ואת Claude Code אם חסר) ונבנה זיכרון בתיקייה שכבר עובדים בה, או בתיקייה חדשה בשם Jarvis אם אין כזו.'
    [ "$tg" = 1 ] && q="$q"' בנוסף ניצור לכם בוט בטלגרם, דרך הטלגרם שלכם ב-Chrome.'
    q="$q"' שום דבר שלכם לא נמחק.'
  else
    b_no='Not now'; b_yes='Install'; title='Shufi'; b_he='עברית'
    q='Install Shufi now? About 5 minutes. It installs Shufi (and Claude Code if missing) and builds its memory inside the folder you already work in, or in a new Jarvis folder if there is none.'
    [ "$tg" = 1 ] && q="$q"' It also creates a Telegram bot for you, using your Telegram in Chrome.'
    q="$q"' Nothing of yours is deleted.'
  fi
  # English default; a third button lets a Hebrew speaker switch before anything is installed.
  if he; then
    r=$(osascript -e 'on run argv' \
      -e 'display dialog (item 1 of argv) buttons {(item 2 of argv), (item 3 of argv)} default button 2 cancel button 1 with title (item 4 of argv) giving up after 600' \
      -e 'end run' -- "$q" "$b_no" "$b_yes" "$title" 2>&1)
  else
    r=$(osascript -e 'on run argv' \
      -e 'display dialog (item 1 of argv) buttons {(item 2 of argv), (item 5 of argv), (item 3 of argv)} default button 3 cancel button 1 with title (item 4 of argv) giving up after 600' \
      -e 'end run' -- "$q" "$b_no" "$b_yes" "$title" "$b_he" 2>&1)
  fi
  case $r in
    *'gave up:true'*) ;;
    *"button returned:$b_yes"*) yes=1 ;;
    *'button returned:עברית'*) yes=1; SHUFI_LANG=he; export SHUFI_LANG ;;
    *'-128'*) yes=cancel ;;
  esac
fi
if [ "$yes" = 0 ]; then
  if he; then
    printf '  כדי להתחיל לחצו Enter. כדי לבטל סגרו את החלון הזה.\n\n  > '
  else
    printf '  Press Enter to start. For Hebrew, type h and press Enter. To cancel, close this window.\n\n  > '
  fi
  ans=""
  if IFS= read -r ans; then
    case $ans in
      '' | y | Y | yes | YES | Yes | כן | כ) yes=1 ;;
      h | H | he | HE | He | עברית) yes=1; SHUFI_LANG=he; export SHUFI_LANG ;;
    esac
  fi
fi
if [ "$yes" != 1 ]; then
  if he; then printf '\n  לא התקנו כלום. אפשר לסגור את החלון הזה.\n\n'
  else printf '\n  Nothing was installed. You can close this window.\n\n'; fi
  exit 0
fi

if he; then printf '\n  מתחילים. אפשר לעקוב כאן אחרי ההתקדמות.\n\n'
else printf '\n  Starting. Progress shows here.\n\n'; fi

# The yes above covers installing Claude Code, so shufi does not ask a second time.
SHUFI_ASSUME_YES=1
SHUFI_NO_NEXT_HINT=1
export SHUFI_ASSUME_YES SHUFI_NO_NEXT_HINT

rc=0
if [ -n "$here" ] && [ -f "$here/install.sh" ] && [ -f "$here/bin/shufi" ]; then
  sh "$here/install.sh" --no-start || rc=$?
elif command -v curl >/dev/null 2>&1; then
  curl -fsSL --retry 2 "$RAW_BASE/install.sh" | sh -s -- --no-start || rc=$?
else
  if he; then printf '  לא נמצא curl, אי אפשר להוריד.\n'
  else printf '  curl is missing, cannot download.\n'; fi
  rc=1
fi
if [ "$rc" = 0 ]; then
  if [ "$tg" = 1 ]; then "$HOME/.local/bin/shufi" start --quick --telegram || rc=$?
  else "$HOME/.local/bin/shufi" start --quick || rc=$?; fi
fi
hub=""
if [ "$rc" = 0 ]; then
  hub=$(cat "$HOME/.jarvis-hub-path" 2>/dev/null)
  # The memory was built inside the folder they already work in: open that folder, not the memory in it.
  place=Jarvis
  if [ -f "$hub/.shufi-workspace" ]; then hub=$(dirname "$hub"); place=$(basename "$hub"); fi
  # Show the folder in Finder: the Claude app has no way to be told a folder, so this is the one thing left to do.
  # `claude --desktop` (Claude Code 2.1.285+, subscription sign-in) opens the Claude app on the current folder.
  # It refuses to run when its output is redirected, so it keeps this window's terminal as its output.
  # When that works there is nothing left to do; otherwise the folder is shown in Finder instead.
  desktop=0
  if [ -n "$hub" ] && [ -d "$hub" ] && [ -z "${SHUFI_NO_OPEN:-}" ]; then
    cl=$(command -v claude 2>/dev/null); [ -n "$cl" ] || cl="$HOME/.local/bin/claude"
    if [ -x "$cl" ] && (cd "$hub" && "$cl" --desktop 2>/dev/null); then desktop=1
    elif [ "$(uname -s)" = Darwin ]; then open "$hub" 2>/dev/null; fi
  fi
fi

if [ "$rc" = 0 ]; then
  if [ "${desktop:-0}" = 1 ]; then
    if he; then printf '\n  סיימנו! פתחנו את אפליקציית Claude על תיקיית %s: כתבו לה שלום.\n' "$place"
    else printf '\n  Done! I opened the Claude app on your %s folder: say hello there.\n' "$place"; fi
  elif he; then printf '\n  סיימנו! פתחנו את תיקיית %s. באפליקציית Claude לחצו Code, ואז Open a folder ובחרו בה.\n' "$place"
  else printf '\n  Done! I opened your %s folder. In the Claude app click Code, then Open a folder and choose it.\n' "$place"; fi
  if [ "$tg" = 1 ] && [ -f "${SHUFI_HOME:-$HOME/.shufi}/.telegram-started" ]; then
    if he; then printf '  את טלגרם מסיימים בדף שנפתח בדפדפן.\n'
    else printf '  Finish Telegram on the page that opened in your browser.\n'; fi
  elif [ "$mac" = 1 ] && [ "$tg" = 0 ]; then
    if he; then printf '  בוט טלגרם אפשר להוסיף אחר כך מדף ההגדרה (צריך Chrome עם התוסף Claude in Chrome).\n'
    else printf '  A Telegram bot can be added later on the setup page (needs Chrome with the Claude in Chrome extension).\n'; fi
  fi
  if he; then printf '  אפשר לסגור את החלון הזה.\n\n'; else printf '  You can close this window.\n\n'; fi
elif [ "$rc" = 3 ]; then
  if he; then printf '\n  ההתחברות ל-Claude לא הושלמה, אז עצרנו. כדי להמשיך, לחצו שוב לחיצה כפולה על הקובץ.\n\n'
  else printf '\n  Signing in to Claude did not finish, so setup stopped. To continue, double-click this file again.\n\n'; fi
else
  if he; then printf '\n  משהו השתבש (קוד %s). ההודעה שלמעלה מסבירה מה. אפשר לנסות שוב בלחיצה כפולה על הקובץ.\n\n' "$rc"
  else printf '\n  Something went wrong (code %s). The message above says what. Double-click this file to try again.\n\n' "$rc"; fi
fi
exit "$rc"
