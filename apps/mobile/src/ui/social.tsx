/**
 * Phase 6b — friends, status, invitations and notifications in the app
 * (D34–D37), like the web's: the bell and its list, live pop-ups, the home
 * card, "invite friends" and the friend button on profiles.
 */
import { client, isGuest, relationOf, social, toast, useApp, useSocial } from '@l400/client/net';
import { ago, describeNote, isolate, useBusy } from '@l400/client/ui';
import type { AppNotification, Friend, PresenceStatus, PublicUser, RoomSnapshot } from '@l400/shared';
import { router } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar, Btn, CountBadge, LinkText, Modal, Panel, Txt } from './kit';
import { Pop } from './motion';
import { colors } from './theme';

const DOT: Record<PresenceStatus, string> = {
  playing: colors['uno-red'],
  lobby: colors.gold,
  watching: colors['uno-blue'],
  online: colors['uno-green'],
  offline: 'rgba(255,255,255,0.3)',
};

/** A player's profile page. */
export function openProfile(username: string | null | undefined): void {
  if (username) router.push(`/u/${encodeURIComponent(username)}`);
}

/** D35 — what friends see: never where. */
export function StatusLabel({ status }: { status: PresenceStatus }) {
  const { t } = useTranslation();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }} testID="friend-status" dataSet={{ status }}>
      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: DOT[status] }} />
      <Txt size={12} color="rgba(255,255,255,0.9)">
        {t(`friends.status.${status}`)}
      </Txt>
    </View>
  );
}

/** Picture, name (to their profile) and status, with buttons at the end. */
export function FriendRow({ f, children }: { f: Friend | { user: PublicUser; status?: PresenceStatus }; children?: ReactNode }) {
  const u = f.user;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)', padding: 8 }} testID={`friend-${u.username ?? u.id}`}>
      <Avatar name={u.displayName} avatar={u.avatar} userId={u.id} size={40} />
      <Pressable style={{ flex: 1, minWidth: 0 }} onPress={() => openProfile(u.username)} disabled={!u.username} accessibilityRole={u.username ? 'link' : undefined}>
        <Txt weight="bold" numberOfLines={1}>
          {u.displayName}
        </Txt>
        {'status' in f && f.status && <StatusLabel status={f.status} />}
      </Pressable>
      {children && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>{children}</View>}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Notifications (D37)
// ---------------------------------------------------------------------------

/**
 * One notification: who, what, when — and its buttons (accept, join, watch).
 * `onDone` runs when a button leaves the screen (join / watch); an answered request simply leaves the list.
 */
function NoteItem({ n, fresh = false, onDone }: { n: AppNotification; fresh?: boolean; onDone?: () => void }) {
  const { t } = useTranslation();
  const lang = useApp((s) => s.settings.lang);
  const [busy, run] = useBusy();
  const { text, who, icon, action } = describeNote(n, t);
  const go = (path: string) => {
    onDone?.();
    router.push(path as never);
  };
  let actions: ReactNode = null;
  if (action?.kind === 'answer')
    actions = (
      <>
        <Btn small variant="primary" label={`✔ ${t('friends.accept')}`} disabled={busy} onPress={() => void run(() => social.accept(action.userId))} testID="note-accept" />
        <Btn small label="✕" disabled={busy} onPress={() => void run(() => social.reject(action.userId))} accessibilityLabel={t('friends.reject')} testID="note-reject" />
      </>
    );
  else if (action?.kind === 'join') actions = <Btn small variant="primary" label={`▶ ${t('notify.join')}`} onPress={() => go(action.path)} testID="note-join" />;
  else if (action?.kind === 'watch') actions = <Btn small variant="primary" label={`👁 ${t('notify.watch')}`} onPress={() => go(action.path)} testID="note-watch" />;
  else if (action?.kind === 'badges') actions = <Btn small label={`🏅 ${t('notify.seeBadges')}`} onPress={() => go(action.path)} testID="note-badges" />;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }} testID="note" dataSet={{ kind: n.kind }}>
      {who ? (
        <Avatar name={who.displayName} avatar={who.avatar} userId={who.id} size={40} />
      ) : (
        <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: 'rgba(255,255,255,0.1)', alignItems: 'center', justifyContent: 'center' }}>
          <Txt size={20}>{icon}</Txt>
        </View>
      )}
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <Txt size={14}>
          {fresh ? <Txt color={colors.gold}>● </Txt> : null}
          {text}
        </Txt>
        <Txt size={12} color="rgba(255,255,255,0.6)">
          {ago(n.at, lang)}
        </Txt>
        {actions && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>{actions}</View>}
      </View>
    </View>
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
    <Modal title={`🔔 ${t('notify.title')}`} onClose={onClose} testID="notifications">
      {fresh === null && notes.length === 0 ? (
        <Txt color={colors.muted}>{t('common.loading')}</Txt>
      ) : notes.length === 0 ? (
        <Txt color={colors.muted} testID="notes-empty">
          {t('notify.none')}
        </Txt>
      ) : (
        <View style={{ gap: 10 }}>
          {notes.map((n) => (
            <View key={n.id} style={{ borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.05)', padding: 12 }}>
              <NoteItem n={n} fresh={fresh?.has(n.id)} onDone={onClose} />
            </View>
          ))}
        </View>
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
      <View>
        <Btn small label="🔔" onPress={() => setOpen(true)} accessibilityLabel={t('notify.title')} testID="bell" />
        <CountBadge n={unread} testID="bell-count" />
      </View>
      {open && <NotificationsPanel onClose={() => setOpen(false)} />}
    </>
  );
}

/** Live pop-ups for notifications that just arrived (invitations stay a little longer), near the top of the screen. */
export function NotePopups() {
  const popups = useSocial((s) => s.popups);
  const insets = useSafeAreaInsets();
  if (popups.length === 0) return null;
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', left: 12, right: 12, top: insets.top + 56, alignItems: 'center', gap: 8, zIndex: 58, elevation: 58 }}>
      {popups.map((n) => (
        <Pop key={n.id} style={{ width: '100%', maxWidth: 384 }}>
          <View style={{ backgroundColor: 'rgba(26,18,48,0.97)', borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,212,0,0.4)', padding: 12, flexDirection: 'row', alignItems: 'flex-start', gap: 8 }} testID="note-popup" dataSet={{ kind: n.kind }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <NoteItem n={n} onDone={() => social.dismiss(n.id)} />
            </View>
            <Btn small label="✕" onPress={() => social.dismiss(n.id)} accessibilityLabel="close" style={{ paddingHorizontal: 8, paddingVertical: 2 }} />
          </View>
        </Pop>
      ))}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Friends (D34)
// ---------------------------------------------------------------------------

/** Home card: friends online first, requests waiting, a way to find more. */
export function FriendsCard() {
  const { t } = useTranslation();
  const friends = useSocial((s) => s.friends);
  useEffect(() => {
    void social.loadFriends();
  }, []);
  const list = friends?.friends ?? [];
  const waiting = friends?.incoming.length ?? 0;
  return (
    <Panel style={{ gap: 10 }} testID="friends-card">
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Txt weight="black">👥 {t('friends.title')}</Txt>
        <LinkText label={t('friends.all')} onPress={() => router.push('/friends')} testID="friends-all" />
      </View>
      {waiting > 0 && (
        <Pressable
          onPress={() => router.push({ pathname: '/friends', params: { tab: 'requests' } })}
          style={{ flexDirection: 'row', justifyContent: 'space-between', borderRadius: 16, backgroundColor: 'rgba(255,212,0,0.15)', paddingHorizontal: 12, paddingVertical: 8 }}
          testID="requests-waiting"
        >
          <Txt weight="bold" size={14} color={colors.gold}>
            {t('friends.requestsWaiting', { n: waiting })}
          </Txt>
          <Txt weight="bold" color={colors.gold}>
            ›
          </Txt>
        </Pressable>
      )}
      {friends && list.length === 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <Txt size={14} color={colors.muted}>
            {t('friends.none')}
          </Txt>
          <Btn small label={`🔍 ${t('friends.find')}`} onPress={() => router.push({ pathname: '/friends', params: { tab: 'find' } })} testID="find-friends" />
        </View>
      )}
      {list.length > 0 && (
        <View style={{ gap: 6 }}>
          {list.slice(0, 5).map((f) => (
            <FriendRow key={f.user.id} f={f} />
          ))}
        </View>
      )}
    </Panel>
  );
}

/** D34: removing is silent — the other player is not told. */
export function RemoveFriendDialog({ user, onClose }: { user: PublicUser; onClose: () => void }) {
  const { t } = useTranslation();
  const [busy, run] = useBusy();
  return (
    <Modal title={t('friends.remove')} onClose={onClose} testID="remove-friend-dialog">
      <Txt style={{ marginBottom: 16 }}>{t('friends.removeQuestion', { name: isolate(user.displayName) })}</Txt>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn variant="red" label={t('friends.remove')} disabled={busy} onPress={() => void run(() => social.remove(user.id)).then(onClose)} style={{ flex: 1 }} testID="confirm-remove-friend" />
        <Btn label={t('common.cancel')} onPress={onClose} style={{ flex: 1 }} />
      </View>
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
        <Btn label={`✓ ${t('friends.isFriend')}`} onPress={() => setConfirm(true)} testID="friend-state" dataSet={{ relation: 'friend' }} />
        {confirm && <RemoveFriendDialog user={user} onClose={() => setConfirm(false)} />}
      </>
    );
  if (rel === 'incoming')
    return <Btn variant="primary" label={`✔ ${t('friends.acceptRequest')}`} disabled={busy} onPress={() => void run(() => social.accept(user.id))} testID="friend-state" dataSet={{ relation: 'incoming' }} />;
  if (rel === 'none' && !acceptsRequests)
    return (
      <View testID="friend-state" dataSet={{ relation: 'closed' }}>
        <Txt weight="bold" size={14} color={colors.muted}>
          🚫 {t('friends.notAccepting')}
        </Txt>
      </View>
    );
  if (rel === 'outgoing')
    return (
      <View style={{ alignItems: 'center', gap: 4 }} testID="friend-state" dataSet={{ relation: 'outgoing' }}>
        <Txt weight="bold" size={14}>
          ⏳ {t('friends.requested')}
        </Txt>
        <LinkText label={t('friends.cancel')} size={12} onPress={() => void run(() => social.cancel(user.id))} testID="cancel-request" />
      </View>
    );
  return (
    <Btn
      variant="primary"
      label={`＋ ${t('friends.add')}`}
      disabled={busy}
      onPress={() =>
        void run(async () => {
          const r = await social.request(user.id);
          toast(t(r.status === 'friends' ? 'friends.nowFriends' : 'friends.sentToast'));
        })
      }
      testID="add-friend"
      dataSet={{ relation: 'none' }}
    />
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
    <Modal title={t(watch ? 'friends.inviteWatchTitle' : 'friends.inviteTitle')} onClose={onClose} testID="invite-friends">
      {friends === null ? (
        <Txt color={colors.muted}>{t('common.loading')}</Txt>
      ) : list.length === 0 ? (
        <View style={{ gap: 12 }}>
          <Txt color={colors.muted}>{t('friends.noFriendsInvite')}</Txt>
          <Btn
            label={`🔍 ${t('friends.find')}`}
            onPress={() => {
              onClose();
              router.push({ pathname: '/friends', params: { tab: 'find' } });
            }}
          />
        </View>
      ) : (
        <View style={{ gap: 6 }}>
          {list.map((f) => (
            <FriendRow key={f.user.id} f={f}>
              {here.has(f.user.id) ? (
                <Txt size={12} color={colors.muted}>
                  {t('friends.inRoom')}
                </Txt>
              ) : sent[f.user.id] ? (
                <Txt weight="bold" size={14} color={colors.green} testID="invite-sent">
                  ✓ {t('friends.sent')}
                </Txt>
              ) : (
                <Btn small variant="primary" label={t('friends.invite')} disabled={busy} onPress={() => void run(() => invite(f.user.id))} testID="invite-friend" />
              )}
            </FriendRow>
          ))}
        </View>
      )}
      <Txt size={12} color={colors.muted} style={{ marginTop: 12 }}>
        {t(watch ? 'friends.inviteWatchHint' : 'friends.inviteHint')}
      </Txt>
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
      <Btn
        small={compact}
        label={compact ? '👥' : `👥 ${t('friends.inviteFriends')}`}
        onPress={() => setOpen(true)}
        accessibilityLabel={t('friends.inviteFriends')}
        style={compact ? undefined : { width: '100%' }}
        testID="invite-friends-open"
      />
      {open && <InviteFriendsModal room={room} onClose={() => setOpen(false)} />}
    </>
  );
}
