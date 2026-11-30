#!/bin/sh
# התקנת שופי: לחיצה כפולה על הקובץ הזה ב-Mac מתקינה את שופי, עם הסברים בעברית.
# Hebrew double-click installer. It only runs the sibling "Install Shufi.command" with
# SHUFI_LANG=he (same flow, every line in Hebrew); alone, it fetches that file from GitHub.
# To drop the Hebrew installer: delete this file, its line in README.md and its test.
RAW_BASE="${SHUFI_RAW_BASE:-https://raw.githubusercontent.com/ManceRayder42/shufi/master}"
here=$(cd "$(dirname "$0")" 2>/dev/null && pwd)
SHUFI_LANG=he
export SHUFI_LANG
if [ -n "$here" ] && [ -f "$here/Install Shufi.command" ]; then
  exec sh "$here/Install Shufi.command" "$@"
fi
if command -v curl >/dev/null 2>&1; then
  t=$(mktemp "${TMPDIR:-/tmp}/shufi-install.XXXXXX") || exit 1
  if curl -fsSL --retry 2 -o "$t" "$RAW_BASE/Install%20Shufi.command"; then
    sh "$t" "$@"; rc=$?; rm -f "$t"; exit "$rc"
  fi
  rm -f "$t"
fi
printf '\n  לא הצלחנו למצוא את קובץ ההתקנה. הורידו את ה-ZIP המלא ונסו שוב.\n\n'
exit 1
