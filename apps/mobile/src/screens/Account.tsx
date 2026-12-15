/**
 * Account steps in the app (D49), as on the web: choosing a username (D31),
 * coming back from Google / Apple or an email link, and setting a new password.
 */
import { api, AuthProblem, completeSignIn, exchangeLinkCode, RequestError, setNewPassword, toast, useApp } from '@l400/client/net';
import { errorText } from '@l400/client/ui';
import { checkUsername, suggestUsername } from '@l400/shared';
import { router, useLocalSearchParams, usePathname } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { takeReturn } from '../net/auth';
import { goHome } from '../nav';
import { Btn, Field, Logo, Panel, Screen, Txt } from '../ui/kit';
import { SettingsButton } from '../ui/settings';
import { colors } from '../ui/theme';

/** First sign-in: the public name that is also the player ID (D31). `change`: the form alone, for the profile editor. */
export function ChooseUsername({ change = false, onDone }: { change?: boolean; onDone?: () => void }) {
  const { t } = useTranslation();
  const path = usePathname();
  const session = useApp((s) => s.session);
  const [name, setName] = useState(() => (change ? (session?.user.username ?? '') : suggestUsername(session?.user.displayName ?? '')));
  const [taken, setTaken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const check = checkUsername(name);
  const problem = !check.ok ? t(`username.${check.problem}`) : taken === name ? t('username.taken') : null;

  async function save() {
    if (!check.ok || busy || taken === name) return;
    setBusy(true);
    try {
      await api.update({ username: name });
      if (onDone) onDone();
      else if (path === '/') {
        // back to the invite the player started from, if any (an invite screen carries on by itself)
        const back = takeReturn();
        if (back !== '/') router.push(back as never);
      }
    } catch (err) {
      const code = err instanceof RequestError ? err.error.code : undefined;
      if (code === 'USERNAME_TAKEN') setTaken(name);
      else toast(errorText(t, code), 'error');
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <View style={{ width: '100%', gap: 8 }} testID="username-form">
      <Field
        value={name}
        onChangeText={setName}
        maxLength={40}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="username"
        autoFocus={!change}
        returnKeyType="done"
        onSubmitEditing={() => void save()}
        aria-invalid={!!problem}
        style={{ fontSize: 18 }}
        testID="username-input"
      />
      <Txt size={14} color={problem ? colors['uno-red'] : colors.muted} style={{ minHeight: 20 }} testID="username-error">
        {problem ?? (change ? '' : t('username.hint'))}
      </Txt>
      <Btn variant="primary" label={t('username.save')} disabled={!check.ok || busy || taken === name} onPress={() => void save()} testID="username-save" />
    </View>
  );
  if (change) return form;
  return (
    <Screen scroll testID="choose-username">
      <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
        <SettingsButton />
      </View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingVertical: 16 }}>
        <Logo size={80} />
        <Txt weight="black" size={28} style={{ textAlign: 'center' }}>
          {t('username.title')}
        </Txt>
        <Panel style={{ width: '100%', maxWidth: 384 }}>{form}</Panel>
      </View>
    </Screen>
  );
}

function Waiting({ text }: { text: string }) {
  return (
    <Screen>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
        <Txt color="rgba(255,255,255,0.8)" testID="auth-waiting">
          {text}
        </Txt>
      </View>
    </Screen>
  );
}

type LinkParams = { code?: string; error?: string; error_description?: string };

/**
 * Back from an email confirmation link (or from Google / Apple in the browser
 * build): finish signing in, then go where the player started (spec §13.3).
 * On phones the Google / Apple sheet takes its own link (app/+native-intent.ts).
 */
export function AuthCallback() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<LinkParams>();
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    void (async () => {
      try {
        if (params.error || params.error_description || !params.code) throw new AuthProblem('errors.generic');
        await completeSignIn(params.code);
        const back = takeReturn();
        if (back === '/') goHome();
        else router.replace(back as never);
      } catch (err) {
        const key = err instanceof AuthProblem ? err.key : 'errors.generic';
        // a confirmed email is good news: the player just signs in
        if (key === 'auth.confirmedSignIn') toast(t(key), 'info', 8000);
        else toast(t(key), 'error');
        goHome();
      }
    })();
  }, [params.code, params.error, params.error_description, t]);
  return <Waiting text={t('auth.signingIn')} />;
}

/** From the password-reset email: the link signs the player in for a moment, then they choose a new password. */
export function ResetPassword() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<LinkParams>();
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const once = useRef(false);

  useEffect(() => {
    if (once.current) return;
    once.current = true;
    void (async () => {
      try {
        if (params.error || params.error_description || !params.code) throw new AuthProblem('errors.generic');
        await exchangeLinkCode(params.code);
        setReady(true);
      } catch (err) {
        const key = err instanceof AuthProblem ? err.key : 'errors.generic';
        // the link only works where the reset was asked for (it carries half of a one-time secret)
        toast(t(key === 'auth.confirmedSignIn' ? 'auth.resetOtherDevice' : key), 'error', 8000);
        goHome();
      }
    })();
  }, [params.code, params.error, params.error_description, t]);

  async function save() {
    if (busy) return;
    if (password.length < 8) return toast(t('auth.weakPassword'), 'error');
    setBusy(true);
    try {
      await setNewPassword(password);
      goHome();
    } catch (err) {
      toast(t(err instanceof AuthProblem ? err.key : 'errors.generic'), 'error');
    } finally {
      setBusy(false);
    }
  }

  if (!ready) return <Waiting text={t('common.loading')} />;
  return (
    <Screen scroll testID="reset-password">
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20, paddingVertical: 16 }}>
        <Logo size={80} />
        <Panel style={{ width: '100%', maxWidth: 384, gap: 12 }}>
          <Txt weight="black" size={20}>
            {t('auth.newPassword')}
          </Txt>
          <Field
            ltr
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete="new-password"
            textContentType="newPassword"
            returnKeyType="go"
            onSubmitEditing={() => void save()}
            testID="new-password-input"
          />
          <Btn variant="primary" label={t('auth.savePassword')} disabled={busy || !password} onPress={() => void save()} testID="save-password" />
        </Panel>
      </View>
    </Screen>
  );
}
