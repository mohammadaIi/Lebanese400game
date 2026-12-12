import { type AccountSettings, applySettingsPatch, defaultAccountSettings, type SettingsPatch } from '@l400/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The server is mocked: these tests cover what the app shows while a change travels.
const getSettings = vi.fn(async (): Promise<AccountSettings> => defaultAccountSettings());
const updateSettings = vi.fn(async (_patch: SettingsPatch): Promise<AccountSettings> => defaultAccountSettings());
vi.mock('./api', () => ({ api: { settings: () => getSettings(), updateSettings: (p: SettingsPatch) => updateSettings(p) } }));

const { accountSettings, useAccountSettings } = await import('./accountSettings');
const { useApp } = await import('./store');

/** A promise the test settles by hand. */
function later<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

const signIn = (id = 'me') => useApp.setState({ session: { token: 't', user: { id, displayName: id, isGuest: false, username: id } } });
const current = () => useAccountSettings.getState().settings;

beforeEach(async () => {
  useApp.setState({ session: null });
  getSettings.mockReset().mockImplementation(async () => defaultAccountSettings());
  updateSettings.mockReset();
  signIn();
  await accountSettings.load();
});

describe('my notification & privacy settings in the app (D41–D43)', () => {
  it('loaded for the signed-in player; nothing is asked while signed out', async () => {
    expect(current()).toEqual(defaultAccountSettings());
    useApp.setState({ session: null });
    expect(current()).toBeNull();
    getSettings.mockClear();
    await accountSettings.load();
    expect(getSettings).not.toHaveBeenCalled();
    expect(current()).toBeNull();
  });

  it('a change shows at once, then the saved settings from the server are kept', async () => {
    const answer = later<AccountSettings>();
    updateSettings.mockReturnValueOnce(answer.promise);
    const done = accountSettings.change({ privacy: { onlineStatus: false } });
    expect(current()?.privacy.onlineStatus).toBe(false);
    expect(updateSettings).toHaveBeenCalledWith({ privacy: { onlineStatus: false } });
    const saved = applySettingsPatch(defaultAccountSettings(), { privacy: { onlineStatus: false }, notify: { levelUp: false } });
    answer.resolve(saved);
    await done;
    expect(current()).toEqual(saved);
  });

  it('a refused change puts back only its own switches and passes the error on (for a toast)', async () => {
    const first = later<AccountSettings>();
    updateSettings.mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error('RATE_LIMITED'));
    const rankingsOff = accountSettings.change({ privacy: { rankings: false } });
    await expect(accountSettings.change({ notify: { popups: false } })).rejects.toThrow('RATE_LIMITED');
    expect(current()?.notify.popups).toBe(true); // put back
    expect(current()?.privacy.rankings).toBe(false); // still on its way: untouched
    const saved = applySettingsPatch(defaultAccountSettings(), { privacy: { rankings: false } });
    first.resolve(saved);
    await rankingsOff;
    expect(current()).toEqual(saved);
  });

  it('news from another device waits while my own change is on its way', async () => {
    const answer = later<AccountSettings>();
    updateSettings.mockReturnValueOnce(answer.promise);
    const done = accountSettings.change({ notify: { matchResult: false } });
    const fromPhone = applySettingsPatch(defaultAccountSettings(), { privacy: { invitations: false } });
    accountSettings.received(fromPhone); // older than my change: ignored
    expect(current()?.privacy.invitations).toBe(true);
    const saved = applySettingsPatch(fromPhone, { notify: { matchResult: false } });
    answer.resolve(saved);
    await done;
    expect(current()).toEqual(saved);
    const later2 = applySettingsPatch(saved, { notify: { achievement: false } });
    accountSettings.received(later2); // nothing pending: applied
    expect(current()).toEqual(later2);
  });

  it('signing out forgets them; a slow answer meant for the old player is ignored', async () => {
    const slow = later<AccountSettings>();
    getSettings.mockReturnValueOnce(slow.promise);
    const loading = accountSettings.load();
    signIn('someone-else');
    expect(current()).toBeNull();
    slow.resolve(applySettingsPatch(defaultAccountSettings(), { privacy: { rankings: false } }));
    await loading;
    expect(current()).toBeNull();
  });
});
