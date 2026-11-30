#!/usr/bin/env bash
# Install the local voice (Chatterbox) for the local-voice skill.
#   install.sh          print the plan, change nothing, exit 2
#   install.sh --yes    do it
#   install.sh --yes --no-prefetch   skip the model download (it then happens on first use)
# Exit codes: 0 ok, 2 needs --yes, 3 unsupported hardware, 4 uv missing.
set -euo pipefail

CB_HOME="${CHATTERBOX_HOME:-$HOME/.local/share/chatterbox}"
BIN_DIR="${SHUFI_BIN_DIR:-$HOME/.local/bin}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

case "$CB_HOME" in /*) ;; *) CB_HOME="$PWD/$CB_HOME" ;; esac
case "$BIN_DIR" in /*) ;; *) BIN_DIR="$PWD/$BIN_DIR" ;; esac
VENV="$CB_HOME/venv"

YES=0
PREFETCH=1
for a in "$@"; do
  case "$a" in
    --yes) YES=1 ;;
    --no-prefetch) PREFETCH=0 ;;
    -h|--help) sed -n '2,6p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "Unknown option: $a" >&2; exit 64 ;;
  esac
done

# Prints "mac" (Apple Silicon), "nvidia", or nothing. Never fails.
detect_hw() {
  if [ "$(uname -s 2>/dev/null || true)" = "Darwin" ]; then
    if [ "$(uname -m 2>/dev/null || true)" = "arm64" ] || [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" = "1" ]; then
      echo mac
      return 0
    fi
  fi
  if command -v nvidia-smi >/dev/null 2>&1 && nvidia-smi >/dev/null 2>&1; then
    echo nvidia
    return 0
  fi
  return 0
}

HW="$(detect_hw)"

if [ "$YES" -ne 1 ]; then
  cat <<PLAN
Local voice (Chatterbox) - plan. Nothing has been changed.

  What:   the Chatterbox text-to-speech engine (chatterbox-tts 0.1.7 from PyPI)
          and its model weights (from Hugging Face, ResembleAI/chatterbox), in a
          private Python 3.11 environment. uv may fetch Python 3.11 if you have none.
  Where:  $CB_HOME
          command: $BIN_DIR/shufi-say
          model cache: ~/.cache/huggingface
  Size:   about 3.6 GB on an Apple Silicon Mac, about 6 GB on NVIDIA Linux
  Time:   about 20 minutes, mostly the model download
  Needs:  Apple Silicon Mac or an NVIDIA GPU, and uv (https://docs.astral.sh/uv/)
  Notes:  - Chatterbox is retired upstream (August 2026): it works, nobody maintains it.
          - Every audio file carries Resemble AI's imperceptible Perth watermark.
          - Hebrew is NOT included. It is a separate opt-in (install-hebrew.sh).

PLAN
  case "$HW" in
    mac)    echo "  This machine: Apple Silicon, supported." ;;
    nvidia) echo "  This machine: NVIDIA GPU, supported." ;;
    *)      echo "  This machine: NOT supported (needs Apple Silicon or an NVIDIA GPU)." ;;
  esac
  echo
  echo "To go ahead, run again with --yes."
  exit 2
fi

if [ -z "$HW" ]; then
  echo "This computer is not supported: the local voice needs an Apple Silicon Mac or a machine with an NVIDIA GPU." >&2
  echo "Nothing was installed. (Intel Macs and CPU-only machines are too slow for this model.)" >&2
  exit 3
fi

if ! command -v uv >/dev/null 2>&1; then
  echo "uv is needed and was not found. It is not installed for you." >&2
  echo "Get it from https://docs.astral.sh/uv/ and run this again." >&2
  exit 4
fi

mkdir -p "$CB_HOME" "$BIN_DIR"

if [ ! -x "$VENV/bin/python" ]; then
  echo "Creating the Python 3.11 environment..."
  uv venv --python 3.11 "$VENV"
else
  echo "Environment already there: $VENV"
fi

echo "Installing chatterbox-tts 0.1.7 (and setuptools<81, which the watermark package needs)..."
uv pip install --python "$VENV/bin/python" "chatterbox-tts==0.1.7" "setuptools<81"

cp "$SCRIPT_DIR/shufi_say.py" "$CB_HOME/shufi_say.py"

WRAPPER="$BIN_DIR/shufi-say"
{
  echo '#!/usr/bin/env bash'
  echo '# Written by the Shufi local-voice installer.'
  echo 'export HF_HUB_DISABLE_XET=1'
  printf 'exec %q %q "$@"\n' "$VENV/bin/python" "$CB_HOME/shufi_say.py"
} > "$WRAPPER"
chmod +x "$WRAPPER"

if [ "$PREFETCH" -eq 1 ]; then
  echo "Downloading the model (about 3.2 GB, this is the long part)..."
  HF_HUB_DISABLE_XET=1 "$VENV/bin/python" "$CB_HOME/shufi_say.py" --prefetch
else
  echo "Skipped the model download; it will happen on first use."
fi

echo
echo "Done."
echo "  environment: $VENV"
echo "  command:     $WRAPPER"
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) echo "  $BIN_DIR is not on your PATH. Add it with:"
     echo "    echo 'export PATH=\"$BIN_DIR:\$PATH\"' >> ~/.zshrc" ;;
esac
echo "Try: shufi-say \"Hello from my own computer.\""
