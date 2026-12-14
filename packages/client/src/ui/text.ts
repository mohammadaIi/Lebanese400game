/** Small text helpers shared by the web HUD and the phone apps' HUD. */
import { botPreset } from '@l400/shared';

/** The message for a server error code (`errors.<CODE>`), else the fallback or a general message. */
export function errorText(t: (k: string) => string, code: string | undefined, fallback?: string): string {
  if (code) {
    const k = `errors.${code}`;
    const v = t(k);
    if (v !== k) return v;
  }
  return fallback ?? t('errors.generic');
}

/** Bots get a fixed character of their own (by name), so the table looks alive. */
export function botAvatar(name: string): string {
  return `preset:${botPreset(name)}`;
}

/** Keeps a name as typed inside a sentence of the other direction (e.g. «محمد_400» in English text). */
export function isolate(name: string): string {
  return `⁨${name}⁩`;
}

/** Keeps numbers like «25 / 100» or «+35» in left-to-right order inside Arabic text (otherwise «25 / 100» shows as «100 / 25»). */
export function ltr(text: string): string {
  return `⁦${text}⁩`;
}
