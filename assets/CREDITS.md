# Audio credits

| File | Source | Notes |
|---|---|---|
| `sounds/ace-of-hearts.mp3` | Owner-supplied clip *"رجعوا لورا خلونا نحكي"* by **عمر السوري** | D16. Cut 1.20 s → 5.15 s with `tools/audio/cut-ace.sh` (fades, −16 LUFS, art/tags removed). **P8:** get the creator's permission before publishing to the app stores, or replace this one file. |
| `sounds/card.mp3`, `deal.mp3`, `bid.mp3`, `trick.mp3`, `turn.mp3`, `tick.mp3`, `click.mp3`, `round.mp3`, `win.mp3`, `lose.mp3` | Original — synthesized in code (`tools/audio/synth.ts`) | No samples or third-party audio. Re-render with `pnpm audio`. |
| `music/lounge-loop.mp3` | Original — composed and synthesized in code (`tools/audio/synth.ts`) | 16 bars at 100 BPM. Loop region 0.5 s → 38.9 s (`MUSIC` in `packages/shared/src/sounds.ts`) is sample-seamless. |
