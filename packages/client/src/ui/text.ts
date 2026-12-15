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

/** The locale for dates and times in the game's two languages. */
export function dateLocale(lang: string): string {
  return lang === 'ar' ? 'ar-LB' : 'en-GB';
}

/** A date like «12 Dec 2026» (or «12 Dec» without the year). */
export function shortDate(iso: string, lang: string, year = true): string {
  return new Date(iso).toLocaleDateString(dateLocale(lang), year ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' });
}

/**
 * How long ago, for notifications: «5 minutes ago», «yesterday». Where the language
 * library cannot say it (some phones' JavaScript engines), the time today or the date instead.
 */
export function ago(iso: string, lang: string, now = Date.now()): string {
  const at = Date.parse(iso);
  const s = (at - now) / 1000;
  const a = Math.abs(s);
  if (typeof Intl !== 'undefined' && typeof Intl.RelativeTimeFormat === 'function') {
    const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
    if (a < 60) return rtf.format(0, 'second');
    if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
    if (a < 86_400) return rtf.format(Math.round(s / 3600), 'hour');
    return rtf.format(Math.round(s / 86_400), 'day');
  }
  const d = new Date(at);
  return new Date(now).toDateString() === d.toDateString() ? d.toLocaleTimeString(dateLocale(lang), { hour: '2-digit', minute: '2-digit' }) : shortDate(iso, lang, false);
}
