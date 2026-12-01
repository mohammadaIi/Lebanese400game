/**
 * Game audio on the Web Audio API.
 * - Sound effects are decoded once and played on demand (cue names from @l400/shared).
 * - Music loops sample-accurately over MUSIC.loopStart → loopStart + loopDuration.
 * - Browsers only allow audio after a user gesture: `unlock()` is called on the first tap.
 * - `window.__l400Audio.log` records every cue the game asked for (used by end-to-end tests).
 */
import { MUSIC, SOUND_FILES, type SoundCue, STICKERS, type StickerId } from '@l400/shared';

declare global {
  interface Window {
    __l400Audio?: { log: { cue: string; at: number }[] };
  }
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private sfx: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private loading: Promise<void> | null = null;
  private musicSource: AudioBufferSourceNode | null = null;
  private wantMusic = false;
  soundOn = true;
  musicOn = true;
  private soundVolume = 0.8;
  private musicVolume = 0.35;
  readonly log: { cue: string; at: number }[] = [];

  constructor() {
    if (typeof window !== 'undefined') window.__l400Audio = { log: this.log };
  }

  /** Create/resume the audio context. Call from a user gesture. */
  unlock(): void {
    if (typeof window === 'undefined' || !('AudioContext' in window)) return;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.sfx = this.ctx.createGain();
      this.musicGain = this.ctx.createGain();
      this.sfx.connect(this.ctx.destination);
      this.musicGain.connect(this.ctx.destination);
      this.applyVolumes();
      void this.load();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private load(): Promise<void> {
    if (this.loading || !this.ctx) return this.loading ?? Promise.resolve();
    const ctx = this.ctx;
    const files = [...new Set([...Object.values(SOUND_FILES), MUSIC.file, ...STICKERS.map((st) => st.audio)])];
    this.loading = Promise.all(
      files.map(async (f) => {
        try {
          const res = await fetch(`/${f}`);
          this.buffers.set(f, await ctx.decodeAudioData(await res.arrayBuffer()));
        } catch {
          /* missing asset: that cue stays silent */
        }
      }),
    ).then(() => {
      if (this.wantMusic) this.startMusic();
    });
    return this.loading;
  }

  configure(opts: { soundOn: boolean; soundVolume: number; musicOn: boolean; musicVolume: number }): void {
    this.soundOn = opts.soundOn;
    this.soundVolume = opts.soundVolume;
    this.musicVolume = opts.musicVolume;
    const musicChanged = this.musicOn !== opts.musicOn;
    this.musicOn = opts.musicOn;
    this.applyVolumes();
    if (musicChanged) {
      if (this.musicOn && this.wantMusic) this.startMusic();
      if (!this.musicOn) this.stopMusicSource();
    }
  }

  private applyVolumes(): void {
    if (this.sfx) this.sfx.gain.value = this.soundOn ? this.soundVolume : 0;
    if (this.musicGain) this.musicGain.gain.value = this.musicOn ? this.musicVolume : 0;
  }

  play(cue: SoundCue): void {
    this.log.push({ cue, at: performance.now() });
    if (!this.soundOn || !this.ctx || !this.sfx) return;
    const buf = this.buffers.get(SOUND_FILES[cue]);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.sfx);
    src.start();
  }

  /** D26 — a sticker's sound (its video plays muted beside the sender). */
  playSticker(id: StickerId): void {
    this.log.push({ cue: `sticker:${id}`, at: performance.now() });
    const st = STICKERS.find((x) => x.id === id);
    if (!st || !this.soundOn || !this.ctx || !this.sfx) return;
    const buf = this.buffers.get(st.audio);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.sfx);
    src.start();
  }

  /** Start (or keep) the background loop. */
  startMusic(): void {
    this.wantMusic = true;
    if (!this.musicOn || !this.ctx || !this.musicGain || this.musicSource) return;
    const buf = this.buffers.get(MUSIC.file);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.loopStart = MUSIC.loopStart;
    src.loopEnd = MUSIC.loopStart + MUSIC.loopDuration;
    src.connect(this.musicGain);
    src.start(0, MUSIC.loopStart);
    this.musicSource = src;
  }

  stopMusic(): void {
    this.wantMusic = false;
    this.stopMusicSource();
  }

  private stopMusicSource(): void {
    try {
      this.musicSource?.stop();
    } catch {
      /* already stopped */
    }
    this.musicSource = null;
  }
}

export const sound = new SoundEngine();
