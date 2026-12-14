#!/usr/bin/env bash
# D26 — turn the owner's video clips into table stickers.
#   usage: tools/stickers/make-stickers.sh clip1.mp4 clip2.mp4 … (in sticker order s1, s2, …)
# For each clip writes, in assets/stickers/:
#   sN.mp4  muted video (H.264, longest side ≤ 320 px, constant 30 fps, fast start)
#   sN-sound.mp3  its sound, levelled to the same loudness as the game sounds (peaks kept below −1.5 dB)
#   sN.jpg  thumbnail for the sticker picker
# Video and sound are separate so phones can play the sound through the game's
# (already unlocked) audio engine while the video plays muted. The sound's name
# differs from the video's because Android files them by name without the extension.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../../assets/stickers"
mkdir -p "$OUT"

# Per-sticker trims/crops (index → "start-seconds|extra-video-filter")
declare -A EDIT=(
  [5]="0.40|crop=iw-16:ih:16:0"   # skip 0.4 s of black/silence; trim a phone-UI mark at the left edge
)

TARGET_MEAN=-20   # dB (RMS) — matches the other game sounds
PEAK_CEILING=-1.5 # dB

n=0
for src in "$@"; do
  n=$((n + 1))
  spec="${EDIT[$n]:-0|}"
  start="${spec%%|*}"
  extra="${spec#*|}"
  vf="${extra:+$extra,}scale='if(gt(iw,ih),min(320,iw),-2)':'if(gt(iw,ih),-2,min(320,ih))',fps=30,format=yuv420p"

  # loudness: one gain per clip from its mean and peak level
  stats="$(ffmpeg -hide_banner -nostats -ss "$start" -i "$src" -vn -af volumedetect -f null - 2>&1)"
  mean="$(printf '%s' "$stats" | sed -n 's/.*mean_volume: \(-\?[0-9.]*\) dB.*/\1/p')"
  peak="$(printf '%s' "$stats" | sed -n 's/.*max_volume: \(-\?[0-9.]*\) dB.*/\1/p')"
  gain="$(awk -v m="$mean" -v p="$peak" -v t="$TARGET_MEAN" -v c="$PEAK_CEILING" 'BEGIN { g = t - m; if (p + g > c) g = c - p; printf "%.2f", g }')"

  ffmpeg -y -hide_banner -loglevel error -ss "$start" -i "$src" -an -vf "$vf" \
    -c:v libx264 -profile:v main -preset slow -crf 27 -movflags +faststart -map_metadata -1 "$OUT/s$n.mp4"
  ffmpeg -y -hide_banner -loglevel error -ss "$start" -i "$src" -vn -af "volume=${gain}dB,afade=t=in:d=0.015,areverse,afade=t=in:d=0.04,areverse" \
    -ar 44100 -ac 2 -c:a libmp3lame -b:a 96k -map_metadata -1 "$OUT/s$n-sound.mp3"
  dur="$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$OUT/s$n.mp4")"
  ffmpeg -y -hide_banner -loglevel error -ss "$(awk -v d="$dur" 'BEGIN { printf "%.2f", d * 0.45 }')" -i "$OUT/s$n.mp4" \
    -frames:v 1 -vf "scale='if(gt(iw,ih),min(160,iw),-2)':'if(gt(iw,ih),-2,min(160,ih))'" -q:v 4 "$OUT/s$n.jpg"
  size="$(ffprobe -v error -select_streams v -show_entries stream=width,height -of csv=p=0:s=x "$OUT/s$n.mp4")"
  echo "s$n: ${size} ${dur}s gain ${gain} dB (mean ${mean}, peak ${peak})"
done
