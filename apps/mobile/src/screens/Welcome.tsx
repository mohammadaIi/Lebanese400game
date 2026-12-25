/**
 * First start (D29, D49): sign in with an email and password, Google or Apple —
 * or pick a name and play as a guest (D4). With `upgrade`, a guest is creating
 * an account: their progress moves to it (D30). Invite links open this first
 * when needed, then carry on to the room (spec §13.3).
 */
import { serverUrl } from '@l400/client/config';
import { AuthProblem, client, RequestError, sendPasswordReset, signInWithEmail, signUpWithEmail, toast } from '@l400/client/net';
import { errorText, useSignInProviders } from '@l400/client/ui';
import { DisplayNameSchema } from '@l400/shared';
import * as AppleAuthentication from 'expo-apple-authentication';
import { router, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { accountsEnabled, nativeAppleAvailable, rememberReturn, signInWithAppleNative, signInWithProvider, takeReturn } from '../net/auth';
import { canPickServer } from '../server';
import { Btn, Field, LinkText, Logo, Panel, Screen, Txt } from '../ui/kit';
import { SettingsButton } from '../ui/settings';
import { colors } from '../ui/theme';

type Mode = 'signin' | 'signup' | 'reset';

/** After signing in here: back to the invite the player came from, if any (the invite screen itself carries on by itself). */
function finished(path: string): void {
  if (path !== '/' && path !== '/account') return; // an invite screen: it continues on its own
  const back = takeReturn();
  if (path === '/account') {
    if (back !== '/') router.replace(back as never);
    else if (router.canGoBack()) router.back();
    else router.replace('/');
  } else if (back !== '/') router.push(back as never);
}

function AccountPanel({ upgrade }: { upgrade: boolean }) {
  const { t } = useTranslation();
  const path = usePathname();
  const [mode, setMode] = useState<Mode>(upgrade ? 'signup' : 'signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [appleNative, setAppleNative] = useState(false);
  const providers = useSignInProviders(); // D61: only the buttons that can work (free publishing has no Apple, D59)
  useEffect(() => {
    void nativeAppleAvailable().then(setAppleNative);
  }, []);

  async function submit() {
    if (busy) return;
    setBusy(true);
    setNote(null);
    try {
      if (mode === 'reset') {
        await sendPasswordReset(email);
        setNote(t('auth.resetSent'));
        return;
      }
      if (mode === 'signup') {
        if (password.length < 8) throw new AuthProblem('auth.weakPassword');
        if ((await signUpWithEmail(email, password)) === 'confirm') {
          setNote(t('auth.confirmEmail', { email: email.trim() }));
          return;
        }
      } else await signInWithEmail(email, password);
      finished(path);
    } catch (err) {
      toast(t(err instanceof AuthProblem ? err.key : 'errors.generic'), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function provider(p: 'google' | 'apple' | 'apple-native') {
    if (busy) return;
    setBusy(true);
    try {
      const r = p === 'apple-native' ? await signInWithAppleNative() : await signInWithProvider(p);
      if (r === 'done') finished(path);
    } catch (err) {
      toast(t(err instanceof AuthProblem ? err.key : 'errors.generic'), 'error');
    } finally {
      setBusy(false);
    }
  }

  const tab = (m: 'signin' | 'signup', label: string) => (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: mode === m }}
      onPress={() => setMode(m)}
      style={{ flex: 1, alignItems: 'center', borderRadius: 999, paddingVertical: 6, backgroundColor: mode === m ? colors.gold : 'transparent' }}
      testID={`mode-${m}`}
    >
      <Txt weight="bold" size={14} color={mode === m ? '#000' : 'rgba(255,255,255,0.75)'}>
        {label}
      </Txt>
    </Pressable>
  );

  return (
    <Panel style={{ width: '100%', maxWidth: 384, gap: 12 }} testID="account-panel">
      <Txt weight="black">{t('auth.title')}</Txt>
      {mode !== 'reset' && (
        <View style={{ flexDirection: 'row', borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.3)', padding: 4 }}>
          {tab('signin', t('auth.signIn'))}
          {tab('signup', t('auth.signUp'))}
        </View>
      )}
      <Field
        ltr
        value={email}
        onChangeText={setEmail}
        placeholder={t('auth.email')}
        autoCapitalize="none"
        keyboardType="email-address"
        autoComplete="email"
        textContentType="emailAddress"
        returnKeyType={mode === 'reset' ? 'send' : 'next'}
        onSubmitEditing={mode === 'reset' ? () => void submit() : undefined}
        testID="email-input"
      />
      {mode !== 'reset' && (
        <Field
          ltr
          value={password}
          onChangeText={setPassword}
          placeholder={t('auth.password')}
          secureTextEntry
          autoCapitalize="none"
          autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
          textContentType={mode === 'signup' ? 'newPassword' : 'password'}
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
          testID="password-input"
        />
      )}
      <Btn
        variant="primary"
        label={mode === 'signin' ? t('auth.signIn') : mode === 'signup' ? t('auth.signUp') : t('auth.sendReset')}
        disabled={busy || !email.trim() || (mode !== 'reset' && !password)}
        onPress={() => void submit()}
        testID="account-submit"
      />
      {note && (
        <View style={{ borderRadius: 12, backgroundColor: 'rgba(31,163,74,0.25)', padding: 8 }} testID="auth-note">
          <Txt size={14}>{note}</Txt>
        </View>
      )}
      <View style={{ flexDirection: 'row' }}>
        {mode === 'reset' ? (
          <LinkText label={`← ${t('auth.signIn')}`} onPress={() => setMode('signin')} />
        ) : (
          <LinkText label={t('auth.forgot')} onPress={() => setMode('reset')} testID="forgot-password" />
        )}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ height: 1, flex: 1, backgroundColor: 'rgba(255,255,255,0.3)' }} />
        <Txt size={12} color="rgba(255,255,255,0.6)">
          {t('auth.or')}
        </Txt>
        <View style={{ height: 1, flex: 1, backgroundColor: 'rgba(255,255,255,0.3)' }} />
      </View>
      {providers.google && (
        <Btn disabled={busy} onPress={() => void provider('google')} testID="oauth-google" accessibilityLabel={t('auth.google')}>
          <Txt weight="black" color="#4285f4">
            G
          </Txt>
          <Txt weight="black">{t('auth.google')}</Txt>
        </Btn>
      )}
      {!providers.apple ? null : appleNative ? (
        // D54: Apple's own button on iPhones (its look is set by Apple's rules)
        <AppleAuthentication.AppleAuthenticationButton
          buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
          buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.WHITE}
          cornerRadius={999}
          style={{ height: 44, opacity: busy ? 0.6 : 1 }}
          onPress={() => void provider('apple-native')}
          testID="oauth-apple"
        />
      ) : (
        <Btn disabled={busy} label={t('auth.apple')} onPress={() => void provider('apple')} testID="oauth-apple" />
      )}
    </Panel>
  );
}

function GuestPanel() {
  const { t } = useTranslation();
  const path = usePathname();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = DisplayNameSchema.safeParse(name).success;

  async function submit() {
    if (!valid || busy) return;
    setBusy(true);
    try {
      await client.guestLogin(name.trim());
      client.connect();
      finished(path);
    } catch (err) {
      toast(errorText(t, err instanceof RequestError ? err.error.code : undefined, err instanceof Error ? err.message : undefined), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel style={{ width: '100%', maxWidth: 384, gap: 12 }}>
      <Txt weight="bold" size={14} color={colors.muted}>
        {t('welcome.namePrompt')}
      </Txt>
      <Field value={name} onChangeText={setName} placeholder={t('welcome.namePlaceholder')} maxLength={20} returnKeyType="go" onSubmitEditing={() => void submit()} testID="name-input" />
      <Btn variant="primary" label={t('welcome.start')} disabled={!valid || busy} onPress={() => void submit()} testID="guest-login" />
      {accountsEnabled && (
        <Txt size={12} color={colors.muted}>
          {t('auth.guestNote')}
        </Txt>
      )}
    </Panel>
  );
}

export function Welcome({ upgrade = false }: { upgrade?: boolean }) {
  const { t } = useTranslation();
  const path = usePathname();

  // invite links: come back to the room after signing in with Google / Apple or an email link (spec §13.3)
  useEffect(() => {
    if (path !== '/' && path !== '/account') rememberReturn(path);
  }, [path]);

  return (
    <Screen scroll testID="welcome">
      <View style={{ flexDirection: 'row', justifyContent: upgrade ? 'space-between' : 'flex-end' }}>
        {upgrade && <Btn small label={`← ${t('auth.back')}`} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} testID="auth-back" />}
        <SettingsButton />
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingVertical: 16 }}>
        <Logo size={upgrade ? 72 : 100} />
        <View style={{ alignItems: 'center', gap: 4 }}>
          <Txt weight="black" size={30} style={{ textAlign: 'center' }}>
            {t('app.name')}
          </Txt>
          <Txt color={colors.muted} style={{ textAlign: 'center' }}>
            {upgrade ? t('auth.createToKeep') : t('app.tagline')}
          </Txt>
        </View>
        {accountsEnabled && <AccountPanel upgrade={upgrade} />}
        {!upgrade && <GuestPanel />}
        {canPickServer && (
          <Txt size={12} color={colors.muted} style={{ textAlign: 'center' }} testID="server-note">
            {t('phone.server')}: {serverUrl()} · ⚙️
          </Txt>
        )}
      </View>
    </Screen>
  );
}
