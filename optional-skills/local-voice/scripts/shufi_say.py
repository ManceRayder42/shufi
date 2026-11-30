#!/usr/bin/env python3
"""shufi-say: speak text aloud with Chatterbox, locally.

Original code for the Shufi local-voice skill (MIT). It only calls the public
chatterbox-tts package that install.sh puts in a private environment.

    shufi-say "Hello"                       -> ./shufi-say-YYYYmmdd-HHMMSS.wav
    shufi-say --lang es -o hola.wav "Hola"
    shufi-say --voice my-sample.wav "..."   (a file you already have; never records)
    echo "text" | shufi-say -
    shufi-say --prefetch                    (download the model, then exit)

Exit codes: 0 ok, 2 bad usage or a missing input file, 3 unsupported hardware,
6 Hebrew helper not installed.

Heavy imports (torch, chatterbox) happen inside functions, after the cheap
checks, so those checks work without the engine installed.
"""
import argparse
import os
import re
import sys
from datetime import datetime

os.environ.setdefault("HF_HUB_DISABLE_XET", "1")

CB_HOME = os.path.abspath(os.path.expanduser(
    os.environ.get("CHATTERBOX_HOME") or "~/.local/share/chatterbox"))
DICTA_MODEL = os.path.join(CB_HOME, "dicta", "dicta-1.0.int8.onnx")

EXIT_USAGE = 2
EXIT_HARDWARE = 3
EXIT_NO_HEBREW = 6

MAX_CHUNK_CHARS = 300


def fail(code, message):
    print("shufi-say: " + message, file=sys.stderr)
    sys.exit(code)


def split_text(text, limit=MAX_CHUNK_CHARS):
    """Cut text into pieces of at most `limit` characters, at sentence ends
    where possible, so a long paragraph is spoken piece by piece."""
    pieces = []
    for para in re.split(r"\n\s*\n", text.strip()):
        sentences = re.split(r"(?<=[.!?…])\s+", " ".join(para.split()))
        current = ""
        for sentence in sentences:
            if not sentence:
                continue
            while len(sentence) > limit:
                cut = sentence.rfind(" ", 0, limit)
                cut = cut if cut > 0 else limit
                if current:
                    pieces.append(current)
                    current = ""
                pieces.append(sentence[:cut].strip())
                sentence = sentence[cut:].strip()
            if current and len(current) + 1 + len(sentence) > limit:
                pieces.append(current)
                current = sentence
            else:
                current = (current + " " + sentence).strip()
        if current:
            pieces.append(current)
    return [p for p in pieces if p]


def pick_device():
    forced = os.environ.get("SHUFI_SAY_DEVICE", "").strip().lower()
    if forced:
        return forced
    try:
        import torch
    except ImportError:
        fail(EXIT_HARDWARE, "the engine is not installed here. Run the local-voice install.sh first.")
    mps = getattr(torch.backends, "mps", None)
    if mps is not None and mps.is_available():
        return "mps"
    if torch.cuda.is_available():
        return "cuda"
    fail(EXIT_HARDWARE, "this computer needs Apple Silicon or an NVIDIA GPU to run the local voice.")


def load_model(device):
    from chatterbox.mtl_tts import ChatterboxMultilingualTTS
    return ChatterboxMultilingualTTS.from_pretrained(device)


def add_hebrew_marks(text):
    from dicta_onnx import Dicta
    return Dicta(DICTA_MODEL).add_diacritics(text)


def read_text(args, parser):
    if args.text is None or args.text == "-":
        if args.text is None and sys.stdin.isatty():
            parser.error("give the text to speak, or '-' to read it from stdin")
        text = sys.stdin.read()
    else:
        text = args.text
    if not text.strip():
        parser.error("there is no text to speak")
    return text


def speak(text, lang, voice, out_path):
    import torch
    import torchaudio

    device = pick_device()
    model = load_model(device)

    pieces = split_text(text)
    gap = torch.zeros(1, int(model.sr * 0.25))
    parts = []
    for i, piece in enumerate(pieces, 1):
        print("shufi-say: speaking part %d of %d" % (i, len(pieces)), file=sys.stderr)
        wav = model.generate(piece, lang, audio_prompt_path=voice)
        wav = wav.detach().cpu()
        if wav.dim() == 1:
            wav = wav.unsqueeze(0)
        if parts:
            parts.append(gap.to(wav.dtype))
        parts.append(wav)
    full = torch.cat(parts, dim=-1)

    out_dir = os.path.dirname(out_path)
    if out_dir:
        os.makedirs(out_dir, exist_ok=True)
    torchaudio.save(out_path, full, model.sr)


def main(argv=None):
    p = argparse.ArgumentParser(
        prog="shufi-say",
        description="Speak text aloud with Chatterbox, locally. Every file carries "
                    "Resemble AI's imperceptible Perth watermark.")
    p.add_argument("text", nargs="?", help="text to speak; '-' or nothing reads stdin")
    p.add_argument("--lang", default="en",
                   help="language code (default en; 23 supported, e.g. es fr de it ja ko zh ar he)")
    p.add_argument("--voice", metavar="REF.wav",
                   help="reference voice sample you already have (your own voice, or with the "
                        "speaker's consent). This tool never records.")
    p.add_argument("-o", "--out", metavar="OUT.wav",
                   help="output file (default ./shufi-say-YYYYmmdd-HHMMSS.wav)")
    p.add_argument("--prefetch", action="store_true",
                   help="download the model weights, then exit")
    args = p.parse_args(argv)

    if args.prefetch:
        load_model(pick_device())
        print("shufi-say: model is downloaded and loads fine.")
        return 0

    text = read_text(args, p)

    voice = None
    if args.voice:
        voice = os.path.abspath(os.path.expanduser(args.voice))
        if not os.path.isfile(voice):
            p.error("the --voice file does not exist: %s" % args.voice)

    lang = args.lang.strip().lower()
    if lang == "he":
        if not os.path.isfile(DICTA_MODEL):
            fail(EXIT_NO_HEBREW,
                 "Hebrew needs an extra opt-in step that has not been done. "
                 "Run install-hebrew.sh from the local-voice skill (it explains what it downloads "
                 "and asks first). Nothing is downloaded from here.")
        text = add_hebrew_marks(text)

    out = args.out or "shufi-say-%s.wav" % datetime.now().strftime("%Y%m%d-%H%M%S")
    out = os.path.abspath(os.path.expanduser(out))

    speak(text, lang, voice, out)
    print(out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
