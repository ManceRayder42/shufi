#!/bin/sh
# Install Shufi.command: double-click this file on a Mac to install Shufi.
# התקנת שופי: לחיצה כפולה על הקובץ הזה מתקינה את שופי ב-Mac.
#
# It explains in Hebrew (with an English line) what will happen, asks for a visible yes, then runs
# install.sh from this folder (when it sits next to bin/shufi) or from GitHub, then
# ~/.local/bin/shufi start. Nothing is installed before the yes. No sudo.
#
# Env (all optional): SHUFI_RAW_BASE (where install.sh comes from when this file is alone),
# SHUFI_LANG, SHUFI_NO_DIALOG=1 (skip the macOS yes/no window).

RAW_BASE="${SHUFI_RAW_BASE:-https://raw.githubusercontent.com/ManceRayder42/shufi/master}"
here=$(cd "$(dirname "$0")" 2>/dev/null && pwd)

if [ -t 1 ] && [ -z "${SHUFI_NO_CLEAR:-}" ]; then clear 2>/dev/null; fi

cat <<'TXT'

  שופי: התקנה בלחיצה אחת
  Shufi: one-click install

  מה יקרה עכשיו:
   1. נתקין את שופי, זיכרון שנשאר איתכם בין שיחות.
   2. אם חסר, נוריד רכיב עזר קטן (כ-60 מגה).
   3. אם Claude Code לא מותקן, נתקין אותו
      (ההתקנה הרשמית של Anthropic).
   4. תתבקשו להתחבר עם חשבון Claude.
      צריך מנוי Claude Pro או Max.
   5. ייפתח דף בדפדפן שילווה אתכם בהמשך.

  זמן משוער: 3 עד 6 דקות, בעיקר הורדות.
  לא צריך סיסמה של המחשב, ושום דבר לא נמחק.

  English: this installs Shufi, a small helper program if needed, and
  Claude Code if missing (Anthropic's own installer), then asks you to
  sign in with a Claude Pro or Max subscription. About 3 to 6 minutes.
  No password, nothing is deleted.

TXT

yes=0
if [ -z "${SHUFI_NO_DIALOG:-}" ] && [ "$(uname -s)" = Darwin ] && command -v osascript >/dev/null 2>&1; then
  # A native window shows Hebrew correctly even if this Terminal cannot do right-to-left text.
  r=$(osascript -e 'on run argv' \
    -e 'display dialog (item 1 of argv) buttons {"לא עכשיו", "התקן"} default button 2 cancel button 1 with title "שופי" giving up after 600' \
    -e 'end run' -- 'להתקין את שופי עכשיו? זה ייקח בערך 3 עד 6 דקות. אם Claude Code לא מותקן אצלכם, נתקין אותו (ההתקנה הרשמית של Anthropic). אחר כך תתחברו עם חשבון Claude (מנוי Pro או Max).' 2>&1)
  case $r in
    *'button returned:התקן'*) case $r in *'gave up:true'*) ;; *) yes=1 ;; esac ;;
    *'-128'*) yes=cancel ;;
  esac
fi
if [ "$yes" = 0 ]; then
  printf '  כדי להתחיל לחצו Enter. כדי לבטל סגרו את החלון הזה.\n  Press Enter to start. To cancel, close this window.\n\n  > '
  ans=""
  if IFS= read -r ans; then
    case $ans in '' | y | Y | yes | YES | Yes | כן | כ) yes=1 ;; esac
  fi
fi
if [ "$yes" != 1 ]; then
  printf '\n  לא התקנו כלום. אפשר לסגור את החלון הזה.\n  Nothing was installed. You can close this window.\n\n'
  exit 0
fi

printf '\n  מתחילים. אפשר לעקוב כאן אחרי ההתקדמות.\n  Starting. Progress shows here.\n\n'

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
  printf '  לא נמצא curl, אי אפשר להוריד.\n  curl is missing, cannot download.\n'
  rc=1
fi
if [ "$rc" = 0 ]; then
  "$HOME/.local/bin/shufi" start --background || rc=$?
fi

if [ "$rc" = 0 ]; then
  printf '\n  סיימנו! מסך ההגדרה נפתח בדפדפן.\n  אפשר לסגור את החלון הזה.\n\n  Done! The setup page opened in your browser. You can close this window.\n\n'
elif [ "$rc" = 3 ]; then
  printf '\n  ההתחברות ל-Claude לא הושלמה, אז עצרנו.\n  כשתרצו להמשיך, לחצו שוב לחיצה כפולה על הקובץ הזה.\n  אפשר לסגור את החלון.\n\n  Signing in did not finish, so setup stopped. Double-click this file again to continue. You can close this window.\n\n'
else
  printf '\n  משהו השתבש (קוד %s). ההודעה שלמעלה מסבירה מה.\n  אפשר לנסות שוב בלחיצה כפולה על הקובץ הזה.\n  אם זה חוזר, צלמו את החלון ושלחו למי שעוזר לכם.\n\n  Something went wrong (code %s); the message above says what. Double-click this file to try again.\n\n' "$rc" "$rc"
fi
exit "$rc"
