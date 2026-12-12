import { describe, expect, it } from 'vitest';
import {
  applySettingsPatch,
  defaultAccountSettings,
  GUEST_NOTIFY_SWITCHES,
  guestMayChange,
  NOTIFICATION_KINDS,
  notificationAllowed,
  NOTIFY_SWITCHES,
  PRIVACY_SWITCHES,
  readSettings,
  SettingsPatchSchema,
} from '../src';

describe('notification & privacy settings (D41–D43)', () => {
  it('starts with every switch on', () => {
    const s = defaultAccountSettings();
    expect(Object.keys(s.notify)).toEqual([...NOTIFY_SWITCHES]);
    expect(Object.keys(s.privacy)).toEqual([...PRIVACY_SWITCHES]);
    expect(Object.values(s.notify).every((v) => v === true)).toBe(true);
    expect(Object.values(s.privacy).every((v) => v === true)).toBe(true);
    // a fresh object each time: changing one never changes the defaults
    s.notify.popups = false;
    expect(defaultAccountSettings().notify.popups).toBe(true);
  });

  it('reads stored settings of any age: missing or bad switches are on, unknown keys are dropped', () => {
    expect(readSettings(undefined)).toEqual(defaultAccountSettings());
    expect(readSettings('nonsense')).toEqual(defaultAccountSettings());
    const s = readSettings({
      notify: { matchResult: false, popups: 'no', retiredSwitch: false },
      privacy: { rankings: false, onlineStatus: 0 },
      somethingNewer: { x: 1 },
    });
    expect(s.notify).toEqual({ friendRequest: true, friendAccepted: true, matchResult: false, levelUp: true, achievement: true, popups: true });
    expect(s.privacy).toEqual({ onlineStatus: true, friendRequests: true, invitations: true, rankings: false });
    expect(Object.keys(s)).toEqual(['notify', 'privacy']);
  });

  it('accepts a change of some switches only — booleans, known keys, at least one', () => {
    expect(SettingsPatchSchema.safeParse({ notify: { popups: false } }).success).toBe(true);
    expect(SettingsPatchSchema.safeParse({ privacy: { rankings: false, invitations: true } }).success).toBe(true);
    expect(SettingsPatchSchema.safeParse({}).success).toBe(false); // nothing to change
    expect(SettingsPatchSchema.safeParse({ notify: {} }).success).toBe(false);
    expect(SettingsPatchSchema.safeParse({ notify: { popups: 'off' } }).success).toBe(false);
    expect(SettingsPatchSchema.safeParse({ notify: { welcome: false } }).success).toBe(false); // the welcome note can't be switched off
    expect(SettingsPatchSchema.safeParse({ privacy: { blockEveryone: true } }).success).toBe(false);
    expect(SettingsPatchSchema.safeParse({ language: 'ar' }).success).toBe(false); // device settings are not stored here
  });

  it('applies a change without touching the other switches', () => {
    const before = defaultAccountSettings();
    const after = applySettingsPatch(before, { notify: { popups: false }, privacy: { rankings: false } });
    expect(after.notify).toEqual({ ...before.notify, popups: false });
    expect(after.privacy).toEqual({ ...before.privacy, rankings: false });
    expect(before.notify.popups).toBe(true); // not changed in place
  });

  it('lets guests change only the notifications that apply to them', () => {
    for (const k of GUEST_NOTIFY_SWITCHES) expect(guestMayChange({ notify: { [k]: false } })).toBe(true);
    expect(guestMayChange({ notify: { friendRequest: false } })).toBe(false);
    expect(guestMayChange({ notify: { friendAccepted: true } })).toBe(false);
    expect(guestMayChange({ privacy: { rankings: false } })).toBe(false);
  });

  it('filters notifications by kind; the welcome note and invitations always pass', () => {
    const on = defaultAccountSettings();
    for (const kind of NOTIFICATION_KINDS) expect(notificationAllowed(on, kind)).toBe(true);
    const off = readSettings({ notify: Object.fromEntries(NOTIFY_SWITCHES.map((k) => [k, false])) });
    const allowed = NOTIFICATION_KINDS.filter((k) => notificationAllowed(off, k));
    expect(allowed.sort()).toEqual(['gameInvite', 'roomInvite', 'welcome']);
  });
});
