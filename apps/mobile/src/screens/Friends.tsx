/**
 * Friends in the app (D34–D35), as on the web: my friends with their status,
 * requests waiting (mine and theirs), and a search by username. Accounts only.
 */
import { client, isGuest, relationOf, social, toast, useApp, useSocial } from '@l400/client/net';
import { ltr, useBusy } from '@l400/client/ui';
import { type PlayerSearchResult, type PublicUser, searchPrefix, SOCIAL_LIMITS } from '@l400/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountsEnabled } from '../net/auth';
import { goBack } from '../nav';
import { Btn, Field, Header, Panel, Screen, Tabs, Txt } from '../ui/kit';
import { SettingsButton } from '../ui/settings';
import { Bell, FriendRow, RemoveFriendDialog } from '../ui/social';
import { colors } from '../ui/theme';

const TABS = ['friends', 'requests', 'find'] as const;
type Tab = (typeof TABS)[number];

export function Friends() {
  const { t } = useTranslation();
  const session = useApp((s) => s.session);
  const guest = isGuest(session);
  const params = useLocalSearchParams<{ tab?: string }>();
  const tab: Tab = TABS.find((x) => x === params.tab) ?? 'friends';
  const waiting = useSocial((s) => s.friends?.incoming.length ?? 0);

  useEffect(() => {
    client.connect();
    if (!guest) void social.loadFriends();
  }, [guest, session?.token]);

  return (
    <Screen scroll testID="friends-page">
      <View style={{ width: '100%', maxWidth: 768, alignSelf: 'center', gap: 12 }}>
        <Header
          title={`👥 ${t('friends.title')}`}
          onBack={goBack}
          backTestID="friends-back"
          right={
            <>
              {session && <Bell />}
              <SettingsButton />
            </>
          }
        />
        {guest ? (
          <Panel style={{ alignItems: 'center', gap: 12, padding: 20 }} testID="friends-guest">
            <Txt weight="black" size={20} style={{ textAlign: 'center' }}>
              {t('friends.accountsOnly')}
            </Txt>
            <Txt color="rgba(255,255,255,0.8)" style={{ textAlign: 'center' }}>
              {t('friends.accountsOnlyHint')}
            </Txt>
            {accountsEnabled && <Btn variant="primary" label={t('auth.signUp')} onPress={() => router.push('/account')} testID="friends-sign-up" />}
          </Panel>
        ) : (
          <>
            <Tabs tabs={TABS} value={tab} onChange={(x) => router.setParams({ tab: x })} label={(x) => t(`friends.tabs.${x}`)} count={{ requests: waiting }} />
            {tab === 'friends' && <FriendsTab />}
            {tab === 'requests' && <RequestsTab />}
            {tab === 'find' && <FindTab />}
          </>
        )}
      </View>
    </Screen>
  );
}

function Muted({ children, testID }: { children: string; testID?: string }) {
  return (
    <Txt size={14} color={colors.muted} testID={testID}>
      {children}
    </Txt>
  );
}

function FriendsTab() {
  const { t } = useTranslation();
  const friends = useSocial((s) => s.friends);
  const [removing, setRemoving] = useState<PublicUser | null>(null);
  if (!friends) return <Muted>{t('common.loading')}</Muted>;
  const list = friends.friends;
  const online = list.filter((f) => f.status !== 'offline').length;
  return (
    <Panel style={{ gap: 10 }} testID="friends-list">
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Txt weight="bold" size={14}>
          {t('friends.count', { n: ltr(`${list.length} / ${SOCIAL_LIMITS.friends}`) })}
        </Txt>
        {list.length > 0 && <Muted>{t('friends.online', { n: online })}</Muted>}
      </View>
      {list.length === 0 ? (
        <View style={{ alignItems: 'center', gap: 12 }}>
          <Muted>{t('friends.none')}</Muted>
          <Btn variant="primary" label={`🔍 ${t('friends.find')}`} onPress={() => router.setParams({ tab: 'find' })} testID="find-friends" />
        </View>
      ) : (
        <View style={{ gap: 6 }}>
          {list.map((f) => (
            <FriendRow key={f.user.id} f={f}>
              <Btn small label="✕" onPress={() => setRemoving(f.user)} accessibilityLabel={t('friends.remove')} testID="remove-friend" />
            </FriendRow>
          ))}
        </View>
      )}
      {removing && <RemoveFriendDialog user={removing} onClose={() => setRemoving(null)} />}
    </Panel>
  );
}

function RequestsTab() {
  const { t } = useTranslation();
  const friends = useSocial((s) => s.friends);
  const [busy, run] = useBusy();
  if (!friends) return <Muted>{t('common.loading')}</Muted>;
  const { incoming, outgoing } = friends;
  if (incoming.length === 0 && outgoing.length === 0)
    return (
      <Panel style={{ alignItems: 'center', padding: 20 }} testID="no-requests">
        <Txt color="rgba(255,255,255,0.8)">{t('friends.noRequests')}</Txt>
      </Panel>
    );
  return (
    <>
      {incoming.length > 0 && (
        <Panel style={{ gap: 10 }} testID="incoming">
          <Txt weight="black">{t('friends.incoming')}</Txt>
          {incoming.map((r) => (
            <FriendRow key={r.user.id} f={r}>
              <Btn small variant="primary" label={`✔ ${t('friends.accept')}`} disabled={busy} onPress={() => void run(() => social.accept(r.user.id))} testID="accept-request" />
              <Btn small label={t('friends.reject')} disabled={busy} onPress={() => void run(() => social.reject(r.user.id))} testID="reject-request" />
            </FriendRow>
          ))}
        </Panel>
      )}
      {outgoing.length > 0 && (
        <Panel style={{ gap: 10 }} testID="outgoing">
          <Txt weight="black">{t('friends.outgoing')}</Txt>
          {outgoing.map((r) => (
            <FriendRow key={r.user.id} f={r}>
              <Btn small label={t('friends.cancel')} disabled={busy} onPress={() => void run(() => social.cancel(r.user.id))} testID="cancel-request" />
            </FriendRow>
          ))}
        </Panel>
      )}
    </>
  );
}

/** D34: search accounts by username (look-alikes match, at least 2 letters). */
function FindTab() {
  const { t } = useTranslation();
  const friends = useSocial((s) => s.friends);
  const [q, setQ] = useState('');
  const [results, setResults] = useState<PlayerSearchResult[] | null>(null);
  const [busy, run] = useBusy();
  const seq = useRef(0);
  const prefix = searchPrefix(q);

  useEffect(() => {
    const n = ++seq.current;
    if (!prefix) {
      setResults(null);
      return;
    }
    const timer = setTimeout(() => {
      social
        .search(q)
        .then((r) => {
          if (n === seq.current) setResults(r);
        })
        .catch(() => {
          if (n === seq.current) setResults([]);
        });
    }, 250);
    return () => clearTimeout(timer);
    // the prefix decides whether the answer can change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefix]);

  return (
    <Panel style={{ gap: 10 }} testID="find">
      <Field
        value={q}
        onChangeText={setQ}
        placeholder={t('friends.searchPlaceholder')}
        accessibilityLabel={t('friends.searchPlaceholder')}
        autoComplete="off"
        autoCapitalize="none"
        maxLength={30}
        autoFocus
        returnKeyType="search"
        testID="friend-search"
      />
      {!prefix ? (
        <Muted>{t('friends.searchHint')}</Muted>
      ) : results === null ? (
        <Muted>{t('common.loading')}</Muted>
      ) : results.length === 0 ? (
        <Muted testID="no-results">{t('friends.noResults')}</Muted>
      ) : (
        <View style={{ gap: 6 }} testID="search-results">
          {results.map((r) => {
            // my lists are the freshest answer (they change as I act)
            const rel = r.relation === 'self' ? 'self' : (relationOf(friends, r.user.id) ?? r.relation);
            return (
              <FriendRow key={r.user.id} f={{ user: r.user }}>
                {rel === 'self' ? (
                  <Muted>{t('common.you')}</Muted>
                ) : rel === 'friend' ? (
                  <View dataSet={{ relation: 'friend' }}>
                    <Txt weight="bold" size={14} color={colors.green}>
                      ✓ {t('friends.isFriend')}
                    </Txt>
                  </View>
                ) : rel === 'incoming' ? (
                  <Btn small variant="primary" label={`✔ ${t('friends.accept')}`} disabled={busy} onPress={() => void run(() => social.accept(r.user.id))} testID="accept-request" />
                ) : rel === 'outgoing' ? (
                  <Btn small label={`⏳ ${t('friends.cancel')}`} disabled={busy} onPress={() => void run(() => social.cancel(r.user.id))} testID="cancel-request" dataSet={{ relation: 'outgoing' }} />
                ) : (
                  <Btn
                    small
                    variant="primary"
                    label={`＋ ${t('friends.add')}`}
                    disabled={busy}
                    onPress={() =>
                      void run(async () => {
                        const res = await social.request(r.user.id);
                        toast(t(res.status === 'friends' ? 'friends.nowFriends' : 'friends.sentToast'));
                      })
                    }
                    testID="add-friend"
                  />
                )}
              </FriendRow>
            );
          })}
        </View>
      )}
    </Panel>
  );
}
