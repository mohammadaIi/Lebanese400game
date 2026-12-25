/**
 * Home — the web's dashboard (brief §12.1): who I am (picture, name, level,
 * XP), the ways into a game, my friends, this week's ranking, my numbers and
 * latest matches, and the bell.
 */
import { api, client, isGuest, RequestError, toast, useApp } from '@l400/client/net';
import { errorText, isolate } from '@l400/client/ui';
import { type PublicProfile, RoomCodeSchema } from '@l400/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, TextInput, View } from 'react-native';
import { accountsEnabled } from '../net/auth';
import { askForPushOnce } from '../push';
import { Avatar, Btn, LinkText, Logo, Panel, Screen, Skeleton, styles, Txt } from '../ui/kit';
import { LevelBar, MatchRow, StatTiles } from '../ui/profileParts';
import { SettingsButton } from '../ui/settings';
import { Bell, FriendsCard } from '../ui/social';
import { colors } from '../ui/theme';
import { RankingCard } from './Rankings';

export function Home() {
  const { t } = useTranslation();
  const session = useApp((s) => s.session);
  const connection = useApp((s) => s.connection);
  const [code, setCode] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const guest = isGuest(session);

  // every time home shows: forget the last room, offer the one I am still seated in, and fresh numbers
  useFocusEffect(
    useCallback(() => {
      client.connect();
      client.resetRoom();
      askForPushOnce(); // D53: the first time only; afterwards the switch is in Settings
      api
        .myProfile()
        .then(setProfile)
        .catch(() => {});
      if (connection !== 'online') return;
      client
        .request<{ code: string } | null>('me:activeRoom')
        .then((r) => setActive(r?.code ?? null))
        .catch(() => {});
    }, [connection, session?.token, session?.user.avatar, session?.user.username]),
  );

  async function create() {
    setBusy(true);
    try {
      const r = await client.request<{ code: string }>('room:create');
      router.push(`/room/${r.code}`);
    } catch (err) {
      toast(errorText(t, err instanceof RequestError ? err.error.code : undefined), 'error');
    } finally {
      setBusy(false);
    }
  }

  const validCode = RoomCodeSchema.safeParse(code).success;
  const me = profile?.user;
  const name = session?.user.username ?? session?.user.displayName ?? '';
  const openMine = () => (session?.user.username ? router.push(`/u/${encodeURIComponent(session.user.username)}`) : router.push('/me'));

  return (
    <Screen scroll testID="dashboard">
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 }}>
          <Logo size={44} />
          <Txt weight="black" size={20} numberOfLines={1} style={{ flexShrink: 1 }}>
            {t('app.name')}
          </Txt>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Bell />
          <SettingsButton />
        </View>
      </View>

      <View style={{ gap: 12, width: '100%', maxWidth: 768, alignSelf: 'center' }}>
        <Pressable onPress={openMine} accessibilityRole="link" testID="profile-card">
          <Panel style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <Avatar name={name} size={64} avatar={session?.user.avatar} userId={session?.user.id} />
            <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
              <Txt weight="black" size={22} numberOfLines={1} testID="dashboard-name">
                {t('home.hello', { name: isolate(name) })}
              </Txt>
              <LevelBar xp={me?.xp ?? 0} />
            </View>
          </Panel>
        </Pressable>

        {guest && accountsEnabled && (
          <Pressable onPress={() => router.push('/account')} accessibilityRole="button" testID="create-account-banner">
            <Panel style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 12, borderColor: 'rgba(255,212,0,0.6)' }}>
              <Txt weight="bold" style={{ flexShrink: 1 }}>
                💾 {t('auth.createToKeep')}
              </Txt>
              <View style={{ borderRadius: 999, backgroundColor: '#ffc61a', paddingHorizontal: 12, paddingVertical: 4 }}>
                <Txt weight="black" size={14} color="#2a1700">
                  {t('auth.signUp')}
                </Txt>
              </View>
            </Panel>
          </Pressable>
        )}

        {active && <Btn variant="red" label={t('home.resume', { code: active })} onPress={() => router.push(`/room/${active}`)} testID="resume" />}

        <Panel style={{ gap: 8, alignItems: 'stretch' }}>
          <Btn variant="primary" label={`＋ ${t('home.create')}`} onPress={() => void create()} disabled={busy} testID="create-room" textStyle={{ fontSize: 18 }} />
          <Txt size={14} color={colors.muted} style={{ textAlign: 'center' }}>
            {t('home.createHint')}
          </Txt>
        </Panel>

        <Panel style={{ gap: 8 }}>
          <TextInput
            style={[styles.input, { textAlign: 'center', fontFamily: 'Cairo_900Black', letterSpacing: 6 }]}
            value={code}
            onChangeText={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
            placeholder={t('home.codePlaceholder')}
            placeholderTextColor="rgba(255,255,255,0.4)"
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={6}
            accessibilityLabel={t('home.joinTitle')}
            testID="code-input"
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn variant="primary" label={t('home.join')} disabled={!validCode} onPress={() => router.push(`/join/${code}`)} style={{ flex: 1 }} testID="join-code" />
            <Btn label={`👁 ${t('home.watch')}`} disabled={!validCode} onPress={() => router.push(`/watch/${code}`)} testID="watch-code" />
          </View>
        </Panel>

        {!guest && <FriendsCard />}

        <RankingCard />

        <Panel style={{ gap: 10 }}>
          <Txt weight="black">{t('profile.stats')}</Txt>
          {profile ? <StatTiles stats={profile.stats} /> : <Skeleton rows={1} height={64} />}
        </Panel>

        <Panel style={{ gap: 10 }} testID="recent-matches">
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Txt weight="black">{t('profile.recent')}</Txt>
            {profile && profile.recent.length > 0 && <LinkText label={t('profile.seeAll')} onPress={openMine} testID="see-all" />}
          </View>
          {profile && profile.recent.length === 0 && (
            <Txt size={14} color={colors.muted}>
              {t('profile.noMatches')}
            </Txt>
          )}
          {profile?.recent.map((m) => (
            <MatchRow key={m.matchId} m={m} />
          ))}
        </Panel>
      </View>
    </Screen>
  );
}
