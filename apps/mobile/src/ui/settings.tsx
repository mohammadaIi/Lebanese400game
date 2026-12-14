/**
 * Settings in the app (D41): the General tab — language, sound, music,
 * graphics, fewer animations — kept on this phone like the web keeps them in
 * the browser. Test builds also choose the game server here (D48).
 * The Notifications, Privacy and Account tabs come with accounts in the app (6b).
 */
import { configureClient } from '@l400/client/config';
import { setLang } from '@l400/client/i18n';
import { client, setSession, toast, updateSettings, useApp } from '@l400/client/net';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, type StyleProp, TextInput, View, type ViewStyle } from 'react-native';
import { goHome } from '../nav';
import { canPickServer, normalizeServer, saveServer, serverAddress } from '../server';
import { Btn, Choice, Modal, styles, Toggle, Txt } from './kit';
import { colors } from './theme';

export function SettingsButton({ style }: { style?: StyleProp<ViewStyle> }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Btn small label="⚙️" onPress={() => setOpen(true)} accessibilityLabel={t('common.settings')} testID="open-settings" style={style} />
      {open && <SettingsModal onClose={() => setOpen(false)} />}
    </>
  );
}

export function SettingsModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Modal title={t('settings.title')} onClose={onClose} testID="settings">
      <View testID="settings-panel-general" style={{ gap: 4 }}>
        <GeneralTab />
        {canPickServer && <ServerRow onChanged={onClose} />}
      </View>
    </Modal>
  );
}

/** Five steps of loudness, like the five bars of a phone's volume. */
function Volume({ value, onChange, label, testID }: { value: number; onChange: (v: number) => void; label: string; testID?: string }) {
  const lit = Math.round(value * 5);
  return (
    <View style={[styles.row, { paddingTop: 0 }]} testID={testID} dataSet={{ value }}>
      <Txt size={14} color={colors.muted}>
        {label}
      </Txt>
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, direction: 'ltr' }}>
        {[1, 2, 3, 4, 5].map((step) => (
          <Pressable
            key={step}
            accessibilityRole="button"
            accessibilityLabel={`${label} ${step}/5`}
            onPress={() => onChange(step / 5)}
            hitSlop={6}
            style={{ width: 22, height: 10 + step * 5, borderRadius: 6, backgroundColor: step <= lit ? colors.gold : 'rgba(255,255,255,0.18)' }}
            dataSet={{ step }}
          />
        ))}
      </View>
    </View>
  );
}

function GeneralTab() {
  const { t } = useTranslation();
  const s = useApp((st) => st.settings);
  return (
    <View>
      <View style={styles.row}>
        <Txt>{t('settings.language')}</Txt>
        <Choice
          testID="set-lang"
          value={s.lang}
          options={[
            { value: 'ar', label: 'العربية' },
            { value: 'en', label: 'English' },
          ]}
          onChange={(l) => {
            updateSettings({ lang: l });
            void setLang(l);
          }}
        />
      </View>
      {Platform.OS !== 'web' && (
        <Txt size={12} color={colors.muted}>
          {t('phone.restartForLanguage')}
        </Txt>
      )}
      <Toggle label={t('settings.sound')} value={s.soundOn} onChange={(v) => updateSettings({ soundOn: v })} testID="set-sound" />
      <Volume label={t('settings.volume')} value={s.soundVolume} onChange={(v) => updateSettings({ soundVolume: v })} testID="set-sound-volume" />
      <Toggle label={t('settings.music')} value={s.musicOn} onChange={(v) => updateSettings({ musicOn: v })} testID="set-music" />
      <Volume label={t('settings.volume')} value={s.musicVolume} onChange={(v) => updateSettings({ musicVolume: v })} testID="set-music-volume" />
      <View style={[styles.row, { flexWrap: 'wrap' }]}>
        <Txt>{t('settings.quality')}</Txt>
        <Choice
          testID="set-quality"
          value={s.quality}
          options={(['auto', 'low', 'medium', 'high'] as const).map((q) => ({ value: q, label: t(`settings.${q}`) }))}
          onChange={(q) => updateSettings({ quality: q })}
        />
      </View>
      <Toggle label={t('settings.reducedMotion')} value={s.reducedMotion} onChange={(v) => updateSettings({ reducedMotion: v })} testID="set-reduced-motion" />
    </View>
  );
}

/** Test builds (D48): which computer runs the game server. A new server needs a new guest name. */
function ServerRow({ onChanged }: { onChanged: () => void }) {
  const { t } = useTranslation();
  const current = serverAddress();
  const [text, setText] = useState(current);
  function apply() {
    const url = normalizeServer(text);
    if (!url) {
      toast(t('phone.serverInvalid'), 'error');
      return;
    }
    if (url === current) {
      onChanged();
      return;
    }
    saveServer(url);
    configureClient({ serverUrl: url });
    client.disconnect();
    client.resetRoom();
    setSession(null); // the old server's guest means nothing to the new one
    toast(t('phone.serverChanged'));
    onChanged();
    goHome();
  }
  return (
    <View style={{ gap: 8, marginTop: 12, borderTopWidth: 1, borderTopColor: colors.panelBorder, paddingTop: 12 }} testID="server-row">
      <Txt weight="bold">{t('phone.server')}</Txt>
      <Txt size={12} color={colors.muted}>
        {t('phone.serverHint')}
      </Txt>
      <TextInput
        style={[styles.input, { textAlign: 'left', writingDirection: 'ltr' }]}
        value={text}
        onChangeText={setText}
        placeholder={t('phone.serverPlaceholder')}
        placeholderTextColor="rgba(255,255,255,0.4)"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="done"
        onSubmitEditing={apply}
        testID="server-input"
      />
      <Btn variant="primary" label={t('phone.serverSave')} onPress={apply} testID="server-save" />
    </View>
  );
}
