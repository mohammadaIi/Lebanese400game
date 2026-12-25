/**
 * Settings in the app (brief §12.5; D41–D43, D50) — one window, four tabs, like the web:
 * - General: this phone's language, sound, music, graphics and animation (test builds: the game server, D48);
 * - Notifications and Privacy: saved with the player on the server, which enforces them;
 * - Account: who I am, how I sign in, password, sign out, delete account.
 */
import { configureClient } from '@l400/client/config';
import { setLang } from '@l400/client/i18n';
import {
  AuthProblem,
  accountSettings,
  api,
  client,
  hasFriends,
  isGuest,
  RequestError,
  sendPasswordReset,
  setSession,
  signInInfo,
  signOut,
  toast,
  updateSettings,
  useAccountSettings,
  useApp,
} from '@l400/client/net';
import { errorText, isolate, usePushSwitch } from '@l400/client/ui';
import { GUEST_NOTIFY_SWITCHES, NOTIFY_SWITCHES, type NotifySwitch, PRIVACY_SWITCHES, type SettingsPatch } from '@l400/shared';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, Linking, Platform, Pressable, type StyleProp, TextInput, View, type ViewStyle } from 'react-native';
import { accountsEnabled } from '../net/auth';
import { goHome } from '../nav';
import { canPickServer, normalizeServer, saveServer, serverAddress } from '../server';
import { Avatar, Btn, Choice, Modal, styles, Tabs, Toggle, Txt } from './kit';
import { colors } from './theme';

export const SETTINGS_TABS = ['general', 'notify', 'privacy', 'account'] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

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

/** A button that opens Settings on a given tab (e.g. Privacy from the rankings). */
export function OpenSettingsButton({ tab }: { tab: SettingsTab }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Btn small label={`⚙️ ${t('settings.open')}`} onPress={() => setOpen(true)} testID={`open-settings-${tab}`} />
      {open && <SettingsModal initialTab={tab} onClose={() => setOpen(false)} />}
    </>
  );
}

export function SettingsModal({ onClose, initialTab = 'general' }: { onClose: () => void; initialTab?: SettingsTab }) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  useEffect(() => {
    void accountSettings.load(); // the latest — they may have been changed on another device
  }, []);
  return (
    <Modal title={t('settings.title')} onClose={onClose} testID="settings">
      <Tabs tabs={SETTINGS_TABS} value={tab} onChange={setTab} label={(id) => t(`settings.tabs.${id}`)} testID={(id) => `settings-tab-${id}`} small />
      <View testID={`settings-panel-${tab}`} style={{ marginTop: 12, gap: 4 }}>
        {tab === 'general' && (
          <>
            <GeneralTab />
            {canPickServer && <ServerRow onChanged={onClose} />}
          </>
        )}
        {tab === 'notify' && <NotifyTab />}
        {tab === 'privacy' && <PrivacyTab onClose={onClose} />}
        {tab === 'account' && <AccountTab onClose={onClose} />}
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// General — this phone only
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Notifications and privacy — saved with the player (D41–D43)
// ---------------------------------------------------------------------------

/** Saves one switch: shown at once, put back with a message if the server refuses. */
function useSaveSwitch(): (patch: SettingsPatch) => void {
  const { t } = useTranslation();
  return (patch) =>
    void accountSettings.change(patch).catch((err: unknown) => toast(errorText(t, err instanceof RequestError ? err.error.code : undefined), 'error'));
}

function NotifyTab() {
  const { t } = useTranslation();
  const settings = useAccountSettings((s) => s.settings);
  const session = useApp((s) => s.session);
  const save = useSaveSwitch();
  const withFriends = hasFriends(session);
  // guests only get the notifications that apply to them (D41)
  const kinds = (withFriends ? NOTIFY_SWITCHES : GUEST_NOTIFY_SWITCHES).filter((k) => k !== 'popups');
  const toggle = (k: NotifySwitch) => (
    <Toggle
      key={k}
      label={t(`settings.notify.${k}`)}
      hint={t(`settings.notify.${k}Hint`)}
      value={settings?.notify[k] ?? true}
      disabled={!settings}
      onChange={(v) => save({ notify: { [k]: v } } as SettingsPatch)}
      testID={`set-notify-${k}`}
    />
  );
  return (
    <View testID="settings-notify" dataSet={{ loaded: settings !== null }}>
      <PhonePush />
      {toggle('popups')}
      <Txt weight="bold" size={14} color={colors.gold} style={{ marginTop: 8 }}>
        {t('settings.notify.kinds')}
      </Txt>
      {kinds.map(toggle)}
      {withFriends && (
        <Txt size={12} color={colors.muted} style={{ marginTop: 6 }}>
          {t('settings.notify.invitesNote')}
        </Txt>
      )}
      <Txt size={12} color="rgba(255,255,255,0.6)" style={{ marginTop: 10 }}>
        {t('settings.synced')}
      </Txt>
    </View>
  );
}

/** D53 — push on this phone (per device). Blocked in the phone's settings: a button opens them. */
function PhonePush() {
  const { t } = useTranslation();
  const p = usePushSwitch();
  const { refresh } = p;
  // back from the phone's settings: read the permission again
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => st === 'active' && void refresh());
    return () => sub.remove();
  }, [refresh]);
  if (!p.ready || Platform.OS === 'web') return null;
  const note = !p.available ? t('settings.notify.pushUnavailablePhone') : p.blocked ? t('settings.notify.pushBlockedPhone') : `${t('settings.notify.pushHint')} ${t('settings.notify.pushDeviceOnly')}`;
  return (
    <View style={{ marginBottom: 6, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.1)' }}>
      <Toggle
        label={t('settings.notify.pushPhone')}
        hint={note}
        value={p.on}
        disabled={!p.available || p.blocked || p.busy}
        onChange={(v) => void p.set(v)}
        testID="set-push-device"
      />
      {p.available && p.blocked && <Btn small label={t('settings.notify.openPhoneSettings')} onPress={() => void Linking.openSettings()} style={{ alignSelf: 'flex-start' }} />}
    </View>
  );
}

function PrivacyTab({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const settings = useAccountSettings((s) => s.settings);
  const session = useApp((s) => s.session);
  const inRoom = useApp((s) => s.room !== null);
  const save = useSaveSwitch();
  if (!hasFriends(session)) {
    // no friends or ranks without an account (D34, D38): nothing to keep private yet
    return (
      <View style={{ gap: 12 }} testID="settings-privacy-guest">
        <Txt color={colors.muted}>{t('settings.privacy.guest')}</Txt>
        {isGuest(session) && accountsEnabled && !inRoom && (
          <Btn
            variant="primary"
            label={t('auth.signUp')}
            onPress={() => {
              onClose();
              router.push('/account');
            }}
          />
        )}
      </View>
    );
  }
  return (
    <View testID="settings-privacy" dataSet={{ loaded: settings !== null }}>
      <Txt size={14} color={colors.muted} style={{ marginBottom: 4 }}>
        {t('settings.privacy.intro')}
      </Txt>
      {PRIVACY_SWITCHES.map((k) => (
        <Toggle
          key={k}
          label={t(`settings.privacy.${k}`)}
          hint={t(`settings.privacy.${k}Hint`)}
          value={settings?.privacy[k] ?? true}
          disabled={!settings}
          onChange={(v) => save({ privacy: { [k]: v } } as SettingsPatch)}
          testID={`set-privacy-${k}`}
        />
      ))}
      <Txt size={12} color="rgba(255,255,255,0.6)" style={{ marginTop: 10 }}>
        {t('settings.synced')}
      </Txt>
    </View>
  );
}

// ---------------------------------------------------------------------------
// Account
// ---------------------------------------------------------------------------

function AccountTab({ onClose }: { onClose: () => void }) {
  return (
    <View style={{ gap: 12 }}>
      <AccountSection onClose={onClose} />
      <SignInDetails />
    </View>
  );
}

const box: ViewStyle = { gap: 10, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.25)', padding: 12 };

/** D43 — the sign-in email and method (only I see them), and a link to change the password. */
function SignInDetails() {
  const { t } = useTranslation();
  const session = useApp((s) => s.session);
  const guest = isGuest(session);
  const [info, setInfo] = useState<Awaited<ReturnType<typeof signInInfo>>>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!guest) void signInInfo().then(setInfo, () => setInfo(null));
  }, [guest]);
  if (guest || !info) return null;
  const email = info.email;

  async function changePassword() {
    if (!email) return;
    setBusy(true);
    try {
      await sendPasswordReset(email);
      toast(t('settings.account.resetSent'));
    } catch (err) {
      toast(t(err instanceof AuthProblem ? err.key : 'errors.generic'), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={box} testID="signin-details">
      {email && (
        <View>
          <Txt size={12} color={colors.muted}>
            {t('settings.account.email')}
          </Txt>
          <Txt weight="bold" style={{ writingDirection: 'ltr' }} testID="account-email">
            {email}
          </Txt>
          <Txt size={12} color="rgba(255,255,255,0.6)">
            {t('settings.account.emailPrivate')}
          </Txt>
        </View>
      )}
      {info.method && (
        <View testID="account-method" dataSet={{ method: info.method }}>
          <Txt size={14}>
            <Txt size={14} color={colors.muted}>
              {t('settings.account.method')}:{' '}
            </Txt>
            <Txt size={14} weight="bold">
              {t(`settings.account.methods.${info.method}`)}
            </Txt>
          </Txt>
        </View>
      )}
      {info.hasPassword && email && <Btn small label={`🔑 ${t('settings.account.changePassword')}`} disabled={busy} onPress={() => void changePassword()} style={{ alignSelf: 'flex-start' }} testID="change-password" />}
      <Txt size={12} color="rgba(255,255,255,0.6)">
        {t('settings.account.editHint')}
      </Txt>
    </View>
  );
}

/** Account (Phase 5a): who I am, my profile, sign out, delete account — or create one as a guest. */
function AccountSection({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const session = useApp((s) => s.session);
  const inRoom = useApp((s) => s.room !== null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!session) return null;
  const guest = isGuest(session);
  const name = session.user.username ?? session.user.displayName;
  const go = (path: string) => {
    onClose();
    router.push(path as never);
  };

  async function remove() {
    setBusy(true);
    try {
      await api.deleteAccount();
      onClose();
      await signOut();
      toast(t('auth.deleted'));
      goHome();
    } catch (err) {
      toast(errorText(t, err instanceof RequestError ? err.error.code : undefined), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={box} testID="account-section">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <Avatar name={name} size={40} avatar={session.user.avatar} userId={session.user.id} />
        <Txt weight="bold" size={14} numberOfLines={1} style={{ flex: 1 }}>
          {guest ? t('auth.guestNow') : t('auth.signedInAs', { name: isolate(name) })}
        </Txt>
      </View>
      {!inRoom && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Btn small label={t('profile.myProfile')} onPress={() => go(session.user.username ? `/u/${encodeURIComponent(session.user.username)}` : '/me')} testID="my-profile" />
          {guest && accountsEnabled && <Btn small variant="primary" label={t('auth.signUp')} onPress={() => go('/account')} testID="go-account" />}
          {!guest && (
            <Btn
              small
              label={t('auth.signOut')}
              onPress={() => {
                onClose();
                void signOut().then(goHome);
              }}
              testID="sign-out"
            />
          )}
          {!guest && <Btn small label={t('auth.deleteAccount')} textStyle={{ color: colors.red }} onPress={() => setConfirm(true)} testID="delete-account" />}
        </View>
      )}
      {confirm && (
        <View style={{ gap: 8, borderRadius: 12, backgroundColor: 'rgba(232,38,47,0.2)', padding: 12 }}>
          <Txt size={14}>{t('auth.deleteConfirm')}</Txt>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn small variant="red" label={t('game.confirm')} disabled={busy} onPress={() => void remove()} style={{ flex: 1 }} testID="confirm-delete" />
            <Btn small label={t('common.cancel')} onPress={() => setConfirm(false)} style={{ flex: 1 }} />
          </View>
        </View>
      )}
    </View>
  );
}
