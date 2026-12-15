/**
 * Player profile in the app (brief §12.2), as on the web: picture, username
 * (the public player ID), level and XP, ranks, numbers, badges and match
 * history — nothing private. On my own profile: change the picture (12
 * characters, or a photo for accounts, D33/D50) and the username.
 */
import { api, isGuest, RequestError, toast, useAccountSettings, useApp } from '@l400/client/net';
import { errorText } from '@l400/client/ui';
import { ACHIEVEMENTS, AVATAR_PRESETS, type MatchSummary, type PublicProfile, usernameKey } from '@l400/shared';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { pickPhoto } from '../net/photo';
import { goBack } from '../nav';
import { AchievementGrid } from '../ui/achievements';
import { Avatar, Btn, Chip, Header, Modal, Panel, Screen, Skeleton, Txt } from '../ui/kit';
import { LevelBar, MatchRow, RanksStrip, StatTiles } from '../ui/profileParts';
import { OpenSettingsButton, SettingsButton } from '../ui/settings';
import { Bell, FriendButton } from '../ui/social';
import { colors } from '../ui/theme';
import { ChooseUsername } from './Account';

export function Profile({ own = false, username = '' }: { own?: boolean; username?: string }) {
  const { t } = useTranslation();
  const session = useApp((s) => s.session);
  const [data, setData] = useState<PublicProfile | null>(null);
  // by id too, so it stays mine for the moment my name changes and the address still has the old one
  const mine = own || (!!session && data?.user.id === session.user.id) || (!!session?.user.username && usernameKey(session.user.username) === usernameKey(username));
  const myName = session?.user.username;
  const [missing, setMissing] = useState(false);
  const [older, setOlder] = useState<MatchSummary[]>([]);
  const [done, setDone] = useState(false);
  const [editing, setEditing] = useState(false);
  // D42: I hid myself from the rankings — my profile shows no ranks, and says why
  const hiddenFromRankings = useAccountSettings((s) => s.settings?.privacy.rankings === false);

  const load = useCallback(() => {
    setMissing(false);
    (own ? api.myProfile() : api.profile(username))
      .then((p) => {
        setData(p);
        setOlder([]);
        setDone(p.recent.length < 10);
      })
      .catch(() => setMissing(true));
  }, [own, username]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!mine || !data) return;
    // I changed my name: follow it to its new address (the old one no longer finds me) — that reloads the page
    if (!own && myName && myName !== username) router.setParams({ username: myName });
    else load(); // my picture changed, or I hid myself from the rankings (or showed myself again)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.avatar, myName, hiddenFromRankings]);

  async function more() {
    const all = [...(data?.recent ?? []), ...older];
    const last = all.at(-1);
    if (!last) return;
    const page = await api.matches(own ? null : username, last.endedAt).catch(() => []);
    setOlder((o) => [...o, ...page]);
    if (page.length < 20) setDone(true);
  }

  if (missing)
    return (
      <Screen testID="profile-missing">
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
          <Txt size={18}>{t('profile.notFound')}</Txt>
          <Btn label={`← ${t('auth.back')}`} onPress={goBack} />
        </View>
      </Screen>
    );

  const u = data?.user;
  const matches = [...(data?.recent ?? []), ...older];
  return (
    <Screen scroll testID="profile">
      <View style={{ width: '100%', maxWidth: 768, alignSelf: 'center', gap: 12 }}>
        <Header
          onBack={goBack}
          backTestID="profile-back"
          right={
            <>
              {session && <Bell />}
              <SettingsButton />
            </>
          }
        />
        {!data && <Skeleton rows={3} height={96} />}
        {u && (
          <Panel style={{ alignItems: 'center', gap: 12 }}>
            <Avatar name={u.displayName} size={96} avatar={u.avatar} userId={u.id} />
            <View style={{ width: '100%', alignItems: 'center', gap: 6 }}>
              <Txt weight="black" size={28} numberOfLines={1} testID="profile-name">
                {u.displayName}
              </Txt>
              {u.username && (
                <Txt size={14} color={colors.muted}>
                  {t('profile.playerId')}: <Txt size={14} color={colors.muted} style={{ writingDirection: 'ltr' }}>{`@${u.username}`}</Txt>
                </Txt>
              )}
              <LevelBar xp={u.xp} />
              {data?.ranks && <RanksStrip ranks={data.ranks} />}
              {mine && data && !data.ranks && hiddenFromRankings && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 8 }} testID="rankings-hidden">
                  <Chip>🙈 {t('rankings.hidden')}</Chip>
                  <OpenSettingsButton tab="privacy" />
                </View>
              )}
            </View>
            {mine ? <Btn label={`✏️ ${t('profile.edit')}`} onPress={() => setEditing(true)} testID="edit-profile" /> : <FriendButton user={u} acceptsRequests={data?.acceptsRequests} />}
          </Panel>
        )}
        {data && (
          <Panel>
            <StatTiles stats={data.stats} full />
          </Panel>
        )}
        {data && (
          <Panel style={{ gap: 12 }} testID="achievements-section">
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <Txt weight="black">🏅 {t('achievements.title')}</Txt>
              <View style={{ borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 10, paddingVertical: 2 }} testID="achievements-count">
                <Txt weight="black" size={14} style={{ writingDirection: 'ltr' }}>{`${data.achievements.unlocked.length} / ${ACHIEVEMENTS.length}`}</Txt>
              </View>
            </View>
            <AchievementGrid view={data.achievements} />
          </Panel>
        )}
        {data && (
          <Panel style={{ gap: 10 }}>
            <Txt weight="black">{t('profile.history')}</Txt>
            {matches.length === 0 && (
              <Txt size={14} color={colors.muted}>
                {t('profile.noMatches')}
              </Txt>
            )}
            {matches.map((m) => (
              <MatchRow key={m.matchId} m={m} />
            ))}
            {!done && matches.length > 0 && <Btn label={t('profile.loadMore')} onPress={() => void more()} testID="load-more" />}
          </Panel>
        )}
      </View>
      {editing && <ProfileEditor onClose={() => setEditing(false)} />}
    </Screen>
  );
}

/** My picture (12 characters, or a photo for accounts) and my username. */
function ProfileEditor({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const session = useApp((s) => s.session);
  const guest = isGuest(session);
  const [busy, setBusy] = useState(false);

  async function pick(avatar: string) {
    setBusy(true);
    try {
      await api.update({ avatar });
    } catch (err) {
      toast(errorText(t, err instanceof RequestError ? err.error.code : undefined), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function upload() {
    setBusy(true);
    try {
      const photo = await pickPhoto();
      if (photo) await api.uploadPhoto(photo, 'image/jpeg');
    } catch (err) {
      toast(err instanceof RequestError ? errorText(t, err.error.code) : t('profile.photoBad'), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={t('profile.edit')} onClose={onClose} testID="profile-editor">
      <Txt weight="bold" style={{ marginBottom: 8 }}>
        {t('profile.pickPreset')}
      </Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
        {AVATAR_PRESETS.map((p) => {
          const ref = `preset:${p}`;
          const chosen = session?.user.avatar === ref;
          return (
            <Pressable
              key={p}
              disabled={busy}
              onPress={() => void pick(ref)}
              accessibilityRole="button"
              accessibilityLabel={p}
              accessibilityState={{ selected: chosen }}
              style={{ borderRadius: 999, padding: 2, borderWidth: 3, borderColor: chosen ? colors.gold : 'transparent' }}
              testID={`preset-${p}`}
              dataSet={{ chosen }}
            >
              <Avatar name={p} size={52} avatar={ref} />
            </Pressable>
          );
        })}
      </View>
      <View style={{ marginTop: 16 }}>
        {guest ? (
          <Txt size={14} color={colors.muted}>
            {t('profile.photoAccountsOnly')}
          </Txt>
        ) : (
          <Btn label={`📷 ${t('profile.uploadPhoto')}`} disabled={busy} onPress={() => void upload()} testID="upload-photo" />
        )}
      </View>
      {!guest && (
        <View style={{ marginTop: 20, gap: 8 }}>
          <Txt weight="bold">{t('username.change')}</Txt>
          <ChooseUsername change onDone={onClose} />
        </View>
      )}
    </Modal>
  );
}
