/**
 * Home (the web's dashboard, guest part): hello, back to my room, create a
 * room, join or watch by code. Profile, friends and rankings come in 6b.
 */
import { client, RequestError, toast, useApp } from '@l400/client/net';
import { errorText, isolate } from '@l400/client/ui';
import { RoomCodeSchema } from '@l400/shared';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TextInput, View } from 'react-native';
import { Avatar, Btn, Logo, Panel, Screen, styles, Txt } from '../ui/kit';
import { SettingsButton } from '../ui/settings';
import { colors } from '../ui/theme';

export function Home() {
  const { t } = useTranslation();
  const session = useApp((s) => s.session);
  const connection = useApp((s) => s.connection);
  const [code, setCode] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // every time home shows: forget the last room, and offer the one I am still seated in
  useFocusEffect(
    useCallback(() => {
      client.connect();
      client.resetRoom();
      if (connection !== 'online') return;
      client
        .request<{ code: string } | null>('me:activeRoom')
        .then((r) => setActive(r?.code ?? null))
        .catch(() => {});
    }, [connection, session?.token]),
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
  const name = session?.user.username ?? session?.user.displayName ?? '';

  return (
    <Screen scroll testID="dashboard">
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 }}>
          <Logo size={44} />
          <Txt weight="black" size={20} numberOfLines={1} style={{ flexShrink: 1 }}>
            {t('app.name')}
          </Txt>
        </View>
        <SettingsButton />
      </View>

      <View style={{ gap: 12, width: '100%', maxWidth: 768, alignSelf: 'center' }}>
        <Panel style={{ flexDirection: 'row', alignItems: 'center', gap: 16 }} testID="profile-card">
          <Avatar name={name} size={64} avatar={session?.user.avatar} userId={session?.user.id} />
          <Txt weight="black" size={22} numberOfLines={1} style={{ flex: 1 }} testID="dashboard-name">
            {t('home.hello', { name: isolate(name) })}
          </Txt>
        </Panel>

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
      </View>
    </Screen>
  );
}
