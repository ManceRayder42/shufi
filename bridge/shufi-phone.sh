#!/bin/sh
# shufi-phone.sh: keeps one Claude Code session running with the Telegram channel on, so a person can
# message their assistant from the phone without leaving a Terminal window open.
#
# The setup page installs this as a macOS LaunchAgent (label ai.shufi.phone; launchd starts it at login and
# starts it again if it stops). Nothing runs it until the person presses "Connect my phone".
#
# How it stays up with no window: Claude Code's channel session is the interactive one, so it needs a
# terminal. `script` (part of macOS) gives it a private one, and a never-ending `tail -f /dev/null` keeps
# that terminal's input open. No tmux, no Homebrew. Output is thrown away; Claude Code keeps its own logs.
#
# Pause without removing: create the file `.phone-off` in the memory folder. Remove for good: the setup
# page's "Turn off", or `launchctl bootout gui/$(id -u)/ai.shufi.phone` and delete
# ~/Library/LaunchAgents/ai.shufi.phone.plist.
#
# Stopping: launchd sends TERM to this script; it then ends the whole session tree (`script` puts claude in a
# session of its own, so launchd alone would miss it). Checked in test/phone.test.mjs.
#
# This is the only process that may poll the bot: the plugin is switched on by --settings below and nowhere
# else (Telegram allows one getUpdates consumer per bot; a second one silently eats messages).
set -u
HOME_DIR="${HOME:-$(cd ~ && pwd)}"
export PATH="$HOME_DIR/.shufi/bun/bin:$HOME_DIR/.local/bin:$HOME_DIR/.bun/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export LANG="${LANG:-en_US.UTF-8}"

DIR="$HOME_DIR/.shufi/phone"
LOG="$DIR/phone.log"
mkdir -p "$DIR"
say_log() { printf '%s %s\n' "$(date '+%F %T')" "$*" >>"$LOG"; }

hub="${JARVIS_HUB:-}"
if [ -z "$hub" ] && [ -f "$HOME_DIR/.jarvis-hub-path" ]; then hub=$(tr -d '\r\n' <"$HOME_DIR/.jarvis-hub-path"); fi
if [ -z "$hub" ]; then
  if [ -d "$HOME_DIR/jarvis-hub" ] && [ ! -d "$HOME_DIR/Jarvis" ]; then hub="$HOME_DIR/jarvis-hub"; else hub="$HOME_DIR/Jarvis"; fi
fi
case $hub in "~"/*) hub="$HOME_DIR/${hub#\~/}" ;; esac
[ -d "$hub" ] || { say_log "memory folder $hub not found; stopping"; exit 0; }

if [ -f "$hub/.phone-off" ]; then say_log "paused ($hub/.phone-off exists); not starting"; exit 0; fi
if ! grep -q '^TELEGRAM_BOT_TOKEN=.\{10,\}' "$HOME_DIR/.claude/channels/telegram/.env" 2>/dev/null; then
  say_log "no bot token yet; not starting"; exit 0
fi
claude_bin=$(command -v claude 2>/dev/null)
[ -n "$claude_bin" ] || { say_log "claude not found on PATH"; exit 1; }
command -v bun >/dev/null 2>&1 || say_log "warning: bun not found; the Telegram plugin may not start"

PLUGIN="telegram@claude-plugins-official"
say_log "starting Claude Code with the Telegram channel in $hub"
cd "$hub" || exit 1

tree() { for c in $(ps -Ao pid=,ppid= | awk -v p="$1" '$2==p {print $1}'); do tree "$c"; echo "$c"; done; }
kill_tree() { for p in $(tree $$); do kill "$p" 2>/dev/null; done; }
trap 'kill_tree; say_log "stopped"; exit 0' TERM INT HUP

# `script` keeps running while its input stays open, so when claude ends the inner wrapper below closes the
# input (ends the `tail`); without that a crashed session would look alive and launchd would never restart it.
cat >"$DIR/run-claude.sh" <<'INNER'
#!/bin/sh
"$@"
rc=$?
for t in $(ps -Ao pid=,ppid=,command= | awk -v p="$SHUFI_PHONE_MAIN" '$2==p && /tail -f/ {print $1}'); do kill "$t" 2>/dev/null; done
exit $rc
INNER
export SHUFI_PHONE_MAIN=$$
# default permission mode: anything that needs a yes is sent to the phone as a button
tail -f /dev/null | script -q /dev/null /bin/sh "$DIR/run-claude.sh" "$claude_bin" --channels "plugin:$PLUGIN" \
  --settings "{\"enabledPlugins\":{\"$PLUGIN\":true}}" >/dev/null 2>&1 &
wait $!
rc=$?
kill_tree
say_log "session ended (code $rc); launchd will start it again"
exit 1
