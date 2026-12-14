# Audio credits

| File | Source | Notes |
|---|---|---|
| `sounds/ace-of-hearts.mp3` | Owner-supplied clip *"رجعوا لورا خلونا نحكي"* from the film **"مرحبا دولة"** (as posted by عمر السوري) | D16. Cut 1.20 s → 5.15 s with `tools/audio/cut-ace.sh` (fades, −16 LUFS, art/tags removed). Use approved by the owner (2026-11-30). |
| `sounds/card.mp3`, `deal.mp3`, `bid.mp3`, `trick.mp3`, `turn.mp3`, `tick.mp3`, `click.mp3`, `round.mp3`, `win.mp3`, `lose.mp3` | Original — synthesized in code (`tools/audio/synth.ts`) | No samples or third-party audio. Re-render with `pnpm audio`. |
| `music/lounge-loop.mp3` | Original — composed and synthesized in code (`tools/audio/synth.ts`) | 16 bars at 100 BPM. Loop region 0.5 s → 38.9 s (`MUSIC` in `packages/shared/src/sounds.ts`) is sample-seamless. |
| `stickers/s1`–`s5` (`.mp4` muted video, `-sound.mp3` sound, `.jpg` thumbnail) | Owner-supplied video clips (2026-12-01) | D26. Converted with `tools/stickers/make-stickers.sh` (≤ 320 px, sound levelled to the game's loudness; clip 5 skips 0.4 s of black). Creator watermarks left in place. |
