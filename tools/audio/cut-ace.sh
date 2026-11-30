#!/usr/bin/env bash
# D16 — Ace of Hearts sound, cut from the owner-supplied clip.
#   usage: tools/audio/cut-ace.sh <source.mp3> [out.mp3]
# Keeps 1.20 s → 5.15 s (skips the leading silence, ends at the speaker's
# natural pause), adds click-free fades, normalises loudness to -16 LUFS and
# strips the embedded cover art and tags.
set -euo pipefail
IN="${1:?usage: cut-ace.sh <source.mp3> [out.mp3]}"
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="${2:-$HERE/../../assets/sounds/ace-of-hearts.mp3}"
START=1.20
DUR=3.95
FADE_OUT_AT=3.80
TARGET="I=-16:TP=-1.5:LRA=11"

# Pass 1: measure loudness of the cut.
STATS="$(ffmpeg -hide_banner -nostats -ss "$START" -t "$DUR" -i "$IN" -map 0:a \
  -af "loudnorm=${TARGET}:print_format=json" -f null - 2>&1 | sed -n '/^{/,/^}/p')"
val() { printf '%s' "$STATS" | sed -n "s/.*\"$1\" : \"\\([^\"]*\\)\".*/\\1/p"; }

# Pass 2: apply fades + linear loudness correction with the measured values.
ffmpeg -y -hide_banner -loglevel error -ss "$START" -t "$DUR" -i "$IN" -map 0:a \
  -af "afade=t=in:d=0.02,afade=t=out:st=${FADE_OUT_AT}:d=0.15,loudnorm=${TARGET}:measured_I=$(val input_i):measured_TP=$(val input_tp):measured_LRA=$(val input_lra):measured_thresh=$(val input_thresh):offset=$(val target_offset):linear=true" \
  -ar 44100 -ac 2 -c:a libmp3lame -b:a 128k -map_metadata -1 -write_xing 1 "$OUT"
echo "wrote $OUT"
