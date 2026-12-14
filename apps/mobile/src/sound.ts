/**
 * Game audio in the phone apps, on expo-audio: the same cues as the web
 * (D16 Ace of Hearts, D17 music, D26 sticker sounds). Sounds follow the
 * iPhone's silent switch and stop in the background (D47).
 * `globalThis.__l400Audio.log` records every cue (read by end-to-end tests of the web build).
 */
import { MUSIC, SOUND_FILES, type SoundCue, STICKERS, type StickerId } from '@l400/shared';
import { type AudioPlayer, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import { media } from './assets';

declare global {
  // eslint-disable-next-line no-var
  var __l400Audio: { log: { cue: string; at: number }[] } | undefined;
}

/** Two players per sound, so a quick second card does not cut off the first. */
const VOICES = 2;
const LOOP_END = MUSIC.loopStart + MUSIC.loopDuration;

class AppSound {
  private voices = new Map<string, { players: AudioPlayer[]; next: number }>();
  private music: AudioPlayer | null = null;
  private wantMusic = false;
  private foreground = true;
  private soundOn = true;
  private musicOn = true;
  private soundVolume = 0.8;
  private musicVolume = 0.35;
  readonly log: { cue: string; at: number }[] = [];

  constructor() {
    globalThis.__l400Audio = { log: this.log };
    void setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers', shouldPlayInBackground: false }).catch(() => {});
  }

  configure(opts: { soundOn: boolean; soundVolume: number; musicOn: boolean; musicVolume: number }): void {
    this.soundOn = opts.soundOn;
    this.soundVolume = opts.soundVolume;
    this.musicOn = opts.musicOn;
    this.musicVolume = opts.musicVolume;
    if (this.music) this.music.volume = this.musicVolume;
    this.updateMusic();
  }

  private playFile(file: string): void {
    const source = media(file);
    if (source === undefined || !this.soundOn) return;
    let v = this.voices.get(file);
    if (!v) {
      v = { players: Array.from({ length: VOICES }, () => createAudioPlayer(source)), next: 0 };
      this.voices.set(file, v);
    }
    const p = v.players[v.next]!;
    v.next = (v.next + 1) % VOICES;
    p.volume = this.soundVolume;
    void p.seekTo(0).catch(() => {});
    p.play();
  }

  play(cue: SoundCue): void {
    this.log.push({ cue, at: Date.now() });
    this.playFile(SOUND_FILES[cue]);
  }

  /** D26 — a sticker's sound (its video plays muted beside the sender). */
  playSticker(id: StickerId): void {
    this.log.push({ cue: `sticker:${id}`, at: Date.now() });
    const st = STICKERS.find((x) => x.id === id);
    if (st) this.playFile(st.audio);
  }

  startMusic(): void {
    this.wantMusic = true;
    this.updateMusic();
  }

  stopMusic(): void {
    this.wantMusic = false;
    this.updateMusic();
  }

  /** The app went to the background or came back (D47). */
  setForeground(active: boolean): void {
    this.foreground = active;
    this.updateMusic();
  }

  private musicWanted(): boolean {
    return this.wantMusic && this.musicOn && this.foreground;
  }

  private updateMusic(): void {
    if (!this.musicWanted()) {
      this.music?.pause();
      return;
    }
    if (!this.music) {
      const source = media(MUSIC.file);
      if (source === undefined) return;
      const m = createAudioPlayer(source, { updateInterval: 100 });
      // loop the middle of the file: [loopStart, loopStart + loopDuration] (the file has a bar of margin each side)
      m.addListener('playbackStatusUpdate', (s) => {
        if (s.currentTime < LOOP_END && !s.didJustFinish) return;
        void m
          .seekTo(MUSIC.loopStart)
          .then(() => this.musicWanted() && !m.playing && m.play())
          .catch(() => {});
      });
      void m.seekTo(MUSIC.loopStart).catch(() => {});
      this.music = m;
    }
    this.music.volume = this.musicVolume;
    if (!this.music.playing) this.music.play();
  }
}

export const sound = new AppSound();
