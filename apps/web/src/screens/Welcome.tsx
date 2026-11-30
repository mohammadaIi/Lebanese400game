import { DisplayNameSchema } from '@l400/shared';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsButton } from '../App';
import { errorText } from '../hud/ui';
import { client, RequestError } from '../net/client';
import { toast } from '../net/store';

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

export function Welcome({ onDone }: { onDone?: () => void }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const valid = DisplayNameSchema.safeParse(name).success;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    try {
      await client.guestLogin(name.trim());
      client.connect();
      onDone?.();
    } catch (err) {
      toast(errorText(t, err instanceof RequestError ? err.error.code : undefined, err instanceof Error ? err.message : undefined), 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-6 p-6">
      <div className="absolute end-4 top-4">
        <SettingsButton />
      </div>
      <Logo />
      <div className="text-center">
        <h1 className="text-4xl font-black tracking-tight">{t('app.name')}</h1>
        <p className="mt-1 opacity-80">{t('app.tagline')}</p>
      </div>
      <form onSubmit={submit} className="panel w-full max-w-sm space-y-3 p-5">
        <label className="block text-sm font-bold opacity-80" htmlFor="name">
          {t('welcome.namePrompt')}
        </label>
        <input id="name" data-testid="name-input" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder={t('welcome.namePlaceholder')} maxLength={20} autoFocus />
        <button className="btn btn-primary w-full" disabled={!valid || busy} data-testid="guest-login">
          {t('welcome.start')}
        </button>
      </form>
    </main>
  );
}
