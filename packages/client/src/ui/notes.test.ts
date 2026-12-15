import { ACHIEVEMENTS, type AppNotification, type PublicUser } from '@l400/shared';
import i18next, { type TFunction } from 'i18next';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { ar } from '../i18n/ar';
import { en } from '../i18n/en';
import { badgeName } from './badges';
import { describeNote } from './notes';
import { ago } from './text';

const texts: Record<'en' | 'ar', TFunction> = {} as never;

beforeAll(async () => {
  const i18n = i18next.createInstance();
  await i18n.init({ resources: { en: { translation: en }, ar: { translation: ar } }, lng: 'en', fallbackLng: false, interpolation: { escapeValue: false } });
  texts.en = i18n.getFixedT('en');
  texts.ar = i18n.getFixedT('ar');
});

const user = (name: string): PublicUser => ({ id: `id-${name}`, username: name, displayName: name, avatar: null, xp: 0, level: 1, isGuest: false });
const base = { id: 'n1', at: '2026-12-10T10:00:00Z', read: false };
const NOTES: AppNotification[] = [
  { ...base, kind: 'friendRequest', from: user('sami') },
  { ...base, kind: 'friendAccepted', by: user('rana') },
  { ...base, kind: 'roomInvite', from: user('sami'), code: 'ABC123' },
  { ...base, kind: 'gameInvite', from: user('sami'), code: 'ABC123' },
  { ...base, kind: 'matchResult', matchId: 'm', result: 'win', left: false, team: 1, teamScores: [12, 41], xp: 30 },
  { ...base, kind: 'levelUp', level: 5 },
  { ...base, kind: 'welcome', keptGuest: true },
  { ...base, kind: 'achievement', ids: [ACHIEVEMENTS[0]!.id, ACHIEVEMENTS[1]!.id], matchId: 'm' },
];

describe('notification texts and buttons (D37), shared by the web and the apps', () => {
  it('every kind has a full text in both languages', () => {
    for (const lang of ['en', 'ar'] as const)
      for (const n of NOTES) {
        const v = describeNote(n, texts[lang]);
        expect(v.text, `${lang} ${n.kind}`).not.toMatch(/notify\.|\{\{|undefined/);
        expect(v.text.length).toBeGreaterThan(3);
      }
  });

  it('buttons: answer a request, join or watch the room, see my badges', () => {
    const t = texts.en;
    expect(describeNote(NOTES[0]!, t).action).toEqual({ kind: 'answer', userId: 'id-sami' });
    expect(describeNote(NOTES[1]!, t).action).toBeNull();
    expect(describeNote(NOTES[2]!, t).action).toEqual({ kind: 'join', path: '/join/ABC123' });
    expect(describeNote(NOTES[3]!, t).action).toEqual({ kind: 'watch', path: '/watch/ABC123' });
    expect(describeNote(NOTES[7]!, t).action).toEqual({ kind: 'badges', path: '/me' });
  });

  it("a match result puts my team's score first", () => {
    const v = describeNote(NOTES[4]!, texts.en);
    expect(v.text).toContain('41 : 12');
    expect(v.icon).toBe('🏆');
    expect(v.who).toBeNull();
  });

  it('new badges: the first one by name, and how many more', () => {
    for (const lang of ['en', 'ar'] as const) {
      const v = describeNote(NOTES[7]!, texts[lang]);
      expect(v.text).toContain(badgeName(texts[lang], ACHIEVEMENTS[0]!));
      expect(v.icon).toBe(ACHIEVEMENTS[0]!.icon);
    }
  });

  it("friend notifications show the friend's picture", () => {
    expect(describeNote(NOTES[1]!, texts.en).who?.username).toBe('rana');
  });
});

describe('"how long ago" on phones without the relative-time library (Hermes)', () => {
  const RTF = Intl.RelativeTimeFormat;
  afterEach(() => {
    Object.defineProperty(Intl, 'RelativeTimeFormat', { value: RTF, configurable: true, writable: true });
    vi.useRealTimers();
  });

  it('says "5 minutes ago" where it can', () => {
    const now = Date.parse('2026-12-10T10:05:00Z');
    expect(ago('2026-12-10T10:00:00Z', 'en', now)).toBe('5 minutes ago');
  });

  it('falls back to the time today, or the day and month', () => {
    Object.defineProperty(Intl, 'RelativeTimeFormat', { value: undefined, configurable: true, writable: true });
    const now = new Date(2026, 11, 10, 18, 0).getTime();
    const today = new Date(2026, 11, 10, 9, 30).toISOString();
    expect(ago(today, 'en', now)).toMatch(/09:30/);
    const earlier = new Date(2026, 11, 3, 9, 30).toISOString();
    expect(ago(earlier, 'en', now)).toBe('3 Dec');
    expect(ago(earlier, 'ar', now)).not.toBe('');
  });
});
