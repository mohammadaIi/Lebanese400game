/**
 * Player profile (brief §12.2, Phases 5a and 5c): picture, username (the public
 * player ID), level and XP, ranks, numbers, badges and match history — nothing
 * private. On my own profile: change picture (12 characters or a photo) and username.
 */
import { ACHIEVEMENTS, AVATAR_PRESETS, type MatchSummary, type PublicProfile, usernameKey } from '@l400/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { SettingsButton } from '../App';
import { AchievementGrid } from '../hud/achievements';
import { LevelBar, MatchRow, RanksStrip, StatTiles } from '../hud/profileParts';
import { OpenSettingsButton } from '../hud/settings';
import { Bell, FriendButton } from '../hud/social';
import { Avatar, errorText, Modal } from '../hud/ui';
import { useAccountSettings } from '../net/accountSettings';
import { api } from '../net/api';
import { RequestError } from '../net/client';
import { squarePhoto } from '../net/photo';
import { isGuest, toast, useApp } from '../net/store';
import { ChooseUsername } from './Account';

export function Profile({ own = false }: { own?: boolean }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const { username = '' } = useParams();
  const session = useApp((s) => s.session);
  const [data, setData] = useState<PublicProfile | null>(null);
  // by id too, so it stays mine for the moment my name changes and the address still has the old one
  const mine = own || (!!session && data?.user.id === session.user.id) || (!!session?.user.username && usernameKey(session.user.username) === usernameKey(username));
  const myName = session?.user.username;
  const [missing, setMissing] = useState(false);
  const [older, setOlder] = useState<MatchSummary[]>([]);
  const [done, setDone] = useState(false);
  const [editing, setEditing] = useState(false);
  // D42: I hid myself from the rankings — my profile shows no ranks, and says why
  const hiddenFromRankings = useAccountSettings((s) => s.settings?.privacy.rankings === false);

  const load = useCallback(() => {
    setMissing(false);
    (own ? api.myProfile() : api.profile(username))
      .then((p) => {
        setData(p);
        setOlder([]);
        setDone(p.recent.length < 10);
      })
      .catch(() => setMissing(true));
  }, [own, username]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!mine || !data) return;
    // I changed my name: follow it to its new address (the old one no longer finds me) — that reloads the page
    if (!own && myName && myName !== username) nav(`/u/${encodeURIComponent(myName)}`, { replace: true });
    else load(); // my picture changed, or I hid myself from the rankings (or showed myself again)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session?.user.avatar, myName, hiddenFromRankings]);

  async function more() {
    const all = [...(data?.recent ?? []), ...older];
    const last = all.at(-1);
    if (!last) return;
    const page = await api.matches(own ? null : username, last.endedAt).catch(() => []);
    setOlder((o) => [...o, ...page]);
    if (page.length < 20) setDone(true);
  }

  if (missing)
    return (
      <main className="flex min-h-full flex-col items-center justify-center gap-4 p-6">
        <p className="text-lg">{t('profile.notFound')}</p>
        <button className="btn btn-ghost" onClick={() => nav('/')}>
          ← {t('auth.back')}
        </button>
      </main>
    );

  const u = data?.user;
  const matches = [...(data?.recent ?? []), ...older];
  return (
    <main className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-4 p-4 sm:p-6" data-testid="profile">
      <header className="flex items-center justify-between">
        <button className="btn btn-ghost !px-3 !py-2" onClick={() => nav('/')} data-testid="profile-back">
          ← {t('auth.back')}
        </button>
        <div className="flex gap-2">
          {session && <Bell />}
          <SettingsButton />
        </div>
      </header>
      {u && (
        <section className="panel flex flex-col items-center gap-3 p-5 text-center sm:flex-row sm:text-start">
          <Avatar name={u.displayName} size={96} avatar={u.avatar} userId={u.id} />
          <div className="min-w-0 flex-1 space-y-2">
            <h1 className="truncate text-3xl font-black" dir="auto" data-testid="profile-name">
              {u.displayName}
            </h1>
            {u.username && (
              <p className="text-sm opacity-70">
                {t('profile.playerId')}: <bdi>@{u.username}</bdi>
              </p>
            )}
            <LevelBar xp={u.xp} />
            {data?.ranks && <RanksStrip ranks={data.ranks} />}
            {mine && data && !data.ranks && hiddenFromRankings && (
              <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start" data-testid="rankings-hidden">
                <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-bold opacity-85">🙈 {t('rankings.hidden')}</span>
                <OpenSettingsButton tab="privacy" className="text-xs underline opacity-80" />
              </div>
            )}
          </div>
          {mine ? (
            <button className="btn btn-ghost" onClick={() => setEditing(true)} data-testid="edit-profile">
              ✏️ {t('profile.edit')}
            </button>
          ) : (
            <FriendButton user={u} acceptsRequests={data?.acceptsRequests} />
          )}
        </section>
      )}
      {data && (
        <section className="panel p-4">
          <StatTiles stats={data.stats} full />
        </section>
      )}
      {data && (
        <section className="panel space-y-3 p-4" data-testid="achievements-section">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-black">🏅 {t('achievements.title')}</h2>
            <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-sm font-black" dir="ltr" data-testid="achievements-count">
              {data.achievements.unlocked.length} / {ACHIEVEMENTS.length}
            </span>
          </div>
          <AchievementGrid view={data.achievements} />
        </section>
      )}
      {data && (
        <section className="panel space-y-3 p-4">
          <h2 className="font-black">{t('profile.history')}</h2>
          {matches.length === 0 && <p className="text-sm opacity-70">{t('profile.noMatches')}</p>}
          <ul className="space-y-2">
            {matches.map((m) => (
              <MatchRow key={m.matchId} m={m} />
            ))}
          </ul>
          {!done && matches.length > 0 && (
            <button className="btn btn-ghost w-full" onClick={() => void more()} data-testid="load-more">
              {t('profile.loadMore')}
            </button>
          )}
        </section>
      )}
      {editing && <ProfileEditor onClose={() => setEditing(false)} />}
      {!session && (
        <Link to="/" className="text-center text-sm underline opacity-70">
          {t('app.name')}
        </Link>
      )}
    </main>
  );
}

/** My picture (12 characters, or a photo for accounts) and my username. */
function ProfileEditor({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const session = useApp((s) => s.session);
  const guest = isGuest(session);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function pick(avatar: string) {
    setBusy(true);
    try {
      await api.update({ avatar });
    } catch (err) {
      toast(errorText(t, err instanceof RequestError ? err.error.code : undefined), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function upload(f: File | undefined) {
    if (!f) return;
    setBusy(true);
    try {
      await api.uploadPhoto(await squarePhoto(f));
    } catch (err) {
      toast(err instanceof RequestError ? errorText(t, err.error.code) : t('profile.photoBad'), 'error');
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  }

  return (
    <Modal title={t('profile.edit')} onClose={onClose} testId="profile-editor">
      <h3 className="mb-2 font-bold">{t('profile.pickPreset')}</h3>
      <div className="grid grid-cols-4 gap-3 sm:grid-cols-6">
        {AVATAR_PRESETS.map((p) => {
          const ref = `preset:${p}`;
          const chosen = session?.user.avatar === ref;
          return (
            <button key={p} className={`rounded-full p-0.5 ${chosen ? 'ring-4 ring-gold' : ''}`} disabled={busy} onClick={() => void pick(ref)} aria-label={p} data-testid={`preset-${p}`}>
              <Avatar name={p} size={52} avatar={ref} />
            </button>
          );
        })}
      </div>
      <div className="mt-4">
        {guest ? (
          <p className="text-sm opacity-75">{t('profile.photoAccountsOnly')}</p>
        ) : (
          <>
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void upload(e.target.files?.[0])} data-testid="photo-input" />
            <button className="btn btn-ghost w-full" disabled={busy} onClick={() => file.current?.click()} data-testid="upload-photo">
              📷 {t('profile.uploadPhoto')}
            </button>
          </>
        )}
      </div>
      {!guest && (
        <div className="mt-5">
          <h3 className="mb-2 font-bold">{t('username.change')}</h3>
          <ChooseUsername change onDone={onClose} />
        </div>
      )}
    </Modal>
  );
}
