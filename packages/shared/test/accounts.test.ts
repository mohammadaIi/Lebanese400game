import { describe, expect, it } from 'vitest';
import {
  AVATAR_PRESETS,
  AvatarPresetRefSchema,
  avatarSvg,
  botPreset,
  BOTS,
  checkUsername,
  levelFor,
  matchXp,
  parseAvatar,
  suggestUsername,
  UpdateMeSchema,
  usernameKey,
} from '../src';

describe('usernames (D31)', () => {
  it('look-alike names compare equal: case, Arabic marks, tatweel, alef forms, ى/ي', () => {
    expect(usernameKey('مُحمّد')).toBe(usernameKey('محمد'));
    expect(usernameKey('محمـــد')).toBe(usernameKey('محمد'));
    expect(usernameKey('أحمد')).toBe(usernameKey('احمد'));
    expect(usernameKey('إيمان')).toBe(usernameKey('ايمان'));
    expect(usernameKey('مصطفى')).toBe(usernameKey('مصطفي'));
    expect(usernameKey('ALI_400')).toBe('ali_400');
    expect(usernameKey('محمد')).not.toBe(usernameKey('أحمد'));
  });

  it('Arabic or English letters, digits and _ ; 3–20 characters', () => {
    for (const ok of ['محمد', 'Ali_400', 'علي٢٠٢٤', 'abu_ali', 'ريتا', 'x_1']) expect(checkUsername(ok).ok, ok).toBe(true);
    expect(checkUsername('مُحمّد')).toMatchObject({ ok: true, username: 'مُحمّد', key: 'محمد' }); // shown as typed
    expect(checkUsername('ab')).toEqual({ ok: false, problem: 'length' });
    expect(checkUsername('a'.repeat(21))).toEqual({ ok: false, problem: 'length' });
    for (const bad of ['ali baba', 'ali!', 'كرت🃏', 'élise', 'ali-baba', '']) expect(checkUsername(bad).ok, bad).toBe(false);
  });

  it('reserved names are refused in both languages', () => {
    expect(checkUsername('Admin')).toEqual({ ok: false, problem: 'reserved' });
    expect(checkUsername('بوت')).toEqual({ ok: false, problem: 'reserved' });
    expect(checkUsername('ضيف')).toEqual({ ok: false, problem: 'reserved' });
  });

  it('suggests a valid name from a Google name, an email or a guest name', () => {
    expect(suggestUsername('Mohammad Ali')).toBe('mohammad_ali');
    expect(suggestUsername('john.doe@gmail.com')).toBe('john_doe');
    expect(suggestUsername('محمد علي')).toBe('محمد_علي');
    expect(checkUsername(suggestUsername('ab')).ok).toBe(true); // too short → player_1234
  });
});

describe('avatars (D27, D33)', () => {
  it('12 presets, each a complete SVG', () => {
    expect(AVATAR_PRESETS).toHaveLength(12);
    for (const p of AVATAR_PRESETS) {
      const svg = avatarSvg(p);
      expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">')).toBe(true);
      expect(svg.endsWith('</svg>')).toBe(true);
      expect(svg).not.toMatch(/undefined|NaN/);
    }
  });

  it('only known presets can be chosen; photos come from an upload', () => {
    expect(AvatarPresetRefSchema.safeParse('preset:cedar').success).toBe(true);
    expect(AvatarPresetRefSchema.safeParse('preset:mickey').success).toBe(false);
    expect(AvatarPresetRefSchema.safeParse('photo:1').success).toBe(false);
    expect(parseAvatar('photo:3')).toEqual({ kind: 'photo', version: 3 });
    expect(parseAvatar('preset:cat')).toEqual({ kind: 'preset', preset: 'cat' });
    expect(parseAvatar('preset:nope')).toBeNull();
    expect(parseAvatar('javascript:alert(1)')).toBeNull();
  });

  it('every bot has its own character, so no two bots at a table look alike', () => {
    const presets = BOTS.map((b) => b.preset);
    expect(new Set(presets).size).toBe(BOTS.length);
    expect(new Set(BOTS.map((b) => b.name)).size).toBe(BOTS.length);
    for (const b of BOTS) {
      expect(AVATAR_PRESETS).toContain(b.preset);
      expect(botPreset(b.name)).toBe(b.preset);
    }
    expect(AVATAR_PRESETS).toContain(botPreset('Bot')); // any other name still gets a character
    expect(botPreset('Bot')).toBe(botPreset('Bot'));
  });

  it('a profile change must change something and nothing else', () => {
    expect(UpdateMeSchema.safeParse({ avatar: 'preset:sun' }).success).toBe(true);
    expect(UpdateMeSchema.safeParse({ username: 'محمد' }).success).toBe(true);
    expect(UpdateMeSchema.safeParse({}).success).toBe(false);
    expect(UpdateMeSchema.safeParse({ username: 'محمد', xp: 9999 }).success).toBe(false);
  });
});

describe('XP and levels (D9, D33 — tunable)', () => {
  it('match XP: win 100, tie 50, loss 25, +10 per made bid; leaving earns nothing', () => {
    expect(matchXp('win', 2, false)).toBe(120);
    expect(matchXp('tie', 0, false)).toBe(50);
    expect(matchXp('loss', 1, false)).toBe(35);
    expect(matchXp('win', 5, true)).toBe(0);
  });

  it('level L needs 50·L·(L−1) XP in total', () => {
    expect(levelFor(0)).toEqual({ level: 1, into: 0, span: 100 });
    expect(levelFor(99).level).toBe(1);
    expect(levelFor(100)).toEqual({ level: 2, into: 0, span: 200 });
    expect(levelFor(299).level).toBe(2);
    expect(levelFor(300).level).toBe(3);
    expect(levelFor(1000).level).toBe(5);
    expect(levelFor(4500).level).toBe(10);
    for (let x = 0; x < 20_000; x += 37) {
      const l = levelFor(x);
      expect(l.into).toBeGreaterThanOrEqual(0);
      expect(l.into).toBeLessThan(l.span);
    }
  });
});
