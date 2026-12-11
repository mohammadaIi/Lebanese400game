/**
 * Main dashboard (brief §12.1, Phases 5a–5c): who I am (picture, name, level, XP),
 * my numbers, my latest matches, the ways into a game, my friends, this week's
 * ranking and the bell.
 */
import { type PublicProfile, RoomCodeSchema } from '@l400/shared';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { SettingsButton } from '../App';
import { LevelBar, MatchRow, StatTiles } from '../hud/profileParts';
import { Bell, FriendsCard } from '../hud/social';
import { Avatar, errorText } from '../hud/ui';
import { api } from '../net/api';
import { accountsEnabled } from '../net/auth';
import { client, RequestError } from '../net/client';
import { isGuest, toast, useApp } from '../net/store';
import { isolate } from '../hud/ui';
import { RankingCard } from './Rankings';
import { Logo } from './Welcome';

export function Dashboard() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const session = useApp((s) => s.session);
  const [code, setCode] = useState('');
  const [active, setActive] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const guest = isGuest(session);

  useEffect(() => {
    client.connect();
    client.resetRoom();
    client
      .request<{ code: string } | null>('me:activeRoom')
      .then((r) => setActive(r?.code ?? null))
      .catch(() => {});
    api
      .myProfile()
      .then(setProfile)
      .catch(() => {});
  }, [session?.token]);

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
  const me = profile?.user;
  const name = session?.user.username ?? session?.user.displayName ?? '';
  const profileLink = session?.user.username ? `/u/${encodeURIComponent(session.user.username)}` : '/me';

  return (
    <main className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-4 p-4 sm:p-6" data-testid="dashboard">
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Logo size={44} />
          <span className="text-xl font-black">{t('app.name')}</span>
        </div>
        <div className="flex gap-2">
          <Bell />
          <SettingsButton />
        </div>
      </header>

      <Link to={profileLink} className="panel flex items-center gap-4 p-4" data-testid="profile-card">
        <Avatar name={name} size={64} avatar={session?.user.avatar} userId={session?.user.id} />
        <div className="min-w-0 flex-1 space-y-2">
          <div className="truncate text-2xl font-black" data-testid="dashboard-name">
            {t('home.hello', { name: isolate(name) })}
          </div>
          <LevelBar xp={me?.xp ?? 0} compact />
        </div>
      </Link>

      {guest && accountsEnabled && (
        <button className="panel flex items-center justify-between gap-3 border-gold/60 p-3 text-start" onClick={() => nav('/account')} data-testid="create-account-banner">
          <span className="font-bold">💾 {t('auth.createToKeep')}</span>
          <span className="btn btn-primary !px-3 !py-1 text-sm">{t('auth.signUp')}</span>
        </button>
      )}

      {active && (
        <button className="btn btn-red" onClick={() => nav(`/room/${active}`)} data-testid="resume">
          {t('home.resume', { code: active })}
        </button>
      )}

      <section className="grid gap-3 sm:grid-cols-2">
        <div className="panel space-y-2 p-4 text-center">
          <button className="btn btn-primary w-full text-lg" onClick={create} disabled={busy} data-testid="create-room">
            ＋ {t('home.create')}
          </button>
          <p className="text-sm opacity-70">{t('home.createHint')}</p>
        </div>
        <div className="panel space-y-2 p-4">
          <input
            className="input text-center font-black tracking-[0.3em] uppercase"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 6))}
            placeholder={t('home.codePlaceholder')}
            aria-label={t('home.joinTitle')}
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
        </div>
      </section>

      {!guest && <FriendsCard />}

      <RankingCard />

      <section className="panel space-y-3 p-4">
        <h2 className="font-black">{t('profile.stats')}</h2>
        {profile ? <StatTiles stats={profile.stats} /> : <div className="h-16 animate-pulse rounded-2xl bg-white/5" />}
      </section>

      <section className="panel space-y-3 p-4" data-testid="recent-matches">
        <div className="flex items-center justify-between">
          <h2 className="font-black">{t('profile.recent')}</h2>
          {profile && profile.recent.length > 0 && (
            <Link to={profileLink} className="text-sm underline opacity-80" data-testid="see-all">
              {t('profile.seeAll')}
            </Link>
          )}
        </div>
        {profile && profile.recent.length === 0 && <p className="text-sm opacity-70">{t('profile.noMatches')}</p>}
        <ul className="space-y-2">
          {profile?.recent.map((m) => (
            <MatchRow key={m.matchId} m={m} />
          ))}
        </ul>
      </section>
    </main>
  );
}
