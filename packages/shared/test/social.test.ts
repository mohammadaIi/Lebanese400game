import { describe, expect, it } from 'vitest';
import { isActionable, parseC2S, type PresenceStatus, SendFriendRequestSchema, searchPrefix, SOCIAL_LIMITS, sortFriends } from '../src';

describe('friends and notifications (D34–D37)', () => {
  it('search: look-alikes match, at least 2 letters, junk dropped', () => {
    expect(searchPrefix('a')).toBeNull();
    expect(searchPrefix('  ')).toBeNull();
    expect(searchPrefix('Ka')).toBe('ka');
    expect(searchPrefix('KARIM_4')).toBe('karim_4');
    // D31 look-alikes: hamza forms, ى/ي, diacritics, tatweel
    expect(searchPrefix('أحمـد')).toBe('احمد');
    expect(searchPrefix('مُصطفى')).toBe('مصطفي');
    // nothing that could break a database pattern survives
    expect(searchPrefix('%ka%')).toBe('ka');
    expect(searchPrefix("ka'; drop")).toBe('kadrop');
    expect(searchPrefix('x'.repeat(80))).toHaveLength(20);
  });

  it('friends are listed online first (playing, lobby, watching, online), then offline, then by name', () => {
    const f = (name: string, status: PresenceStatus) => ({ user: { displayName: name }, status });
    const sorted = sortFriends([f('Zed', 'offline'), f('Bob', 'online'), f('Amy', 'offline'), f('Cy', 'playing'), f('Dee', 'lobby'), f('Eve', 'watching')]);
    expect(sorted.map((x) => x.user.displayName)).toEqual(['Cy', 'Dee', 'Eve', 'Bob', 'Amy', 'Zed']);
  });

  it('requests name a player by id only; invitations carry only the friend (the room comes from the login)', () => {
    expect(SendFriendRequestSchema.safeParse({ userId: '00000000-0000-4000-8000-000000000001' }).success).toBe(true);
    expect(SendFriendRequestSchema.safeParse({ userId: 'karim' }).success).toBe(false);
    expect(SendFriendRequestSchema.safeParse({ userId: '00000000-0000-4000-8000-000000000001', from: 'x' }).success).toBe(false);
    expect(parseC2S('room:invite', { userId: '00000000-0000-4000-8000-000000000001' }).ok).toBe(true);
    expect(parseC2S('room:invite', { userId: '00000000-0000-4000-8000-000000000001', code: 'ABCDEF' }).ok).toBe(false);
    expect(parseC2S('room:invite', {}).ok).toBe(false);
  });

  it('only requests and invitations carry actions; limits match the decisions', () => {
    const someone = { id: 'x', username: 'x', displayName: 'x', avatar: null, xp: 0, level: 1, isGuest: false };
    expect(isActionable({ kind: 'friendRequest', from: someone })).toBe(true);
    expect(isActionable({ kind: 'roomInvite', from: someone, code: 'ABCDEF' })).toBe(true);
    expect(isActionable({ kind: 'gameInvite', from: someone, code: 'ABCDEF' })).toBe(true);
    expect(isActionable({ kind: 'friendAccepted', by: someone })).toBe(false);
    expect(isActionable({ kind: 'levelUp', level: 3 })).toBe(false);
    expect(SOCIAL_LIMITS).toMatchObject({ friends: 200, outgoingRequests: 50, requestsPerHour: 30, searchResults: 10, notificationsKept: 100, inviteCooldownMs: 60_000 });
  });
});
