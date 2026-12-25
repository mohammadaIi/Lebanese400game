import { DisplayNameSchema } from '@l400/shared';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { SettingsButton } from '../App';
import { errorText } from '../hud/ui';
import { AuthProblem, accountsEnabled, rememberReturn, sendPasswordReset, signInWithEmail, signInWithProvider, signUpWithEmail, takeReturn } from '../net/auth';
import { client, RequestError, toast } from '@l400/client/net';
import { useSignInProviders } from '@l400/client/ui';
import { inTelegram, openInBrowser } from '../telegram';

export function Logo({ size = 120 }: { size?: number }) {
  return (
    <div
      className="relative flex items-center justify-center rounded-[18%] border-[6px] border-white bg-[#0d0d0d] shadow-2xl"
      style={{ width: size * 0.64, height: size, transform: 'rotate(-8deg)' }}
      aria-hidden
    >
      <div className="absolute rounded-[50%] bg-uno-red" style={{ width: size * 0.48, height: size * 0.86, transform: 'rotate(32deg)' }} />
      <span className="relative font-black italic text-gold" style={{ fontSize: size * 0.3, transform: 'rotate(-24deg)', textShadow: '3px 3px 0 #141414, -1px -1px 0 #141414' }}>
        400
      </span>
    </div>
  );
}

/**
 * Sign in (D29): email + password, Google, Apple — or play as a guest (D4).
 * With `upgrade`, a guest is creating an account: their progress moves to it (D30).
 */
export function Welcome({ upgrade = false }: { upgrade?: boolean }) {
  const { t } = useTranslation();
  const providers = useSignInProviders(); // D61: only the buttons that can work
  const nav = useNavigate();
  const location = useLocation();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = DisplayNameSchema.safeParse(name).success;
  const [mode, setMode] = useState<'signin' | 'signup' | 'reset'>(upgrade ? 'signup' : 'signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [note, setNote] = useState<string | null>(null);

  // invite links: come back to the room after signing in (spec §13.3)
  useEffect(() => {
    if (location.pathname !== '/' && location.pathname !== '/account') rememberReturn(location.pathname);
  }, [location.pathname]);

  function done() {
    const back = takeReturn();
    if (location.pathname === '/' || location.pathname === '/account') nav(back, { replace: true });
  }

  async function submitGuest(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    try {
      await client.guestLogin(name.trim());
      client.connect();
      done();
    } catch (err) {
      toast(errorText(t, err instanceof RequestError ? err.error.code : undefined, err instanceof Error ? err.message : undefined), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function submitAccount(e: React.FormEvent) {
    e.preventDefault();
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
      done();
    } catch (err) {
      toast(t(err instanceof AuthProblem ? err.key : 'errors.generic'), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function oauth(provider: 'google' | 'apple') {
    rememberReturn(takeReturnPeek() ?? (location.pathname === '/account' ? '/' : location.pathname));
    try {
      await signInWithProvider(provider);
    } catch (err) {
      toast(t(err instanceof AuthProblem ? err.key : 'errors.generic'), 'error');
    }
  }

  const tab = (m: 'signin' | 'signup', label: string) => (
    <button type="button" className={`flex-1 rounded-full py-1.5 text-sm font-bold ${mode === m ? 'bg-gold text-black' : 'opacity-75'}`} onClick={() => setMode(m)} data-testid={`mode-${m}`}>
      {label}
    </button>
  );

  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-5 p-5">
      <div className="absolute end-4 top-4">
        <SettingsButton />
      </div>
      {upgrade && (
        <button className="btn btn-ghost absolute start-4 top-4 !px-3 !py-2" onClick={() => nav('/')} data-testid="auth-back">
          ← {t('auth.back')}
        </button>
      )}
      <Logo size={upgrade ? 72 : 100} />
      <div className="text-center">
        <h1 className="text-3xl font-black tracking-tight sm:text-4xl">{t('app.name')}</h1>
        <p className="mt-1 opacity-80">{upgrade ? t('auth.createToKeep') : t('app.tagline')}</p>
      </div>
      <div className="flex w-full max-w-3xl flex-col items-stretch gap-4 sm:flex-row sm:items-start sm:justify-center">
        {accountsEnabled && (
          <form onSubmit={submitAccount} className="panel w-full max-w-sm space-y-3 p-5" data-testid="account-panel">
            <h2 className="font-black">{t('auth.title')}</h2>
            {mode !== 'reset' && (
              <div className="flex rounded-full bg-black/30 p-1">
                {tab('signin', t('auth.signIn'))}
                {tab('signup', t('auth.signUp'))}
              </div>
            )}
            <input className="input" type="email" autoComplete="email" dir="ltr" placeholder={t('auth.email')} value={email} onChange={(e) => setEmail(e.target.value)} required data-testid="email-input" />
            {mode !== 'reset' && (
              <input
                className="input"
                type="password"
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                dir="ltr"
                placeholder={t('auth.password')}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={mode === 'signup' ? 8 : 1}
                data-testid="password-input"
              />
            )}
            <button className="btn btn-primary w-full" disabled={busy} data-testid="account-submit">
              {mode === 'signin' ? t('auth.signIn') : mode === 'signup' ? t('auth.signUp') : t('auth.sendReset')}
            </button>
            {note && (
              <p className="rounded-xl bg-uno-green/25 p-2 text-sm" data-testid="auth-note">
                {note}
              </p>
            )}
            <div className="flex justify-between text-sm">
              {mode === 'reset' ? (
                <button type="button" className="underline opacity-80" onClick={() => setMode('signin')}>
                  ← {t('auth.signIn')}
                </button>
              ) : (
                <button type="button" className="underline opacity-80" onClick={() => setMode('reset')} data-testid="forgot-password">
                  {t('auth.forgot')}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2 text-xs opacity-60">
              <span className="h-px flex-1 bg-white/30" />
              {t('auth.or')}
              <span className="h-px flex-1 bg-white/30" />
            </div>
            {providers.google &&
              (inTelegram() ? (
                // Google refuses to sign in inside apps' windows: the browser does it (D61)
                <button type="button" className="btn btn-ghost w-full !justify-center gap-2" onClick={() => openInBrowser()} data-testid="oauth-google-browser">
                  {t('auth.googleInBrowser')}
                </button>
              ) : (
                <button type="button" className="btn btn-ghost w-full !justify-center gap-2" onClick={() => void oauth('google')} data-testid="oauth-google">
                  <span className="font-black" style={{ color: '#4285f4' }}>
                    G
                  </span>{' '}
                  {t('auth.google')}
                </button>
              ))}
            {providers.apple && (
              <button type="button" className="btn btn-ghost w-full !justify-center" onClick={() => void oauth('apple')} data-testid="oauth-apple">
                {t('auth.apple')}
              </button>
            )}
          </form>
        )}
        {!upgrade && (
          <form onSubmit={submitGuest} className="panel w-full max-w-sm space-y-3 p-5">
            <label className="block text-sm font-bold opacity-80" htmlFor="name">
              {t('welcome.namePrompt')}
            </label>
            <input id="name" data-testid="name-input" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('welcome.namePlaceholder')} maxLength={20} autoFocus={!accountsEnabled} />
            <button className="btn btn-primary w-full" disabled={!valid || busy} data-testid="guest-login">
              {t('welcome.start')}
            </button>
            {accountsEnabled && <p className="text-xs opacity-70">{t('auth.guestNote')}</p>}
          </form>
        )}
      </div>
    </main>
  );
}

/** The remembered return path without consuming it. */
function takeReturnPeek(): string | null {
  try {
    return sessionStorage.getItem('l400.returnTo');
  } catch {
    return null;
  }
}
