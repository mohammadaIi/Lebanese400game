import { type AppNotification, defaultAccountSettings, type Friend, type FriendsOverview, type PublicUser } from '@l400/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// HTTP is mocked: these tests cover how live events change what the app shows.
const call = vi.fn(async (..._args: unknown[]): Promise<unknown> => undefined);
vi.mock('./api', () => ({ call: (...args: unknown[]) => call(...args) }));

const { relationOf, social, socialEvents, useSocial } = await import('./social');
const { useApp } = await import('./store');
const { useAccountSettings } = await import('./accountSettings');

const user = (id: string, name = id): PublicUser => ({ id, username: name, displayName: name, avatar: null, xp: 0, level: 1, isGuest: false });
const friend = (id: string, status: Friend['status'], name = id): Friend => ({ user: user(id, name), status, since: '2026-12-01T00:00:00Z' });
const note = (id: string, read = false, from = 'b'): AppNotification => ({ kind: 'friendRequest', from: user(from), id, at: '2026-12-10T10:00:00Z', read });

const overview = (): FriendsOverview => ({
  friends: [friend('f1', 'online', 'zed'), friend('f2', 'offline', 'amal')],
  incoming: [{ user: user('in'), at: '2026-12-10T09:00:00Z' }],
  outgoing: [{ user: user('out'), at: '2026-12-10T09:00:00Z' }],
});

beforeEach(() => {
  vi.useFakeTimers();
  call.mockClear();
  useApp.setState({ session: { token: 't', user: { id: 'me', displayName: 'me', isGuest: false, username: 'me' } } });
  useSocial.setState({ friends: null, notes: [], unread: 0, popups: [] });
  useAccountSettings.setState({ settings: null });
});
afterEach(() => vi.useRealTimers());

describe('friends & notifications store (D34–D37)', () => {
  it('relation of a player from my lists', () => {
    expect(relationOf(null, 'f1')).toBeNull();
    const o = overview();
    expect(relationOf(o, 'f1')).toBe('friend');
    expect(relationOf(o, 'in')).toBe('incoming');
    expect(relationOf(o, 'out')).toBe('outgoing');
    expect(relationOf(o, 'x')).toBe('none');
  });

  it('a new notification: newest first, counted unread, shown as a pop-up for a while (once)', () => {
    socialEvents.added(note('n1'));
    socialEvents.added(note('n2'));
    socialEvents.added(note('n2')); // the same one again (reconnect) is ignored
    let s = useSocial.getState();
    expect(s.notes.map((n) => n.id)).toEqual(['n2', 'n1']);
    expect(s.unread).toBe(2);
    expect(s.popups.map((n) => n.id)).toEqual(['n1', 'n2']);
    vi.advanceTimersByTime(10_000); // invitations and requests stay 9 s
    s = useSocial.getState();
    expect(s.popups).toEqual([]);
    expect(s.notes).toHaveLength(2);
  });

  it('pop-ups switched off: a new notification only joins the list and the count (D41)', () => {
    const s = defaultAccountSettings();
    useAccountSettings.setState({ settings: { ...s, notify: { ...s.notify, popups: false } } });
    socialEvents.added(note('n1'));
    const st = useSocial.getState();
    expect(st.notes.map((n) => n.id)).toEqual(['n1']);
    expect(st.unread).toBe(1);
    expect(st.popups).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('at most 3 pop-ups at a time', () => {
    for (const id of ['a', 'b', 'c', 'd']) socialEvents.added(note(id));
    expect(useSocial.getState().popups.map((n) => n.id)).toEqual(['b', 'c', 'd']);
  });

  it('a notification taken back (request answered or cancelled) leaves the list and the count', () => {
    socialEvents.added(note('n1'));
    useSocial.setState((s) => ({ notes: [...s.notes, note('old', true)] }));
    socialEvents.removed({ id: 'n1' });
    socialEvents.removed({ id: 'old' });
    const s = useSocial.getState();
    expect(s.notes).toEqual([]);
    expect(s.unread).toBe(0);
    expect(s.popups).toEqual([]);
  });

  it("a friend's status changes live and the list is sorted again; others are ignored", () => {
    useSocial.setState({ friends: overview() });
    socialEvents.status({ userId: 'f2', status: 'playing' });
    expect(useSocial.getState().friends!.friends.map((f) => [f.user.id, f.status])).toEqual([
      ['f2', 'playing'],
      ['f1', 'online'],
    ]);
    const before = useSocial.getState().friends;
    socialEvents.status({ userId: 'stranger', status: 'online' });
    expect(useSocial.getState().friends).toBe(before);
  });

  it('opening the list marks everything read (once)', async () => {
    socialEvents.added(note('n1'));
    await social.markRead();
    expect(useSocial.getState().unread).toBe(0);
    expect(useSocial.getState().notes.every((n) => n.read)).toBe(true);
    expect(call).toHaveBeenCalledWith('/notifications/read', { method: 'POST' });
    call.mockClear();
    await social.markRead(); // nothing unread: no request
    expect(call).not.toHaveBeenCalled();
  });

  it('accepting a request drops its notification and reloads my friends', async () => {
    socialEvents.added(note('n1', false, 'b'));
    call.mockImplementation(async (path) => (path === '/friends' ? overview() : undefined));
    await social.accept('b');
    expect(call).toHaveBeenCalledWith('/friends/requests/b/accept', { method: 'POST' });
    expect(useSocial.getState().notes).toEqual([]);
    expect(useSocial.getState().unread).toBe(0);
    expect(useSocial.getState().friends?.friends).toHaveLength(2);
  });

  it('a new account still choosing its username asks for no friends list (the server would refuse)', async () => {
    useApp.setState({ session: { token: 'n', user: { id: 'new', displayName: 'new', isGuest: false, username: null }, needsUsername: true } });
    await social.loadFriends();
    expect(call).not.toHaveBeenCalled();
    expect(useSocial.getState().friends).toBeNull();
  });

  it('guests have no friends list; signing out starts clean', async () => {
    useApp.setState({ session: { token: 'g', user: { id: 'guest', displayName: 'G', isGuest: true } } });
    useSocial.setState({ friends: overview() });
    await social.loadFriends();
    expect(useSocial.getState().friends).toBeNull();
    expect(call).not.toHaveBeenCalled();

    socialEvents.added(note('n1'));
    useApp.setState({ session: null });
    expect(useSocial.getState()).toMatchObject({ notes: [], unread: 0, popups: [] });
  });
});
