/**
 * Account steps (Phase 5a): choosing a username (D31), coming back from
 * Google/Apple or an email link, and setting a new password.
 */
import { checkUsername, suggestUsername } from '@l400/shared';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { SettingsButton } from '../App';
import { errorText } from '../hud/ui';
import { api, authProblem, RequestError, toast, useApp } from '@l400/client/net';
import { AuthProblem, finishSignIn, setNewPassword, supabase, takeReturn } from '../net/auth';
import { Logo } from './Welcome';

/** First sign-in: the public name that is also the player ID (D31). */
export function ChooseUsername({ change = false, onDone }: { change?: boolean; onDone?: () => void }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const session = useApp((s) => s.session);
  const [name, setName] = useState(() => (change ? (session?.user.username ?? '') : suggestUsername(session?.user.displayName ?? '')));
  const [taken, setTaken] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const check = checkUsername(name);
  const problem = !check.ok ? t(`username.${check.problem}`) : taken === name ? t('username.taken') : null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!check.ok || busy) return;
    setBusy(true);
    try {
      await api.update({ username: name });
      if (onDone) onDone();
      else if (location.pathname === '/') nav(takeReturn(), { replace: true });
    } catch (err) {
      const code = err instanceof RequestError ? err.error.code : undefined;
      if (code === 'USERNAME_TAKEN') setTaken(name);
      else toast(errorText(t, code), 'error');
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <form onSubmit={save} className="w-full max-w-sm space-y-3" data-testid="username-form">
      <input
        className="input text-lg font-bold"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={40}
        dir="auto"
        autoFocus
        autoComplete="username"
        aria-invalid={!!problem}
        data-testid="username-input"
      />
      <p className={`min-h-5 text-sm ${problem ? 'text-uno-red' : 'opacity-70'}`} data-testid="username-error">
        {problem ?? (change ? '' : t('username.hint'))}
      </p>
      <button className="btn btn-primary w-full" disabled={!check.ok || busy || taken === name} data-testid="username-save">
        {t('username.save')}
      </button>
    </form>
  );
  if (change) return form;
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-5 p-6 text-center">
      <div className="absolute end-4 top-4">
        <SettingsButton />
      </div>
      <Logo size={80} />
      <h1 className="text-3xl font-black">{t('username.title')}</h1>
      <div className="panel w-full max-w-sm p-5">{form}</div>
    </main>
  );
}

/** Back from Google / Apple / an email confirmation link: finish signing in, then return to where the player started. */
export function AuthCallback() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    void (async () => {
      try {
        if (!supabase) throw new AuthProblem('errors.ACCOUNTS_DISABLED');
        const params = new URLSearchParams(location.search);
        const error = params.get('error_description') ?? new URLSearchParams(location.hash.slice(1)).get('error_description');
        if (error) throw new AuthProblem('errors.generic');
        const { error: linkError } = await supabase.auth.initialize();
        if (linkError) throw authProblem(linkError);
        // a link that could not be used here: a confirmation link opened in another browser or on another
        // device (its one-time secret stays where the account was created) — the email is confirmed all the same
        if (params.get('code') && !(await supabase.auth.getSession()).data.session) throw new AuthProblem('auth.confirmedSignIn');
        await finishSignIn();
        nav(takeReturn(), { replace: true });
      } catch (err) {
        const key = err instanceof AuthProblem ? err.key : 'errors.generic';
        // a confirmed email is good news: the player just signs in
        if (key === 'auth.confirmedSignIn') toast(t(key), 'info', 8000);
        else toast(t(key), 'error');
        nav('/', { replace: true });
      }
    })();
  }, [nav, t]);
  return <main className="flex min-h-full items-center justify-center opacity-80">{t('auth.signingIn')}</main>;
}

/** From the password-reset email: choose a new password. */
export function ResetPassword() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  // the link signs the player in for a moment; it only works where the reset was asked for (it carries half of a one-time secret)
  useEffect(() => {
    if (!supabase) return;
    const auth = supabase.auth;
    void (async () => {
      const { error } = await auth.initialize();
      if (!error && (await auth.getSession()).data.session) return;
      toast(t(new URLSearchParams(location.search).get('code') ? 'auth.resetOtherDevice' : 'errors.generic'), 'error', 8000);
      nav('/', { replace: true });
    })();
  }, [nav, t]);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (password.length < 8) return toast(t('auth.weakPassword'), 'error');
    setBusy(true);
    try {
      await setNewPassword(password);
      nav('/', { replace: true });
    } catch (err) {
      toast(t(err instanceof AuthProblem ? err.key : 'errors.generic'), 'error');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-5 p-6">
      <Logo size={80} />
      <form onSubmit={save} className="panel w-full max-w-sm space-y-3 p-5">
        <h1 className="text-xl font-black">{t('auth.newPassword')}</h1>
        <input className="input" type="password" autoComplete="new-password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required data-testid="new-password-input" />
        <button className="btn btn-primary w-full" disabled={busy}>
          {t('auth.savePassword')}
        </button>
      </form>
    </main>
  );
}
