/**
 * Phase 5b — what a notification says (D37), shared by the web's and the phone
 * apps' bell, list and pop-ups: the text, whose picture (or which icon) goes
 * with it, and what its buttons do.
 */
import { achievementById, type AppNotification, type PublicUser } from '@l400/shared';
import type { TFunction } from 'i18next';
import { badgeName } from './badges';
import { isolate, ltr } from './text';

/**
 * The buttons: answer a friend request (accept / reject), go to the room to play
 * (`/join/CODE`) or to watch (`/watch/CODE`), or see my badges (`/me`).
 */
export type NoteAction = { kind: 'answer'; userId: string } | { kind: 'join'; path: string } | { kind: 'watch'; path: string } | { kind: 'badges'; path: '/me' } | null;

export interface NoteView {
  text: string;
  /** The player it is about: their picture is shown. Otherwise `icon`. */
  who: PublicUser | null;
  icon: string;
  action: NoteAction;
}

const ICON: Partial<Record<AppNotification['kind'], string>> = { levelUp: '⭐', welcome: '👋', achievement: '🏅' };

export function describeNote(n: AppNotification, t: TFunction): NoteView {
  const who = n.kind === 'friendRequest' || n.kind === 'roomInvite' || n.kind === 'gameInvite' ? n.from : n.kind === 'friendAccepted' ? n.by : null;
  const name = who ? isolate(who.displayName) : '';
  const view: NoteView = { text: '', who, icon: ICON[n.kind] ?? '🔔', action: null };
  switch (n.kind) {
    case 'friendRequest':
      view.text = t('notify.friendRequest', { name });
      view.action = { kind: 'answer', userId: n.from.id };
      break;
    case 'friendAccepted':
      view.text = t('notify.friendAccepted', { name });
      break;
    case 'roomInvite':
      view.text = t('notify.roomInvite', { name });
      view.action = { kind: 'join', path: `/join/${n.code}` };
      break;
    case 'gameInvite':
      view.text = t('notify.gameInvite', { name });
      view.action = { kind: 'watch', path: `/watch/${n.code}` };
      break;
    case 'matchResult': {
      const [mine, theirs] = n.team === 0 ? n.teamScores : [n.teamScores[1], n.teamScores[0]];
      // mine first in reading order (both directions)
      const score = `${mine} : ${theirs}`;
      view.text = t(n.left ? 'notify.resultLeft' : `notify.result.${n.result}`, { score }) + (n.xp > 0 ? ` · ${t('notify.xp', { n: ltr(`+${n.xp}`) })}` : '');
      view.icon = n.left ? '🚪' : n.result === 'win' ? '🏆' : n.result === 'tie' ? '🤝' : '🃏';
      break;
    }
    case 'levelUp':
      view.text = t('notify.levelUp', { n: n.level });
      break;
    case 'welcome':
      view.text = t(n.keptGuest ? 'notify.welcomeKept' : 'notify.welcome');
      break;
    case 'achievement': {
      // D39: one notification per match lists the new badges — show the first, and how many more
      const first = achievementById(n.ids[0] ?? '');
      if (first) view.icon = first.icon;
      const badge = first ? isolate(badgeName(t, first)) : '';
      view.text = n.ids.length > 1 ? t('notify.achievementMore', { name: badge, n: n.ids.length - 1 }) : t('notify.achievement', { name: badge });
      view.action = { kind: 'badges', path: '/me' };
      break;
    }
  }
  return view;
}
