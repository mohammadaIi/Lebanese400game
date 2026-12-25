import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// HTTP is mocked: these tests cover when the device tells the game server about itself (D53).
const call = vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined);
vi.mock('./api', () => ({ call: (...args: unknown[]) => call(...args) }));

const { push } = await import('./push');
const { defaultSettings, useApp } = await import('./store');
type Platform = Parameters<typeof push.configure>[0] & object;

const session = (id: string) => ({ token: `t-${id}`, user: { id, displayName: id, isGuest: false, username: id } });
const PHONE = { kind: 'expo' as const, token: 'ExponentPushToken[abcdefgh12]', platform: 'android' as const };

function phone(answer: 'yes' | 'no'): Platform & { asked: number } {
  let granted = false;
  const p = {
    asked: 0,
    supported: async () => true,
    permission: async () => (granted ? ('granted' as const) : ('prompt' as const)),
    register: async (ask: boolean) => {
      if (!granted && ask) {
        p.asked += 1;
        granted = answer === 'yes';
      }
      return granted ? PHONE : null;
    },
  };
  return p;
}

const settle = () => new Promise((r) => setTimeout(r, 0));
const puts = () => call.mock.calls.filter((c) => (c[1] as { method: string }).method === 'PUT').map((c) => (c[1] as { json: unknown }).json);
const deletes = () => call.mock.calls.filter((c) => (c[1] as { method: string }).method === 'DELETE').map((c) => (c[1] as { json: unknown }).json);

beforeEach(() => {
  call.mockClear();
  try {
    localStorage.clear();
  } catch {
    /* no storage in Node */
  }
  useApp.setState({ session: session('amal'), settings: defaultSettings('en') });
});
afterEach(() => push.configure(null));

describe('push on this device (D53)', () => {
  it('nothing is sent before the player switched push on, and asking happens only on enable', async () => {
    const p = phone('yes');
    push.configure(p);
    await settle();
    expect(p.asked).toBe(0);
    expect(call).not.toHaveBeenCalled();
    expect(await push.enable()).toBe(true);
    expect(p.asked).toBe(1);
    expect(useApp.getState().settings.push).toBe('on');
    expect(puts()).toEqual([{ ...PHONE, lang: 'en' }]);
  });

  it('a refusal leaves the switch off and tells the server nothing', async () => {
    const p = phone('no');
    push.configure(p);
    expect(await push.enable()).toBe(false);
    expect(useApp.getState().settings.push).toBe('off');
    expect(call).not.toHaveBeenCalled();
  });

  it('a new language or a new sign-in tells the server again; signing out makes it forget the device', async () => {
    const p = phone('yes');
    push.configure(p);
    await push.enable();
    useApp.setState((s) => ({ settings: { ...s.settings, lang: 'ar' } }));
    await settle();
    await settle();
    useApp.setState({ session: session('omar') });
    await settle();
    await settle();
    expect(puts().map((j) => (j as { lang: string }).lang)).toEqual(['en', 'ar', 'ar']);
    await push.forget();
    expect(deletes()).toEqual([{ token: PHONE.token }]);
    expect(useApp.getState().settings.push).toBe('on'); // the next player signing in here gets push again
  });

  it('switching off forgets the device and stops telling the server', async () => {
    const p = phone('yes');
    push.configure(p);
    await push.enable();
    await push.disable();
    expect(deletes()).toEqual([{ token: PHONE.token }]);
    call.mockClear();
    useApp.setState({ session: session('rami') });
    await settle();
    expect(call).not.toHaveBeenCalled();
  });
});
