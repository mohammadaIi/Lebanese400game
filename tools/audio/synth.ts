/**
 * Renders the game's ORIGINAL sound effects and background music (D17).
 *   pnpm audio            (writes assets/sounds/*.mp3 and assets/music/lounge-loop.mp3)
 * Requires ffmpeg on PATH (WAV → MP3).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MUSIC } from '../../packages/shared/src/sounds';
import { fm, lowpass, midiHz, noiseBurst, reverb, rng, SR, Stereo, tone, wav } from './dsp';

const ROOT = path.resolve(import.meta.dirname, '../..');
const TMP = mkdtempSync(path.join(tmpdir(), 'l400-audio-'));

function encode(s: Stereo, rel: string, kbps: number): void {
  const wavPath = path.join(TMP, `${path.basename(rel)}.wav`);
  writeFileSync(wavPath, wav(s));
  const out = path.join(ROOT, 'assets', rel);
  mkdirSync(path.dirname(out), { recursive: true });
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', wavPath, '-c:a', 'libmp3lame', '-b:a', `${kbps}k`, '-map_metadata', '-1', out]);
  console.log(`wrote assets/${rel} (${s.seconds.toFixed(2)} s)`);
}

// ---------------------------------------------------------------------------
// Sound effects
// ---------------------------------------------------------------------------

/** A card landing on a wooden table: papery snap + soft knock. */
function cardSnap(seed: number, gain = 1): Float32Array {
  const snap = noiseBurst({ seconds: 0.12, center: 2600 + (seed % 5) * 120, q: 0.9, tau: 0.016, seed });
  const knock = lowpass(noiseBurst({ seconds: 0.12, center: 380, q: 0.7, tau: 0.03, seed: seed + 99 }), 900);
  const body = tone(170, 0.12, 0.035);
  const out = new Float32Array(snap.length);
  for (let i = 0; i < out.length; i++) out[i] = (snap[i]! * 1.0 + knock[i]! * 0.8 + body[i]! * 0.25) * gain;
  return out;
}

function sfxCard(): Stereo {
  const s = new Stereo(0.16);
  s.add(cardSnap(7), 0);
  return s.normalize(0.8);
}

function sfxDeal(): Stereo {
  const s = new Stereo(1.9);
  const r = rng(42);
  let t = 0.02;
  for (let k = 0; k < 22; k++) {
    s.add(cardSnap(100 + k, 0.55 + r() * 0.35), t, 1, (r() - 0.5) * 0.8);
    t += 0.062 + r() * 0.03;
  }
  return reverb(s, 0.12, 0.6).normalize(0.7);
}

function sfxBid(): Stereo {
  const s = new Stereo(0.12);
  s.add(tone(1100, 0.12, 0.022), 0, 0.6);
  s.add(tone(1710, 0.12, 0.016), 0, 0.35);
  s.add(noiseBurst({ seconds: 0.02, center: 3200, tau: 0.003, seed: 3 }), 0, 0.4);
  return s.normalize(0.6);
}

function sfxTrick(): Stereo {
  const s = new Stereo(1.1);
  s.add(noiseBurst({ seconds: 0.24, center: 600, centerEnd: 2200, q: 0.8, tau: 0.09, attack: 0.05, seed: 11 }), 0, 0.35);
  s.add(fm({ hz: midiHz(84), seconds: 0.8, ratio: 3.5, index: 2.2, indexDecay: 0.25, tau: 0.32 }), 0.12, 0.5, -0.2);
  s.add(fm({ hz: midiHz(88), seconds: 0.8, ratio: 3.5, index: 2.2, indexDecay: 0.25, tau: 0.32 }), 0.18, 0.45, 0.2);
  return reverb(s, 0.22).normalize(0.6);
}

function sfxTurn(): Stereo {
  const s = new Stereo(0.75);
  s.add(fm({ hz: midiHz(81), seconds: 0.4, ratio: 2, index: 0.6, tau: 0.22, attack: 0.006 }), 0, 0.6);
  s.add(fm({ hz: midiHz(88), seconds: 0.45, ratio: 2, index: 0.6, tau: 0.25, attack: 0.006 }), 0.11, 0.55);
  return reverb(s, 0.2).normalize(0.55);
}

function sfxTick(): Stereo {
  const s = new Stereo(0.08);
  s.add(tone(900, 0.08, 0.018), 0, 0.6);
  s.add(noiseBurst({ seconds: 0.015, center: 2800, tau: 0.002, seed: 5 }), 0, 0.25);
  return s.normalize(0.4);
}

function sfxClick(): Stereo {
  const s = new Stereo(0.05);
  s.add(tone(2000, 0.05, 0.008), 0, 0.5);
  s.add(noiseBurst({ seconds: 0.01, center: 4000, tau: 0.002, seed: 9 }), 0, 0.3);
  return s.normalize(0.35);
}

function arpeggio(notes: number[], step: number, seconds: number, opts: Partial<Parameters<typeof fm>[0]> = {}): Stereo {
  const s = new Stereo(seconds);
  notes.forEach((m, i) => {
    s.add(fm({ hz: midiHz(m), seconds: seconds - i * step, ratio: 1, index: 1.4, indexDecay: 0.4, tau: 0.45, ...opts }), i * step, 0.5, (i / (notes.length - 1 || 1) - 0.5) * 0.6);
  });
  return s;
}

function sfxRound(): Stereo {
  return reverb(arpeggio([72, 76, 79, 84], 0.09, 1.2), 0.25).normalize(0.6);
}

function sfxWin(): Stereo {
  const s = arpeggio([72, 76, 79, 84, 88], 0.1, 2.4);
  for (const m of [72, 76, 79, 84]) s.add(fm({ hz: midiHz(m), seconds: 1.6, ratio: 1, index: 1.1, tau: 0.9, hold: 1.3, release: 0.3 }), 0.6, 0.3);
  const r = rng(77);
  for (let k = 0; k < 8; k++) s.add(tone(2400 + r() * 1800, 0.25, 0.06), 0.6 + k * 0.12, 0.12, (r() - 0.5) * 1.4);
  return reverb(s, 0.3).normalize(0.7);
}

function sfxLose(): Stereo {
  const s = new Stereo(1.6);
  [67, 63, 60].forEach((m, i) => {
    s.add(lowpass(fm({ hz: midiHz(m), seconds: 1.0, ratio: 1, index: 0.8, tau: 0.5 }), 2500), i * 0.22, 0.5);
  });
  return reverb(s, 0.3).normalize(0.55);
}

// ---------------------------------------------------------------------------
// Music — "modern casual" lounge loop, 16 bars @ 100 BPM (original)
// ---------------------------------------------------------------------------

function renderMusic(): Stereo {
  const beat = 60 / MUSIC.bpm;
  const bar = beat * 4;
  const period = bar * MUSIC.bars; // must equal MUSIC.loopDuration
  if (Math.abs(period - MUSIC.loopDuration) > 1e-9) throw new Error('MUSIC constants out of sync');
  const periods = 3;
  const dry = new Stereo(period * periods + 4);
  const ep = new Stereo(dry.seconds);

  // chord voicings (MIDI) and bass roots per bar of the 8-bar progression
  const F = [57, 60, 64, 65];
  const Em = [55, 59, 62, 64];
  const Dm = [53, 57, 60, 62];
  const C = [55, 59, 60, 64];
  const G7 = [59, 62, 65, 67];
  const prog: { chord: number[]; root: number; second?: { chord: number[]; root: number } }[] = [
    { chord: F, root: 41 },
    { chord: Em, root: 40 },
    { chord: Dm, root: 38 },
    { chord: C, root: 36 },
    { chord: F, root: 41 },
    { chord: Em, root: 40 },
    { chord: Dm, root: 38, second: { chord: G7, root: 43 } },
    { chord: C, root: 36 },
  ];
  // simple melody for bars 9–16: [bar, beat, midi, beats]
  const melody: [number, number, number, number][] = [
    [8, 0, 76, 1], [8, 1, 79, 1.5], [8, 2.5, 81, 1.5],
    [9, 0, 79, 1.5], [9, 1.5, 76, 2.5],
    [10, 0, 74, 1], [10, 1, 76, 1], [10, 2, 72, 2],
    [12, 0, 76, 1], [12, 1, 79, 1], [12, 2, 84, 2],
    [13, 0, 83, 1.5], [13, 1.5, 81, 2.5],
    [14, 0, 81, 1], [14, 1, 79, 1], [14, 2, 77, 2],
    [15, 0, 76, 4],
  ];

  for (let p = 0; p < periods; p++) {
    for (let b = 0; b < MUSIC.bars; b++) {
      const t0 = p * period + b * bar;
      const step = prog[b % 8]!;
      // electric piano comp: beat 0 (long), 1.5 (short), 2.5 (long)
      const hits: [number, number, number[]][] = [
        [0, 1.4, step.chord],
        [1.5, 0.45, step.chord],
        [2.5, 1.4, step.second?.chord ?? step.chord],
      ];
      for (const [at, len, chord] of hits) {
        chord.forEach((m, k) => {
          const v = 0.16 + rng(2026 + b * 97 + Math.round(at * 10) * 7 + k)() * 0.04; // same in every period → seamless loop
          ep.add(fm({ hz: midiHz(m), seconds: len * beat, hold: len * beat, ratio: 1, index: 1.6, indexDecay: 0.35, tau: 1.2, release: 0.12 }), t0 + at * beat + k * 0.004, v, (k - 1.5) * 0.25);
        });
      }
      // bass
      const bassNotes: [number, number, number][] = [
        [0, 0.75, step.root],
        [1.75, 0.5, step.root],
        [2.5, 0.75, step.second?.root ?? step.root + 7],
        [3.5, 0.4, step.second?.root ?? step.root],
      ];
      for (const [at, len, m] of bassNotes) {
        const n = lowpass(fm({ hz: midiHz(m), seconds: len * beat, hold: len * beat, ratio: 1, index: 0.9, indexDecay: 0.15, tau: 0.6, release: 0.05 }), 900);
        dry.add(n, t0 + at * beat, 0.42);
      }
      // drums
      for (const at of [0, 2.5]) dry.add(tone(120, 0.22, 0.09, 0.001, 48), t0 + at * beat, 0.55);
      for (const at of [1, 3]) {
        dry.add(noiseBurst({ seconds: 0.2, center: 1800, q: 0.6, tau: 0.06, seed: 500 + b * 4 + at }), t0 + at * beat, 0.32, 0.1);
        dry.add(tone(220, 0.1, 0.04), t0 + at * beat, 0.12);
      }
      for (let e = 0; e < 8; e++) {
        const swing = e % 2 === 1 ? 0.04 * beat : 0;
        const vel = e % 2 === 1 ? 0.16 : 0.1;
        dry.add(noiseBurst({ seconds: 0.05, center: 8000, q: 1.2, tau: 0.012, seed: 900 + b * 8 + e }), t0 + e * 0.5 * beat + swing, vel, 0.35);
      }
      if (b % 2 === 1) dry.add(noiseBurst({ seconds: 0.3, center: 7500, q: 1, tau: 0.09, seed: 1300 + b }), t0 + 3.5 * beat, 0.08, 0.35);
    }
    // melody in the second half of each period
    for (const [b, at, m, len] of melody) {
      ep.add(fm({ hz: midiHz(m), seconds: len * beat, hold: len * beat * 0.9, ratio: 2, index: 0.9, indexDecay: 0.3, tau: 0.9, release: 0.15 }), p * period + b * bar + at * beat, 0.22, 0.15);
    }
  }

  // gentle tremolo / autopan on the electric piano, then reverb
  for (let i = 0; i < ep.length; i++) {
    const lfo = Math.sin((2 * Math.PI * i) / SR / (beat * 2));
    ep.l[i]! *= 1 + 0.12 * lfo;
    ep.r[i]! *= 1 - 0.12 * lfo;
  }
  dry.mix(reverb(ep, 0.3, 1.1), 1);
  // Steady-state window: [period - 0.5, 2·period + 0.5] → loop [0.5, 0.5 + period] is seamless.
  return dry.slice(period - MUSIC.loopStart, 2 * period + MUSIC.loopStart).normalize(0.9).softClip(1.2).normalize(0.85);
}

// ---------------------------------------------------------------------------

try {
  encode(sfxCard(), 'sounds/card.mp3', 128);
  encode(sfxDeal(), 'sounds/deal.mp3', 128);
  encode(sfxBid(), 'sounds/bid.mp3', 128);
  encode(sfxTrick(), 'sounds/trick.mp3', 128);
  encode(sfxTurn(), 'sounds/turn.mp3', 128);
  encode(sfxTick(), 'sounds/tick.mp3', 128);
  encode(sfxClick(), 'sounds/click.mp3', 128);
  encode(sfxRound(), 'sounds/round.mp3', 128);
  encode(sfxWin(), 'sounds/win.mp3', 128);
  encode(sfxLose(), 'sounds/lose.mp3', 128);
  encode(renderMusic(), MUSIC.file, 96);
} finally {
  rmSync(TMP, { recursive: true, force: true });
}
