import { achievementById, ACHIEVEMENTS, RANK_PERIODS, RANK_SCOPES, TIERS } from '@l400/shared';
import i18next, { type TFunction } from 'i18next';
import { beforeAll, describe, expect, it } from 'vitest';
import { ar } from '../i18n/ar';
import { en } from '../i18n/en';
import { badgeGoal, badgeName, badgeTitle, starsOf, tierOf } from './badges';

const texts: Record<'en' | 'ar', TFunction> = {} as never;

beforeAll(async () => {
  const i18n = i18next.createInstance();
  await i18n.init({ resources: { en: { translation: en }, ar: { translation: ar } }, lng: 'en', fallbackLng: false, interpolation: { escapeValue: false } });
  texts.en = i18n.getFixedT('en');
  texts.ar = i18n.getFixedT('ar');
});

const badge = (id: string) => achievementById(id)!;

describe('badge texts (D39)', () => {
  it('every badge has a name and a goal in both languages', () => {
    for (const lang of ['en', 'ar'] as const) {
      const t = texts[lang];
      for (const a of ACHIEVEMENTS) {
        for (const text of [badgeTitle(t, a), badgeName(t, a), badgeGoal(t, a)]) {
          expect(text, `${lang} ${a.id}`).not.toMatch(/achievements\.|\{\{|undefined/);
          expect(text.length, `${lang} ${a.id}`).toBeGreaterThan(2);
        }
      }
    }
  });

  it('family badges show their tier and goal', () => {
    const t = texts.en;
    expect(badgeName(t, badge('wins-2'))).toBe('Winner · Silver');
    expect(badgeGoal(t, badge('wins-2'))).toBe('Win 25 matches');
    expect(badgeGoal(t, badge('streak-1'))).toBe('Win 3 matches in a row');
    expect(badgeGoal(t, badge('bigBid-3'))).toBe('Make a bid of 11 or more');
    // a goal of 1 is worded as a first time
    expect(badgeGoal(t, badge('wins-1'))).toBe('Win your first match');
    expect(badgeGoal(t, badge('played-1'))).toBe('Finish your first match');
    expect(badgeGoal(texts.ar, badge('wins-2'))).toBe('اربح 25 مباراة');
    expect(badgeName(texts.ar, badge('played-3'))).toBe('ابن الطاولة · ذهبي');
  });

  it('feats have a name only, and the comeback goal uses the tunable points', () => {
    const t = texts.en;
    expect(badgeName(t, badge('cleanWin'))).toBe('Clean sheet');
    expect(badgeGoal(t, badge('comeback'))).toContain('15 or more points behind');
    expect(tierOf(badge('cleanWin'))).toBe('feat');
    expect(starsOf(badge('cleanWin'))).toBe(0);
    expect(TIERS.map((_, i) => starsOf(badge(`wins-${i + 1}`)))).toEqual([1, 2, 3]);
  });

  it('ranking and tier labels exist in both languages', () => {
    for (const lang of ['en', 'ar'] as const) {
      const t = texts[lang];
      const keys = [
        ...RANK_PERIODS.map((p) => `rankings.periods.${p}`),
        ...RANK_SCOPES.map((s) => `rankings.scopes.${s}`),
        ...[...TIERS, 'feat'].map((x) => `achievements.tier.${x}`),
        'notify.achievement',
        'notify.achievementMore',
      ];
      for (const k of keys) expect(t(k), `${lang} ${k}`).not.toBe(k);
    }
    expect(texts.en('rankings.myRank', { rank: texts.en('rankings.rank', { n: 3 }) })).toBe('You are #3 this week');
    expect(texts.ar('rankings.myRank', { rank: texts.ar('rankings.rank', { n: 3 }) })).toBe('أنت في المركز 3 هذا الأسبوع');
  });
});
