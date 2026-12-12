/**
 * Phase 5b — friends, status, invitations and notifications on screen (D34–D37):
 * the bell and its list, live pop-ups, the dashboard card, "invite friends"
 * and the friend button on profiles.
 */
import { achievementById, type AppNotification, type Friend, type PresenceStatus, type PublicUser, type RoomSnapshot } from '@l400/shared';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { client, RequestError } from '../net/client';
import { relationOf, social, useSocial } from '../net/social';
import { isGuest, toast, useApp } from '../net/store';
import { badgeName } from './badges';
import { Avatar, errorText, isolate, ltr, Modal } from './ui';

function failed(t: (k: string) => string, err: unknown): void {
  toast(errorText(t, err instanceof RequestError ? err.error.code : undefined), 'error');
}

/** Run an action with a busy flag; errors become a toast. */
export function useBusy(): [boolean, (fn: () => Promise<unknown>) => Promise<void>] {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return [
    busy,
    async (fn) => {
      setBusy(true);
      try {
        await fn();
      } catch (err) {
        failed(t, err);
      } finally {
        setBusy(false);
      }
    },
  ];
}

const DOT: Record<PresenceStatus, string> = {
  playing: 'bg-uno-red',
  lobby: 'bg-gold',
  watching: 'bg-uno-blue',
  online: 'bg-uno-green',
  offline: 'bg-white/30',
};

/** D35 — what friends see: never where. */
export function StatusLabel({ status }: { status: PresenceStatus }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-1.5 text-xs opacity-90" data-testid="friend-status" data-status={status}>
      <span className={`inline-block size-2.5 rounded-full ${DOT[status]}`} />
      {t(`friends.status.${status}`)}
    </span>
  );
}

/** Picture, name (to their profile) and status. */
export function FriendRow({ f, children }: { f: Friend | { user: PublicUser; status?: PresenceStatus }; children?: ReactNode }) {
  const u = f.user;
  const name = (
    <span className="block truncate font-bold">
      <bdi>{u.displayName}</bdi>
    </span>
  );
  return (
    <li className="flex items-center gap-3 rounded-2xl bg-white/5 p-2" data-testid={`friend-${u.username ?? u.id}`}>
      <Avatar name={u.displayName} avatar={u.avatar} userId={u.id} size={40} />
      <div className="min-w-0 flex-1">
        {u.username ? <Link to={`/u/${encodeURIComponent(u.username)}`}>{name}</Link> : name}
        {f.status && <StatusLabel status={f.status} />}
      </div>
      {children && <div className="flex shrink-0 items-center gap-1">{children}</div>}
    </li>
  );
}

// ---------------------------------------------------------------------------
// Notifications (D37)
// ---------------------------------------------------------------------------

function ago(iso: string, lang: string): string {
  const s = (Date.parse(iso) - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
  const a = Math.abs(s);
  if (a < 60) return rtf.format(0, 'second');
  if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (a < 86_400) return rtf.format(Math.round(s / 3600), 'hour');
  return rtf.format(Math.round(s / 86_400), 'day');
}

const ICON: Partial<Record<AppNotification['kind'], string>> = { levelUp: '⭐', welcome: '👋', achievement: '🏅' };

/**
 * One notification: who, what, when — and its buttons (accept, join, watch).
 * `onDone` runs when a button leaves the page (join / watch); an answered request simply leaves the list.
 */
function NoteItem({ n, fresh = false, onDone }: { n: AppNotification; fresh?: boolean; onDone?: () => void }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const lang = useApp((s) => s.settings.lang);
  const [busy, run] = useBusy();
  const go = (path: string) => {
    onDone?.();
    nav(path);
  };
  const who = n.kind === 'friendRequest' || n.kind === 'roomInvite' || n.kind === 'gameInvite' ? n.from : n.kind === 'friendAccepted' ? n.by : null;
  const name = who ? isolate(who.displayName) : '';
  let text = '';
  let actions: ReactNode = null;
  let icon = ICON[n.kind] ?? '🔔';
  switch (n.kind) {
    case 'friendRequest':
      text = t('notify.friendRequest', { name });
      actions = (
        <>
          <button className="btn btn-primary !px-3 !py-1 text-sm" disabled={busy} onClick={() => void run(() => social.accept(n.from.id))} data-testid="note-accept">
            ✔ {t('friends.accept')}
          </button>
          <button className="btn btn-ghost !px-3 !py-1 text-sm" disabled={busy} onClick={() => void run(() => social.reject(n.from.id))} aria-label={t('friends.reject')} data-testid="note-reject">
            ✕
          </button>
        </>
      );
      break;
    case 'friendAccepted':
      text = t('notify.friendAccepted', { name });
      break;
    case 'roomInvite':
      text = t('notify.roomInvite', { name });
      actions = (
        <button className="btn btn-primary !px-3 !py-1 text-sm" onClick={() => go(`/join/${n.code}`)} data-testid="note-join">
          ▶ {t('notify.join')}
        </button>
      );
      break;
    case 'gameInvite':
      text = t('notify.gameInvite', { name });
      actions = (
        <button className="btn btn-primary !px-3 !py-1 text-sm" onClick={() => go(`/watch/${n.code}`)} data-testid="note-watch">
          👁 {t('notify.watch')}
        </button>
      );
      break;
    case 'matchResult': {
      const [mine, theirs] = n.team === 0 ? n.teamScores : [n.teamScores[1], n.teamScores[0]];
      // mine first in reading order (both directions)
      const score = `${mine} : ${theirs}`;
      text = t(n.left ? 'notify.resultLeft' : `notify.result.${n.result}`, { score }) + (n.xp > 0 ? ` · ${t('notify.xp', { n: ltr(`+${n.xp}`) })}` : '');
      icon = n.left ? '🚪' : n.result === 'win' ? '🏆' : n.result === 'tie' ? '🤝' : '🃏';
      break;
    }
    case 'levelUp':
      text = t('notify.levelUp', { n: n.level });
      break;
    case 'welcome':
      text = t(n.keptGuest ? 'notify.welcomeKept' : 'notify.welcome');
      break;
    case 'achievement': {
      // D39: one notification per match lists the new badges — show the first, and how many more
      const first = achievementById(n.ids[0] ?? '');
      if (first) icon = first.icon;
      const badge = first ? isolate(badgeName(t, first)) : '';
      text = n.ids.length > 1 ? t('notify.achievementMore', { name: badge, n: n.ids.length - 1 }) : t('notify.achievement', { name: badge });
      actions = (
        <button className="btn btn-ghost !px-3 !py-1 text-sm" onClick={() => go('/me')} data-testid="note-badges">
          🏅 {t('notify.seeBadges')}
        </button>
      );
      break;
    }
  }
  return (
    <div className="flex items-start gap-3" data-testid="note" data-kind={n.kind}>
      {who ? (
        <Avatar name={who.displayName} avatar={who.avatar} userId={who.id} size={40} />
      ) : (
        <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-xl">{icon}</span>
      )}
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug">
          {fresh && <span className="me-1.5 inline-block size-2 rounded-full bg-gold align-middle" />}
          {text}
        </p>
        <time className="text-xs opacity-60" dateTime={n.at}>
          {ago(n.at, lang)}
        </time>
        {actions && <div className="mt-1.5 flex flex-wrap gap-1.5">{actions}</div>}
      </div>
    </div>
  );
}

function NotificationsPanel({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const notes = useSocial((s) => s.notes);
  const [fresh, setFresh] = useState<Set<string> | null>(null);
  useEffect(() => {
    useSocial.setState({ popups: [] }); // they are all in the list now
    void social.loadNotes().then(() => {
      setFresh(new Set(useSocial.getState().notes.filter((n) => !n.read).map((n) => n.id)));
      void social.markRead();
    });
  }, []);
  return (
    <Modal title={`🔔 ${t('notify.title')}`} onClose={onClose} testId="notifications">
      {fresh === null && notes.length === 0 ? (
        <p className="opacity-70">{t('common.loading')}</p>
      ) : notes.length === 0 ? (
        <p className="opacity-70" data-testid="notes-empty">
          {t('notify.none')}
        </p>
      ) : (
        <ul className="space-y-3">
          {notes.map((n) => (
            <li key={n.id} className="rounded-2xl bg-white/5 p-3">
              <NoteItem n={n} fresh={fresh?.has(n.id)} onDone={onClose} />
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/** The bell with the unread count; opening it shows the list and marks it read. */
export function Bell() {
  const { t } = useTranslation();
  const unread = useSocial((s) => s.unread);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn btn-ghost relative !px-3 !py-2" onClick={() => setOpen(true)} aria-label={t('notify.title')} data-testid="bell">
        🔔
        {unread > 0 && (
          <span className="absolute -end-1.5 -top-1.5 min-w-5 rounded-full bg-uno-red px-1 text-center text-xs font-black leading-5" data-testid="bell-count">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && <NotificationsPanel onClose={() => setOpen(false)} />}
    </>
  );
}

/** Live pop-ups for notifications that just arrived (invitations stay a little longer): under the bell. */
export function NotePopups() {
  const popups = useSocial((s) => s.popups);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-16 z-[60] flex flex-col items-center gap-2 px-3 sm:items-end sm:px-5" aria-live="polite">
      {popups.map((n) => (
        <div key={n.id} className="panel pop pointer-events-auto w-full max-w-sm !bg-night-800/95 p-3 shadow-2xl ring-1 ring-gold/40" data-testid="note-popup" data-kind={n.kind}>
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <NoteItem n={n} onDone={() => social.dismiss(n.id)} />
            </div>
            <button className="btn btn-ghost !px-2 !py-0.5 text-xs" onClick={() => social.dismiss(n.id)} aria-label="close">
              ✕
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Friends (D34)
// ---------------------------------------------------------------------------

/** Dashboard card: friends online first, requests waiting, a way to find more. */
export function FriendsCard() {
  const { t } = useTranslation();
  const friends = useSocial((s) => s.friends);
  useEffect(() => {
    void social.loadFriends();
  }, []);
  const list = friends?.friends ?? [];
  const waiting = friends?.incoming.length ?? 0;
  return (
    <section className="panel space-y-3 p-4" data-testid="friends-card">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-black">👥 {t('friends.title')}</h2>
        <Link to="/friends" className="text-sm underline opacity-80" data-testid="friends-all">
          {t('friends.all')}
        </Link>
      </div>
      {waiting > 0 && (
        <Link to="/friends?tab=requests" className="flex items-center justify-between rounded-2xl bg-gold/15 px-3 py-2 text-sm font-bold text-gold" data-testid="requests-waiting">
          <span>{t('friends.requestsWaiting', { n: waiting })}</span>
          <span>→</span>
        </Link>
      )}
      {friends && list.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm opacity-70">{t('friends.none')}</p>
          <Link to="/friends?tab=find" className="btn btn-ghost !py-1.5 text-sm" data-testid="find-friends">
            🔍 {t('friends.find')}
          </Link>
        </div>
      )}
      {list.length > 0 && (
        <ul className="space-y-2">
          {list.slice(0, 5).map((f) => (
            <FriendRow key={f.user.id} f={f} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** D34: removing is silent — the other player is not told. */
export function RemoveFriendDialog({ user, onClose }: { user: PublicUser; onClose: () => void }) {
  const { t } = useTranslation();
  const [busy, run] = useBusy();
  return (
    <Modal title={t('friends.remove')} onClose={onClose} testId="remove-friend-dialog">
      <p className="mb-4">{t('friends.removeQuestion', { name: isolate(user.displayName) })}</p>
      <div className="flex gap-2">
        <button className="btn btn-red flex-1" disabled={busy} onClick={() => void run(() => social.remove(user.id)).then(onClose)} data-testid="confirm-remove-friend">
          {t('friends.remove')}
        </button>
        <button className="btn btn-ghost flex-1" onClick={onClose}>
          {t('common.cancel')}
        </button>
      </div>
    </Modal>
  );
}

/** Profile: add / requested / accept / friends ✓ (remove after a confirmation) — or "not taking requests" (D42). */
export function FriendButton({ user, acceptsRequests = true }: { user: PublicUser; acceptsRequests?: boolean }) {
  const { t } = useTranslation();
  const session = useApp((s) => s.session);
  const friends = useSocial((s) => s.friends);
  const [confirm, setConfirm] = useState(false);
  const [busy, run] = useBusy();
  const guest = isGuest(session);
  useEffect(() => {
    if (!guest) void social.loadFriends();
  }, [guest]);
  if (guest || !session || user.isGuest || !user.username || user.id === session.user.id) return null;
  const rel = relationOf(friends, user.id);
  if (rel === null || rel === 'self') return null;
  if (rel === 'friend')
    return (
      <>
        <button className="btn btn-ghost" onClick={() => setConfirm(true)} data-testid="friend-state" data-relation="friend">
          ✓ {t('friends.isFriend')}
        </button>
        {confirm && <RemoveFriendDialog user={user} onClose={() => setConfirm(false)} />}
      </>
    );
  if (rel === 'incoming')
    return (
      <button className="btn btn-primary" disabled={busy} onClick={() => void run(() => social.accept(user.id))} data-testid="friend-state" data-relation="incoming">
        ✔ {t('friends.acceptRequest')}
      </button>
    );
  if (rel === 'none' && !acceptsRequests)
    return (
      <span className="rounded-full bg-white/10 px-3 py-1.5 text-sm font-bold opacity-80" data-testid="friend-state" data-relation="closed">
        🚫 {t('friends.notAccepting')}
      </span>
    );
  if (rel === 'outgoing')
    return (
      <div className="flex flex-col items-center gap-1" data-testid="friend-state" data-relation="outgoing">
        <span className="rounded-full bg-white/10 px-3 py-1.5 text-sm font-bold">⏳ {t('friends.requested')}</span>
        <button className="text-xs underline opacity-75" disabled={busy} onClick={() => void run(() => social.cancel(user.id))} data-testid="cancel-request">
          {t('friends.cancel')}
        </button>
      </div>
    );
  return (
    <button
      className="btn btn-primary"
      disabled={busy}
      onClick={() =>
        void run(async () => {
          const r = await social.request(user.id);
          toast(t(r.status === 'friends' ? 'friends.nowFriends' : 'friends.sentToast'));
        })
      }
      data-testid="add-friend"
      data-relation="none"
    >
      ＋ {t('friends.add')}
    </button>
  );
}

// ---------------------------------------------------------------------------
// Invitations (D36)
// ---------------------------------------------------------------------------

function InviteFriendsModal({ room, onClose }: { room: RoomSnapshot; onClose: () => void }) {
  const { t } = useTranslation();
  const friends = useSocial((s) => s.friends);
  const [sent, setSent] = useState<Record<string, true>>({});
  const [busy, run] = useBusy();
  useEffect(() => {
    void social.loadFriends();
  }, []);
  const here = new Set([
    ...room.seats.flatMap((s) => (s.occupant.kind === 'human' && !s.occupant.left ? [s.occupant.userId] : [])),
    ...room.spectators.map((s) => s.userId),
  ]);
  const watch = room.status === 'playing';

  async function invite(userId: string) {
    await client.request('room:invite', { userId });
    setSent((m) => ({ ...m, [userId]: true }));
    // D36: one invitation per friend per room per minute
    setTimeout(() => setSent(({ [userId]: _, ...rest }) => rest), 60_000);
  }

  const list = friends?.friends ?? [];
  return (
    <Modal title={t(watch ? 'friends.inviteWatchTitle' : 'friends.inviteTitle')} onClose={onClose} testId="invite-friends">
      {friends === null ? (
        <p className="opacity-70">{t('common.loading')}</p>
      ) : list.length === 0 ? (
        <div className="space-y-3">
          <p className="opacity-80">{t('friends.noFriendsInvite')}</p>
          <Link to="/friends?tab=find" className="btn btn-ghost w-full">
            🔍 {t('friends.find')}
          </Link>
        </div>
      ) : (
        <ul className="space-y-2">
          {list.map((f) => (
            <FriendRow key={f.user.id} f={f}>
              {here.has(f.user.id) ? (
                <span className="text-xs opacity-70">{t('friends.inRoom')}</span>
              ) : sent[f.user.id] ? (
                <span className="text-sm font-bold text-green-300" data-testid="invite-sent">
                  ✓ {t('friends.sent')}
                </span>
              ) : (
                <button className="btn btn-primary !px-3 !py-1 text-sm" disabled={busy} onClick={() => void run(() => invite(f.user.id))} data-testid="invite-friend">
                  {t('friends.invite')}
                </button>
              )}
            </FriendRow>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs opacity-70">{t(watch ? 'friends.inviteWatchHint' : 'friends.inviteHint')}</p>
    </Modal>
  );
}

/** Lobby (to play) and match (to watch): seated players with an account invite friends. */
export function InviteFriendsButton({ room, compact = false }: { room: RoomSnapshot; compact?: boolean }) {
  const { t } = useTranslation();
  const session = useApp((s) => s.session);
  const [open, setOpen] = useState(false);
  if (isGuest(session) || room.you.role !== 'player' || (room.status !== 'lobby' && room.status !== 'playing')) return null;
  return (
    <>
      <button
        className={compact ? 'btn btn-ghost !px-2.5 !py-1.5 sm:!px-3' : 'btn btn-ghost w-full max-w-md'}
        onClick={() => setOpen(true)}
        aria-label={t('friends.inviteFriends')}
        title={t('friends.inviteFriends')}
        data-testid="invite-friends-open"
      >
        👥{compact ? '' : ` ${t('friends.inviteFriends')}`}
      </button>
      {open && <InviteFriendsModal room={room} onClose={() => setOpen(false)} />}
    </>
  );
}
