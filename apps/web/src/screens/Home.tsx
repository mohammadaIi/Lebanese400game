import { RoomCodeSchema } from '@l400/shared';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { SettingsButton } from '../App';
import { errorText } from '../hud/ui';
import { client, RequestError } from '../net/client';
import { toast, useApp } from '../net/store';
import { Logo } from './Welcome';

export function Home() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const session = useApp((s) => s.session);
  const [code, setCode] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    client.connect();
    client.resetRoom();
    client
      .request<{ code: string } | null>('me:activeRoom')
      .then((r) => setActive(r?.code ?? null))
      .catch(() => {});
  }, []);

  async function create() {
    setBusy(true);
    try {
      const r = await client.request<{ code: string }>('room:create');
      nav(`/room/${r.code}`);
    } catch (err) {
      toast(errorText(t, err instanceof RequestError ? err.error.code : undefined), 'error');
    } finally {
      setBusy(false);
    }
  }

  const validCode = RoomCodeSchema.safeParse(code).success;

  return (
    <main className="flex min-h-full flex-col items-center justify-center gap-6 p-6">
      <div className="absolute end-4 top-4">
        <SettingsButton />
      </div>
      <Logo size={96} />
      <h1 className="text-3xl font-black">{t('home.hello', { name: session?.user.displayName ?? '' })}</h1>
      {active && (
        <button className="btn btn-red" onClick={() => nav(`/room/${active}`)} data-testid="resume">
          {t('home.resume', { code: active })}
        </button>
      )}
      <section className="panel w-full max-w-sm space-y-2 p-5 text-center">
        <button className="btn btn-primary w-full text-lg" onClick={create} disabled={busy} data-testid="create-room">
          ＋ {t('home.create')}
        </button>
        <p className="text-sm opacity-70">{t('home.createHint')}</p>
      </section>
      <section className="panel w-full max-w-sm space-y-3 p-5">
        <h2 className="font-bold">{t('home.joinTitle')}</h2>
        <input
          className="input text-center font-black tracking-[0.3em] uppercase"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 6))}
          placeholder={t('home.codePlaceholder')}
          data-testid="code-input"
          dir="ltr"
        />
        <div className="flex gap-2">
          <button className="btn btn-primary flex-1" disabled={!validCode} onClick={() => nav(`/join/${code}`)} data-testid="join-code">
            {t('home.join')}
          </button>
          <button className="btn btn-ghost" disabled={!validCode} onClick={() => nav(`/watch/${code}`)}>
            👁 {t('home.watch')}
          </button>
        </div>
      </section>
    </main>
  );
}
