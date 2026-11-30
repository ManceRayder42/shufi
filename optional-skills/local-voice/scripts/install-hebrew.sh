#!/usr/bin/env bash
# Optional Hebrew add-on for the local-voice skill (vowel marks via dicta-onnx).
#   install-hebrew.sh          print the notice, change nothing, exit 2
#   install-hebrew.sh --yes    install it
# Exit codes: 0 ok, 2 needs --yes, 5 install.sh has not been run.
set -euo pipefail

CB_HOME="${CHATTERBOX_HOME:-$HOME/.local/share/chatterbox}"
case "$CB_HOME" in /*) ;; *) CB_HOME="$PWD/$CB_HOME" ;; esac
VENV="$CB_HOME/venv"
DICTA_DIR="$CB_HOME/dicta"
MODEL_NAME="dicta-1.0.int8.onnx"
MODEL_URL="https://github.com/thewh1teagle/dicta-onnx/releases/download/model-files-v1.0/dicta-1.0.int8.onnx"

YES=0
for a in "$@"; do
  case "$a" in
    --yes) YES=1 ;;
    -h|--help) sed -n '2,5p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "Unknown option: $a" >&2; exit 64 ;;
  esac
done

notice() {
  cat <<NOTICE
Hebrew voice - opt-in notice. Read before you say yes.

Chatterbox needs Hebrew text with vowel marks (nikud). This add-on adds that step.
Shufi does not ship any of it; you would download it yourself:

  1. The Python package dicta-onnx 1.0.9 (from PyPI). It has no license file, so
     its terms are unclear (no license is stated anywhere: not in the repo, not on PyPI).
  2. A model file, $MODEL_NAME (about 307 MB), from the package author's GitHub
     release: $MODEL_URL
     It is an ONNX conversion of Dicta's model dictabert-large-char-menaked, which is
     licensed CC-BY-4.0. If you publish audio or anything derived from it, credit Dicta.

It is your own download, onto your own machine, into: $DICTA_DIR
NOTICE
}

if [ "$YES" -ne 1 ]; then
  notice
  echo
  echo "Nothing has been downloaded or changed. To go ahead, run again with --yes."
  exit 2
fi

if [ ! -x "$VENV/bin/python" ]; then
  echo "The local voice is not installed yet: run install.sh first." >&2
  exit 5
fi
if ! command -v uv >/dev/null 2>&1; then
  echo "uv is needed and was not found. Get it from https://docs.astral.sh/uv/ and run this again." >&2
  exit 4
fi

mkdir -p "$DICTA_DIR"

echo "Installing dicta-onnx 1.0.9..."
uv pip install --python "$VENV/bin/python" "dicta-onnx==1.0.9"

if [ -f "$DICTA_DIR/$MODEL_NAME" ]; then
  echo "Model file already there: $DICTA_DIR/$MODEL_NAME"
else
  echo "Downloading the model file (about 307 MB)..."
  curl -fL --retry 3 -o "$DICTA_DIR/$MODEL_NAME.part" "$MODEL_URL"
  mv "$DICTA_DIR/$MODEL_NAME.part" "$DICTA_DIR/$MODEL_NAME"
fi

{
  echo "Hebrew opt-in recorded on $(date '+%Y-%m-%d %H:%M:%S')"
  echo
  notice
} > "$DICTA_DIR/OPT-IN.txt"

echo
echo "Done. Hebrew now works: shufi-say --lang he \"...\""
