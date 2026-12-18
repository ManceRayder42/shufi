#!/bin/sh
# Install Shufi.command: double-click this file on a Mac to install Shufi.
#
# It explains in English what will happen, asks for a visible yes, then runs install.sh from
# this folder (when it sits next to bin/shufi) or from GitHub, then ~/.local/bin/shufi start.
# Nothing is installed before the yes. No sudo. After the install it builds the Jarvis folder (the
# second brain) with `shufi start --quick`, opens it in Finder, and prints two sentences.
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

if he; then
  cat <<'TXT'

  שופי: התקנה בלחיצה אחת

  מה יקרה עכשיו:
   1. נתקין את שופי, זיכרון שנשאר איתכם בין שיחות.
   2. אם חסר, נוריד רכיב עזר קטן (כ-60 מגה).
   3. אם Claude Code לא מותקן, נתקין אותו
      (ההתקנה הרשמית של Anthropic).
   4. אם צריך, תתחברו עם חשבון Claude (מנוי Pro או Max).
   5. ניצור בתיקיית הבית תיקייה בשם Jarvis: המוח השני שלכם,
      ונחבר כלי עזר חינמיים. שום דבר שלכם לא נמחק או נדרס.

  זמן משוער: 3 עד 6 דקות, בעיקר הורדות.
  לא צריך סיסמה של המחשב.

TXT
else
  cat <<'TXT'

  Shufi: one-click install

  What happens now:
   1. Shufi is installed: a memory that stays with you between chats.
   2. If it is missing, a small helper program is downloaded (about 60 MB).
   3. If Claude Code is not installed, it is installed
      (Anthropic's own official installer).
   4. If needed, you sign in with your Claude account
      (a Claude Pro or Max subscription).
   5. A folder named Jarvis is created in your home folder: your
      second brain. Free helper tools are connected. Nothing of
      yours is deleted or overwritten.

  About 3 to 6 minutes, mostly downloads.
  No computer password needed.

TXT
fi

yes=0
if [ -z "${SHUFI_NO_DIALOG:-}" ] && [ "$(uname -s)" = Darwin ] && command -v osascript >/dev/null 2>&1; then
  # A native window; it also shows Hebrew correctly even if this Terminal cannot do right-to-left text.
  if he; then
    b_no='לא עכשיו'; b_yes='התקן'; title='שופי'
    q='להתקין את שופי עכשיו? זה ייקח בערך 3 עד 6 דקות. נתקין אותו, ניצור את תיקיית Jarvis (המוח השני שלכם) ונחבר כלי עזר חינמיים. אם צריך, נתקין גם את Claude Code ותתחברו עם חשבון Claude (מנוי Pro או Max). שום דבר שלכם לא נמחק.'
  else
    b_no='Not now'; b_yes='Install'; title='Shufi'; b_he='עברית'
    q='Install Shufi now? It takes about 3 to 6 minutes. It installs Shufi, creates the Jarvis folder (your second brain) and connects free helper tools. If needed, Claude Code is installed too (Anthropic'"'"'s official installer) and you sign in with your Claude account (Pro or Max). Nothing of yours is deleted.'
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
  "$HOME/.local/bin/shufi" start --quick || rc=$?
fi
hub=""
if [ "$rc" = 0 ]; then
  hub=$(cat "$HOME/.jarvis-hub-path" 2>/dev/null)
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
    if he; then printf '\n  סיימנו! פתחנו לכם את אפליקציית Claude על תיקיית Jarvis: כתבו לה שלום, ומשם עובדים.\n  מהתיקייה הזו אפשר להרחיב את המערכת, וכל מה שצריך נמצא בה. אפשר לסגור את החלון הזה.\n\n'
    else printf '\n  Done! I opened the Claude app on your Jarvis folder: say hello there, and work from it.\n  From that folder you can extend your system, and everything you need is in it. You can close this window.\n\n'; fi
  elif he; then printf '\n  סיימנו! פתחנו לכם את תיקיית Jarvis. באפליקציית Claude לחצו על Code, ואז Open a folder ובחרו בה: כאן עובדים מעכשיו.\n  מהתיקייה הזו אפשר להרחיב את המערכת, וכל מה שצריך נמצא בה. אפשר לסגור את החלון הזה.\n\n'
  else printf '\n  Done! I opened your Jarvis folder. In the Claude app click Code, then Open a folder and choose it: that is where you work from now on.\n  From that folder you can extend your system, and everything you need is in it. You can close this window.\n\n'; fi
elif [ "$rc" = 3 ]; then
  if he; then printf '\n  ההתחברות ל-Claude לא הושלמה, אז עצרנו.\n  כשתרצו להמשיך, לחצו שוב לחיצה כפולה על הקובץ הזה.\n  אפשר לסגור את החלון.\n\n'
  else printf '\n  Signing in to Claude did not finish, so setup stopped.\n  To continue, double-click this file again.\n  You can close this window.\n\n'; fi
else
  if he; then printf '\n  משהו השתבש (קוד %s). ההודעה שלמעלה מסבירה מה.\n  אפשר לנסות שוב בלחיצה כפולה על הקובץ הזה.\n  אם זה חוזר, צלמו את החלון ושלחו למי שעוזר לכם.\n\n' "$rc"
  else printf '\n  Something went wrong (code %s). The message above says what.\n  Double-click this file to try again.\n  If it keeps happening, take a screenshot of this window and send it to whoever helps you.\n\n' "$rc"; fi
fi
exit "$rc"
