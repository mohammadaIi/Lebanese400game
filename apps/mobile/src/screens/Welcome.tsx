/**
 * First start: pick a name and play as a guest (D4). Signing in with an
 * account comes to the app in 6b. Invite links open this first when needed,
 * then carry on to the room.
 */
import { serverUrl } from '@l400/client/config';
import { client, RequestError, toast } from '@l400/client/net';
import { errorText } from '@l400/client/ui';
import { DisplayNameSchema } from '@l400/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TextInput, View } from 'react-native';
import { canPickServer } from '../server';
import { Btn, Logo, Panel, Screen, styles, Txt } from '../ui/kit';
import { useDir } from '../ui/layout';
import { SettingsButton } from '../ui/settings';
import { colors } from '../ui/theme';

export function Welcome() {
  const { t } = useTranslation();
  const dir = useDir();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = DisplayNameSchema.safeParse(name).success;

  async function submit() {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await client.guestLogin(name.trim());
      client.connect();
    } catch (err) {
      toast(errorText(t, err instanceof RequestError ? err.error.code : undefined, err instanceof Error ? err.message : undefined), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen scroll testID="welcome">
      <View style={{ alignItems: 'flex-end' }}>
        <SettingsButton />
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingVertical: 16 }}>
        <Logo size={100} />
        <View style={{ alignItems: 'center', gap: 4 }}>
          <Txt weight="black" size={30} style={{ textAlign: 'center' }}>
            {t('app.name')}
          </Txt>
          <Txt color={colors.muted} style={{ textAlign: 'center' }}>
            {t('app.tagline')}
          </Txt>
        </View>
        <Panel style={{ width: '100%', maxWidth: 384, gap: 12 }}>
          <Txt weight="bold" size={14} color={colors.muted}>
            {t('welcome.namePrompt')}
          </Txt>
          <TextInput
            style={[styles.input, { textAlign: dir === 'rtl' ? 'right' : 'left' }]}
            value={name}
            onChangeText={setName}
            placeholder={t('welcome.namePlaceholder')}
            placeholderTextColor="rgba(255,255,255,0.4)"
            maxLength={20}
            autoCorrect={false}
            returnKeyType="go"
            onSubmitEditing={() => void submit()}
            testID="name-input"
          />
          <Btn variant="primary" label={t('welcome.start')} disabled={!valid || busy} onPress={() => void submit()} testID="guest-login" />
        </Panel>
        {canPickServer && (
          <Txt size={12} color={colors.muted} style={{ textAlign: 'center' }} testID="server-note">
            {t('phone.server')}: {serverUrl()} · ⚙️
          </Txt>
        )}
      </View>
    </Screen>
  );
}
