import { levelFor, type PublicUser } from '@l400/shared';
import type { AccountRecord } from '../db/repository';

/** What anyone may see about a player (brief §12.2): no email, no login ids. */
export function publicUser(u: AccountRecord): PublicUser {
  return {
    id: u.id,
    username: u.username,
    displayName: u.username ?? u.displayName,
    avatar: u.avatar,
    xp: u.xp,
    level: levelFor(u.xp).level,
    isGuest: u.isGuest,
  };
}
