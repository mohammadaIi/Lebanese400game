/**
 * Tiny offline synthesizer used to create the game's ORIGINAL sound effects and
 * music (D17). No samples, no third-party audio: everything is computed here.
 */
export const SR = 44_100;

export class Stereo {
  readonly l: Float32Array;
  readonly r: Float32Array;
  constructor(readonly seconds: number) {
    const n = Math.ceil(seconds * SR);
    this.l = new Float32Array(n);
    this.r = new Float32Array(n);
  }
  get length(): number {
    return this.l.length;
  }
  /** Add a mono signal at time `t` (s) with gain and pan (-1 left … +1 right). */
  add(sig: Float32Array, t: number, gain = 1, pan = 0): void {
    const start = Math.round(t * SR);
    const gl = gain * Math.cos(((pan + 1) * Math.PI) / 4);
    const gr = gain * Math.sin(((pan + 1) * Math.PI) / 4);
    for (let i = 0; i < sig.length; i++) {
      const j = start + i;
      if (j < 0 || j >= this.l.length) continue;
      this.l[j]! += sig[i]! * gl;
      this.r[j]! += sig[i]! * gr;
    }
  }
  mix(other: Stereo, gain = 1): void {
    for (let i = 0; i < Math.min(this.length, other.length); i++) {
      this.l[i]! += other.l[i]! * gain;
      this.r[i]! += other.r[i]! * gain;
    }
  }
  slice(from: number, to: number): Stereo {
    const out = new Stereo(to - from);
    const a = Math.round(from * SR);
    out.l.set(this.l.subarray(a, a + out.length));
    out.r.set(this.r.subarray(a, a + out.length));
    return out;
  }
  peak(): number {
    let p = 0;
    for (let i = 0; i < this.length; i++) p = Math.max(p, Math.abs(this.l[i]!), Math.abs(this.r[i]!));
    return p;
  }
  normalize(target = 0.7): this {
    const p = this.peak();
    if (p > 0) {
      const g = target / p;
      for (let i = 0; i < this.length; i++) {
        this.l[i]! *= g;
        this.r[i]! *= g;
      }
    }
    return this;
  }
  /** Gentle tanh saturation as a safety limiter. */
  softClip(drive = 1): this {
    for (let i = 0; i < this.length; i++) {
      this.l[i] = Math.tanh(this.l[i]! * drive) / Math.tanh(drive);
      this.r[i] = Math.tanh(this.r[i]! * drive) / Math.tanh(drive);
    }
    return this;
  }
}

/** Deterministic noise so renders are reproducible. */
export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

const samples = (seconds: number) => new Float32Array(Math.max(1, Math.ceil(seconds * SR)));

/** Exponential decay envelope with a short linear attack. */
export function env(i: number, attack: number, tau: number): number {
  const t = i / SR;
  if (t < attack) return t / attack;
  return Math.exp(-(t - attack) / tau);
}

/** Two-operator FM voice (electric piano / bell / pluck). */
export function fm(opts: {
  hz: number;
  seconds: number;
  ratio?: number;
  index?: number;
  indexDecay?: number;
  attack?: number;
  tau?: number;
  release?: number;
  hold?: number;
}): Float32Array {
  const { hz, seconds, ratio = 1, index = 1.5, indexDecay = 0.6, attack = 0.004, tau = 0.8, release = 0.08 } = opts;
  const hold = opts.hold ?? seconds;
  const out = samples(seconds + release);
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const idx = index * Math.exp(-t / indexDecay);
    const mod = Math.sin(2 * Math.PI * hz * ratio * t);
    let a = env(i, attack, tau);
    if (t > hold) a *= Math.max(0, 1 - (t - hold) / release);
    out[i] = Math.sin(2 * Math.PI * hz * t + idx * mod) * a;
  }
  return out;
}

/** Sine with optional pitch glide (Hz → Hz). */
export function tone(hz: number, seconds: number, tau: number, attack = 0.003, endHz = hz): Float32Array {
  const out = samples(seconds);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const f = hz + (endHz - hz) * Math.min(1, i / out.length);
    phase += (2 * Math.PI * f) / SR;
    out[i] = Math.sin(phase) * env(i, attack, tau);
  }
  return out;
}

/** Filtered noise burst (state-variable band-pass). */
export function noiseBurst(opts: {
  seconds: number;
  center: number;
  q?: number;
  tau: number;
  attack?: number;
  seed?: number;
  centerEnd?: number;
}): Float32Array {
  const { seconds, center, q = 1, tau, attack = 0.001, seed = 1 } = opts;
  const r = rng(seed);
  const out = samples(seconds);
  let low = 0;
  let band = 0;
  for (let i = 0; i < out.length; i++) {
    const fc = opts.centerEnd ? center + (opts.centerEnd - center) * (i / out.length) : center;
    const f = 2 * Math.sin((Math.PI * Math.min(fc, SR / 6)) / SR);
    const x = r() * 2 - 1;
    low += f * band;
    const high = x - low - band / q;
    band += f * high;
    out[i] = band * env(i, attack, tau);
  }
  return out;
}

/** One-pole low-pass in place. */
export function lowpass(sig: Float32Array, hz: number): Float32Array {
  const a = Math.exp((-2 * Math.PI * hz) / SR);
  let y = 0;
  for (let i = 0; i < sig.length; i++) {
    y = (1 - a) * sig[i]! + a * y;
    sig[i] = y;
  }
  return sig;
}

/** Small Schroeder reverb (4 combs + 2 all-passes per channel). */
export function reverb(input: Stereo, wet = 0.25, size = 1): Stereo {
  const out = new Stereo(input.seconds);
  const combDelays = [1557, 1617, 1491, 1422].map((d) => Math.round(d * size));
  const apDelays = [225, 556];
  for (const [ch, spread] of [
    ['l', 0],
    ['r', 23],
  ] as const) {
    const x = input[ch];
    const y = out[ch];
    const combs = combDelays.map((d) => ({ buf: new Float32Array(d + spread), i: 0, store: 0 }));
    const aps = apDelays.map((d) => ({ buf: new Float32Array(d + spread), i: 0 }));
    for (let n = 0; n < x.length; n++) {
      let s = 0;
      for (const c of combs) {
        const o = c.buf[c.i]!;
        c.store = o * 0.8 + c.store * 0.2; // damping
        c.buf[c.i] = x[n]! * 0.015 + c.store * 0.84;
        c.i = (c.i + 1) % c.buf.length;
        s += o;
      }
      for (const a of aps) {
        const o = a.buf[a.i]!;
        a.buf[a.i] = s + o * 0.5;
        a.i = (a.i + 1) % a.buf.length;
        s = o - s;
      }
      y[n] = x[n]! * (1 - wet) + s * wet * 3;
    }
  }
  return out;
}

/** 16-bit PCM WAV. */
export function wav(s: Stereo): Buffer {
  const n = s.length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 4, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s.l[i]!)) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s.r[i]!)) * 32767), 46 + i * 4);
  }
  return buf;
}
