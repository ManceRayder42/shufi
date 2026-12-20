#!/bin/sh
# Shufi installer for macOS and Linux (arm64 and x64). On Windows, install.ps1 runs it in Git Bash.
#
#   curl -fsSL https://raw.githubusercontent.com/ManceRayder42/shufi/master/install.sh | sh
#
# What it does, and all of it:
#   1. Puts the `shufi` launcher (bin/shufi) in ~/.local/bin, creating that folder if needed.
#   2. If ~/.local/bin is not on your PATH, appends one export line to your shell's startup
#      file (never twice) and tells you which file.
#   3. Runs ~/.local/bin/shufi start (by absolute path: this shell has not re-read its startup
#      file), which installs whatever is missing (a small helper program, Claude Code after
#      asking you, the Shufi plugin) and opens the setup screen. Skip with --no-start or
#      SHUFI_NO_START=1. Claude Code needs a Claude Pro or Max subscription sign-in.
# No sudo. Nothing else on the machine is touched here.
#
# Environment: SHUFI_RAW_BASE (where bin/shufi is fetched from when this script is piped);
# SHUFI_LANG=he or --he: Hebrew messages (English otherwise, never from the OS locale);
# SHUFI_ASSUME_YES=1 is passed on to `shufi start` (allows installing Claude Code without a
# question); SHUFI_NO_NEXT_HINT=1 hides the "Next:" line after --no-start.
# Run from a checkout (`sh install.sh`) it installs that checkout's bin/shufi instead.

# Same rule as bin/shufi: English unless asked for Hebrew (--he or SHUFI_LANG=he).
detect_lang() {
  for a in "$@"; do
    case $a in --he) SHUFI_LANG=he ;; esac
  done
  case ${SHUFI_LANG:-} in he | en) export SHUFI_LANG ;; *) unset SHUFI_LANG ;; esac
}
msg() { if [ "${SHUFI_LANG:-}" = he ]; then printf '%s' "$1"; else printf '%s' "$2"; fi; }

main() {
  detect_lang "$@"
  RAW_BASE="${SHUFI_RAW_BASE:-https://raw.githubusercontent.com/ManceRayder42/shufi/master}"
  no_start="${SHUFI_NO_START:-}"
  for a in "$@"; do
    case $a in
      --no-start) no_start=1 ;;
      --he) ;; # read by detect_lang
      -h | --help) sed -n '2,20p' "$0" 2>/dev/null | sed 's/^# \{0,1\}//'; exit 0 ;;
      *) printf 'install.sh: unknown option %s\n' "$a" >&2; exit 2 ;;
    esac
  done

  case $(uname -s) in
    Darwin | Linux | MINGW* | MSYS* | CYGWIN*) ;;
    *) printf 'install.sh: %s is not supported. Use macOS, Linux or Windows.\n' "$(uname -s)" >&2; exit 1 ;;
  esac
  # WSL: the Claude app on Windows never sees what is installed inside WSL. Point to the Windows installer.
  if [ -z "${SHUFI_ALLOW_WSL:-}" ] && [ ! -f "$HOME/.shufi/.allow-wsl" ] && { [ -n "${WSL_DISTRO_NAME:-}" ] || [ -e /proc/sys/fs/binfmt_misc/WSLInterop ] || [ -e /run/WSL ]; }; then
    printf '%s\n  irm https://raw.githubusercontent.com/ManceRayder42/shufi/master/install.ps1 | iex\n%s\n' \
      "$(msg 'זה WSL. אפליקציית Claude ב-Windows לא רואה מה שמותקן כאן. פתחו PowerShell (לא את חלון ה-WSL) והריצו:' 'This is WSL. The Claude app on Windows cannot see what is installed here. Open PowerShell (not this WSL window) and run:')" \
      "$(msg 'משתמשים ב-Claude Code בתוך WSL בכוונה? הריצו שוב עם SHUFI_ALLOW_WSL=1.' 'Using Claude Code inside WSL on purpose? Run this again with SHUFI_ALLOW_WSL=1.')" >&2
    exit 7
  fi
  if [ -z "${HOME:-}" ] || [ ! -d "$HOME" ]; then
    printf 'install.sh: HOME is not set to a folder.\n' >&2
    exit 1
  fi

  BIN_DIR="$HOME/.local/bin"
  changed=""

  # A checkout next to this script wins; when piped from curl, $0 is just "sh".
  here=""
  if [ "$(basename "$0")" = install.sh ]; then
    d=$(cd "$(dirname "$0")" 2>/dev/null && pwd)
    if [ -n "$d" ] && [ -f "$d/bin/shufi" ]; then here=$d; fi
  fi

  if [ ! -d "$BIN_DIR" ]; then
    mkdir -p "$BIN_DIR" || { printf 'install.sh: cannot create %s\n' "$BIN_DIR" >&2; exit 1; }
    changed="$changed
  created $BIN_DIR"
  fi

  tmp="$BIN_DIR/.shufi.$$"
  if [ -n "$here" ]; then
    cp "$here/bin/shufi" "$tmp" || { printf 'install.sh: cannot copy %s/bin/shufi\n' "$here" >&2; exit 1; }
  elif command -v curl >/dev/null 2>&1; then
    curl -fsSL --retry 2 -o "$tmp" "$RAW_BASE/bin/shufi" || { rm -f "$tmp"; printf 'install.sh: download failed: %s/bin/shufi\n' "$RAW_BASE" >&2; exit 1; }
  elif command -v wget >/dev/null 2>&1; then
    wget -q -O "$tmp" "$RAW_BASE/bin/shufi" || { rm -f "$tmp"; printf 'install.sh: download failed: %s/bin/shufi\n' "$RAW_BASE" >&2; exit 1; }
  else
    printf 'install.sh: need curl or wget.\n' >&2
    exit 1
  fi
  if ! sh -n "$tmp" 2>/dev/null || ! grep -q '^# shufi: the Shufi launcher' "$tmp"; then
    rm -f "$tmp"
    printf 'install.sh: what was fetched is not the Shufi launcher; nothing installed.\n' >&2
    exit 1
  fi
  chmod 755 "$tmp"
  mv "$tmp" "$BIN_DIR/shufi" || { rm -f "$tmp"; printf 'install.sh: cannot write %s/shufi\n' "$BIN_DIR" >&2; exit 1; }
  changed="$changed
  wrote $BIN_DIR/shufi"

  # PATH: only when ~/.local/bin is missing from it, and only once.
  case ":$PATH:" in
    *":$BIN_DIR:"*) path_note="$(msg "$BIN_DIR כבר ברשימת המסלולים (PATH) שלכם, לא שינינו שום קובץ הגדרות." "$BIN_DIR is already on your PATH; no shell startup file was changed.")" ;;
    *)
      shell_name=$(basename "${SHELL:-/bin/sh}")
      line='export PATH="$HOME/.local/bin:$PATH"'
      case $shell_name in
        zsh) rc="$HOME/.zshrc" ;;
        bash) if [ "$(uname -s)" = Darwin ]; then rc="$HOME/.bash_profile"; else rc="$HOME/.bashrc"; fi ;;
        fish) rc="$HOME/.config/fish/config.fish"; line='fish_add_path -g "$HOME/.local/bin"' ;;
        *) rc="$HOME/.profile" ;;
      esac
      if [ -f "$rc" ] && grep -q '\.local/bin' "$rc"; then
        path_note="$(msg "הקובץ $rc כבר מכיר את ~/.local/bin, לא שינינו אותו. חלונות טרמינל חדשים ימצאו את shufi." "$rc already mentions ~/.local/bin; left it alone. New terminal windows will find shufi.")"
      else
        mkdir -p "$(dirname "$rc")"
        printf '\n# Added by the Shufi installer\n%s\n' "$line" >>"$rc" || { printf 'install.sh: cannot write %s\n' "$rc" >&2; exit 1; }
        path_note="$(msg "הוספנו את ~/.local/bin לקובץ $rc. חלונות טרמינל חדשים ימצאו את shufi." "added ~/.local/bin to your PATH in $rc. New terminal windows will find shufi.")"
        changed="$changed
  appended one PATH line to $rc"
      fi
      ;;
  esac

  printf '\n%s\nChanged:%s\n%s\n' "$(msg 'שופי הותקן.' 'Shufi launcher installed.')" "$changed" "$path_note"

  if [ -n "$no_start" ]; then
    # absolute path: the shell that ran this has not re-read its startup file, so a bare `shufi` may not be found
    [ -n "${SHUFI_NO_NEXT_HINT:-}" ] || printf '\n%s %s/shufi start\n' "$(msg 'הצעד הבא:' 'Next:')" "$BIN_DIR"
    exit 0
  fi
  printf '\n%s\n\n' "$(msg 'מתחילים את ההגדרה...' 'Starting setup...')"
  if [ ! -t 0 ]; then exec 0</dev/null; fi
  exec "$BIN_DIR/shufi" start
}

main "$@"
