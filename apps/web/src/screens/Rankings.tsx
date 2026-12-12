/**
 * Rankings (Phase 5c, D38): ranked wins — matches completed with at least one
 * other human — this week, this month or all time; everyone, or my friends and
 * me. Only accounts are listed; guests can look. Plus the dashboard's card.
 * A player can hide from every board (D42); they are told so here.
 */
import { type Leaderboard, type LeaderboardRow, RANK_PERIODS, RANK_SCOPES, type RankPeriod, type RankScope } from '@l400/shared';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { SettingsButton } from '../App';
import { OpenSettingsButton } from '../hud/settings';
import { Bell } from '../hud/social';
import { Avatar } from '../hud/ui';
import { useAccountSettings } from '../net/accountSettings';
import { api } from '../net/api';
import { accountsEnabled } from '../net/auth';
import { client } from '../net/client';
import { isGuest, useApp } from '../net/store';

const MEDAL = ['🥇', '🥈', '🥉'];

/** Load a board; null while loading, 'failed' when the server did not answer. */
function useBoard(period: RankPeriod, scope: RankScope, attempt = 0): Leaderboard | null | 'failed' {
  const token = useApp((s) => s.session?.token);
  // D42: hiding from (or showing in) the rankings changes the boards at once
  const visible = useAccountSettings((s) => s.settings?.privacy.rankings ?? true);
  const [board, setBoard] = useState<Leaderboard | null | 'failed'>(null);
  useEffect(() => {
    let live = true;
    // a retry shows the loading rows; a board being refreshed stays until the new one comes (another tab's never shows, below)
    setBoard((b) => (b === 'failed' ? null : b));
    api
      .leaderboard(period, scope)
      .then((b) => {
        if (live) setBoard(b);
      })
      .catch(() => {
        if (live) setBoard('failed');
      });
    return () => {
      live = false;
    };
  }, [period, scope, attempt, token, visible]);
  // right after switching tabs (before the effect runs) the previous tab's board is still here: never show it as this one
  if (board && board !== 'failed' && (board.period !== period || board.scope !== scope)) return null;
  return board;
}

/** One row: rank (a medal for the top 3), picture, name and level, wins and games. */
export function RankRow({ r, me, compact = false }: { r: LeaderboardRow; me: boolean; compact?: boolean }) {
  const { t } = useTranslation();
  const name = <bdi>{r.user.displayName}</bdi>;
  return (
    <li
      className={`flex items-center gap-2.5 rounded-2xl px-2 py-1.5 sm:gap-3 ${me ? 'bg-gold/15 ring-1 ring-gold/60' : 'bg-white/[0.04]'}`}
      data-testid="rank-row"
      data-rank={r.rank}
      data-username={r.user.username ?? ''}
      data-me={me ? '1' : '0'}
    >
      <span className="w-8 shrink-0 text-center text-lg font-black" dir="ltr">
        {MEDAL[r.rank - 1] ?? r.rank}
      </span>
      <Avatar name={r.user.displayName} avatar={r.user.avatar} userId={r.user.id} size={compact ? 32 : 40} />
      <div className="min-w-0 flex-1">
        {r.user.username ? (
          <Link to={`/u/${encodeURIComponent(r.user.username)}`} className="block truncate font-bold">
            {name}
          </Link>
        ) : (
          <span className="block truncate font-bold">{name}</span>
        )}
        {!compact && <span className="text-xs opacity-70">{t('profile.level', { n: r.user.level })}</span>}
      </div>
      <span className="w-12 shrink-0 text-center text-lg font-black" dir="ltr" data-testid="rank-wins">
        {r.wins}
      </span>
      {!compact && (
        <span className="w-12 shrink-0 text-center text-sm opacity-70" dir="ltr" data-testid="rank-games">
          {r.games}
        </span>
      )}
    </li>
  );
}

export function Rankings() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const session = useApp((s) => s.session);
  const guest = isGuest(session);
  const [params, setParams] = useSearchParams();
  const period: RankPeriod = RANK_PERIODS.find((p) => p === params.get('period')) ?? 'week';
  const scope: RankScope = !guest && params.get('scope') === 'friends' ? 'friends' : 'all';
  const [attempt, setAttempt] = useState(0);
  const board = useBoard(period, scope, attempt);

  useEffect(() => {
    client.connect(); // notifications keep arriving on this page
  }, []);

  function choose(next: { period?: RankPeriod; scope?: RankScope }) {
    const q: Record<string, string> = {};
    const p = next.period ?? period;
    const s = next.scope ?? scope;
    if (p !== 'week') q.period = p;
    if (s !== 'all') q.scope = s;
    setParams(q, { replace: true });
  }

  const loaded = board !== null && board !== 'failed' ? board : null;
  const meId = loaded?.me?.user.id;
  // D38: my row is pinned below the top 100 when I'm not among them
  const pinned = loaded?.me && !loaded.rows.some((r) => r.user.id === meId) ? loaded.me : null;

  return (
    <main className="mx-auto flex min-h-full w-full max-w-3xl flex-col gap-4 p-4 sm:p-6" data-testid="rankings-page">
      <header className="flex items-center justify-between gap-2">
        <button className="btn btn-ghost !px-3 !py-2" onClick={() => nav('/')} data-testid="rankings-back">
          ← {t('auth.back')}
        </button>
        <h1 className="min-w-0 flex-1 truncate text-center text-xl font-black">🏆 {t('rankings.title')}</h1>
        <div className="flex gap-2">
          <Bell />
          <SettingsButton />
        </div>
      </header>

      <nav className="grid grid-cols-3 gap-1 rounded-2xl bg-black/30 p-1" role="tablist">
        {RANK_PERIODS.map((p) => (
          <button
            key={p}
            role="tab"
            aria-selected={period === p}
            className={`rounded-xl px-2 py-2 text-sm font-bold transition ${period === p ? 'bg-gold text-black' : 'opacity-80 hover:bg-white/10'}`}
            onClick={() => choose({ period: p })}
            data-testid={`period-${p}`}
          >
            {t(`rankings.periods.${p}`)}
          </button>
        ))}
      </nav>

      {guest ? (
        <div className="panel flex flex-wrap items-center justify-between gap-3 border-gold/60 p-3" data-testid="rankings-guest">
          <span className="text-sm font-bold">{t('rankings.guest')}</span>
          {accountsEnabled && (
            <Link to="/account" className="btn btn-primary !px-3 !py-1 text-sm">
              {t('auth.signUp')}
            </Link>
          )}
        </div>
      ) : (
        <div className="flex justify-center gap-2" role="radiogroup">
          {RANK_SCOPES.map((s) => (
            <button
              key={s}
              role="radio"
              aria-checked={scope === s}
              className={`rounded-full px-4 py-1.5 text-sm font-bold transition ${scope === s ? 'bg-white text-black' : 'bg-white/10 hover:bg-white/20'}`}
              onClick={() => choose({ scope: s })}
              data-testid={`scope-${s}`}
            >
              {s === 'all' ? '🌍' : '👥'} {t(`rankings.scopes.${s}`)}
            </button>
          ))}
        </div>
      )}

      {loaded?.hidden && (
        <div className="panel flex flex-wrap items-center justify-between gap-3 border-gold/60 p-3" data-testid="rankings-hidden">
          <div className="min-w-0">
            <p className="text-sm font-bold">🙈 {t('rankings.hidden')}</p>
            <p className="text-xs opacity-75">{t('rankings.hiddenHint')}</p>
          </div>
          <OpenSettingsButton tab="privacy" />
        </div>
      )}

      <section className="panel space-y-1.5 p-2 sm:p-3" data-testid="leaderboard" data-period={period} data-scope={scope} data-loaded={loaded ? '1' : '0'}>
        {board === 'failed' ? (
          <div className="space-y-3 p-4 text-center">
            <p>{t('rankings.loadFailed')}</p>
            <button className="btn btn-ghost" onClick={() => setAttempt((n) => n + 1)}>
              {t('rankings.retry')}
            </button>
          </div>
        ) : !loaded ? (
          [0, 1, 2, 3].map((i) => <div key={i} className="h-12 animate-pulse rounded-2xl bg-white/5" />)
        ) : loaded.rows.length === 0 ? (
          <div className="space-y-2 p-5 text-center" data-testid="leaderboard-empty">
            <div className="text-4xl">🏆</div>
            <p className="opacity-80">{t(scope === 'friends' ? 'rankings.emptyFriends' : 'rankings.empty')}</p>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2.5 px-2 text-[11px] font-bold opacity-60 sm:gap-3">
              <span className="w-8 text-center">#</span>
              <span className="flex-1">{t('rankings.player')}</span>
              <span className="w-12 text-center">{t('rankings.wins')}</span>
              <span className="w-12 text-center">{t('rankings.games')}</span>
            </div>
            <ol className="space-y-1.5">
              {loaded.rows.map((r) => (
                <RankRow key={r.user.id} r={r} me={r.user.id === meId} />
              ))}
            </ol>
            {pinned && (
              <>
                <div className="text-center leading-none opacity-50">⋮</div>
                <ol>
                  <RankRow r={pinned} me />
                </ol>
              </>
            )}
          </>
        )}
      </section>

      {loaded && !loaded.me && !guest && !loaded.hidden && loaded.rows.length > 0 && (
        <p className="text-center text-sm opacity-80" data-testid="not-ranked">
          {t('rankings.notRankedHint')}
        </p>
      )}
      <p className="text-center text-xs opacity-60">{t('rankings.hint')}</p>
    </main>
  );
}

/** Dashboard (brief §12.1): my rank this week and the top 3. */
export function RankingCard() {
  const { t } = useTranslation();
  const guest = useApp((s) => isGuest(s.session));
  const board = useBoard('week', 'all');
  const loaded = board !== null && board !== 'failed' ? board : null;
  const me = loaded?.me ?? null;
  return (
    <section className="panel space-y-3 p-4" data-testid="ranking-card">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-black">
          🏆 {t('rankings.title')} · {t('rankings.periods.week')}
        </h2>
        <Link to="/rankings" className="text-sm underline opacity-80" data-testid="rankings-link">
          {t('rankings.see')}
        </Link>
      </div>
      {loaded && (
        <p
          className={`rounded-2xl px-3 py-2 text-sm font-bold ${me ? 'bg-gold/15 text-gold' : 'bg-white/5 opacity-80'}`}
          data-testid="my-rank"
          data-rank={me?.rank ?? ''}
          data-hidden={loaded.hidden ? '1' : '0'}
        >
          {me
            ? t('rankings.myRank', { rank: t('rankings.rank', { n: me.rank }) })
            : guest
              ? t('rankings.guest')
              : loaded.hidden
                ? `🙈 ${t('rankings.hidden')}`
                : t('rankings.notRankedHint')}
        </p>
      )}
      {loaded && loaded.rows.length > 0 && (
        <ol className="space-y-1.5">
          {loaded.rows.slice(0, 3).map((r) => (
            <RankRow key={r.user.id} r={r} me={r.user.id === me?.user.id} compact />
          ))}
        </ol>
      )}
    </section>
  );
}
