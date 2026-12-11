/** Pieces shared by the dashboard and the profile page (Phases 5a and 5c). */
import { levelFor, type MatchSummary, type PlayerRanks, type PlayerRef, type PlayerStats, RANK_PERIODS } from '@l400/shared';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Avatar, botAvatar, ltr } from './ui';

export function LevelBar({ xp, compact = false }: { xp: number; compact?: boolean }) {
  const { t } = useTranslation();
  const l = levelFor(xp);
  return (
    <div className={compact ? 'w-full' : 'w-full max-w-xs'}>
      <div className="flex items-baseline justify-between gap-2 text-sm font-bold">
        <span className="rounded-full bg-gold px-2 text-black" data-testid="level">
          {t('profile.level', { n: l.level })}
        </span>
        <span className="opacity-75" data-testid="xp-text">
          {t('profile.xp', { n: ltr(`${l.into} / ${l.span}`) })}
        </span>
      </div>
      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-white/15" data-testid="xp-bar">
        <div className="h-full rounded-full bg-gradient-to-r from-gold to-uno-red" style={{ width: `${Math.round((l.into / l.span) * 100)}%` }} />
      </div>
    </div>
  );
}

/** [test id, number, label, small line under it] */
type Tile = [string, string | number, string, string?];

/** The dashboard shows four numbers (with the win streak, D40); the profile shows them all. */
export function StatTiles({ stats, full = false }: { stats: PlayerStats; full?: boolean }) {
  const { t } = useTranslation();
  const streak: Tile = ['streak', stats.streak, t('profile.streak'), t('profile.bestStreak', { n: stats.bestStreak })];
  const tiles: Tile[] = full
    ? [
        ['games', stats.games, t('profile.games')],
        ['wins', stats.wins, t('profile.wins')],
        ['losses', stats.losses, t('profile.losses')],
        ['ties', stats.ties, t('profile.ties')],
        ['winrate', `${stats.winRate}%`, t('profile.winRate')],
        streak,
        ['made', stats.bidsMade, t('profile.bidsMade')],
        ['broken', stats.bidsBroken, t('profile.bidsBroken')],
        ['bidrate', `${stats.bidRate}%`, t('profile.bidRate')],
      ]
    : [['games', stats.games, t('profile.games')], ['wins', stats.wins, t('profile.wins')], ['winrate', `${stats.winRate}%`, t('profile.winRate')], streak];
  return (
    <div className={`grid gap-2 ${full ? 'grid-cols-3' : 'grid-cols-4'}`}>
      {tiles.map(([key, value, label, sub]) => (
        <div key={key} className="rounded-2xl bg-black/30 p-2 text-center" data-testid={`stat-${key}`}>
          <div className="text-2xl font-black" dir="ltr">
            {value}
          </div>
          <div className="text-xs opacity-75">{label}</div>
          {sub && (
            <div className="text-[11px] opacity-60" data-testid={`stat-${key}-sub`}>
              {sub}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/** D38: the player's rank on each board ("This week · #1"), or "Not ranked yet". */
export function RanksStrip({ ranks }: { ranks: PlayerRanks }) {
  const { t } = useTranslation();
  const ranked = RANK_PERIODS.filter((p) => ranks[p] !== null);
  return (
    <div className="flex flex-wrap justify-center gap-1.5 sm:justify-start" data-testid="ranks-strip">
      {ranked.length === 0 ? (
        <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-bold opacity-80" data-testid="not-ranked">
          🏆 {t('rankings.notRanked')}
        </span>
      ) : (
        ranked.map((p) => (
          <Link
            key={p}
            to={p === 'week' ? '/rankings' : `/rankings?period=${p}`}
            className="rounded-full bg-gold/15 px-2.5 py-0.5 text-xs font-bold text-gold transition hover:bg-gold/25"
            data-testid={`rank-${p}`}
            data-rank={ranks[p] ?? ''}
          >
            🏆 {t(`rankings.periods.${p}`)} · {t('rankings.rank', { n: ranks[p] })}
          </Link>
        ))
      )}
    </div>
  );
}

function who(p: PlayerRef, t: (k: string) => string): string {
  if (p.deleted) return t('profile.deletedPlayer');
  return p.isBot ? `🤖 ${p.displayName}` : p.displayName;
}

function PlayerName({ p }: { p: PlayerRef }) {
  const { t } = useTranslation();
  const text = who(p, t);
  return p.username ? (
    <Link to={`/u/${encodeURIComponent(p.username)}`} className="underline decoration-white/30 underline-offset-2">
      {text}
    </Link>
  ) : (
    <span>{text}</span>
  );
}

export function MatchRow({ m }: { m: MatchSummary }) {
  const { t, i18n } = useTranslation();
  const color = m.result === 'win' ? 'bg-uno-green' : m.result === 'tie' ? 'bg-uno-blue' : 'bg-uno-red';
  const date = new Date(m.endedAt).toLocaleDateString(i18n.language === 'ar' ? 'ar-LB' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const mine = m.teamScores[m.team];
  const theirs = m.teamScores[m.team === 0 ? 1 : 0];
  return (
    <li className="flex items-center gap-3 rounded-2xl bg-black/25 p-2.5" data-testid="match-row">
      <span className={`w-16 shrink-0 rounded-full py-1 text-center text-xs font-black ${color}`}>{m.left ? t('profile.left') : t(`profile.${m.result}`)}</span>
      <div className="min-w-0 flex-1 text-sm">
        <div className="flex items-center gap-2">
          {/* my team's score comes first in reading order: on the left in English, on the right in Arabic */}
          <span className="inline-flex gap-1 font-black" data-testid="match-score">
            <span>{mine}</span>:<span>{theirs}</span>
          </span>
          <span className="text-xs opacity-60">{date}</span>
        </div>
        <div className="truncate text-xs opacity-80">
          {m.partner && (
            <>
              {t('profile.with', { name: '' })}
              <PlayerName p={m.partner} />
              {' · '}
            </>
          )}
          {t('profile.vs', { names: '' })}
          {m.opponents.map((o, i) => (
            <span key={i}>
              {i > 0 && t('profile.nameSep')}
              <PlayerName p={o} />
            </span>
          ))}
        </div>
      </div>
      {m.xp > 0 && (
        <span className="shrink-0 text-xs font-black text-gold">{t('profile.xpGained', { n: ltr(`+${m.xp}`) })}</span>
      )}
    </li>
  );
}

export function PlayerAvatar({ p, size = 28 }: { p: PlayerRef; size?: number }) {
  return <Avatar name={p.displayName} size={size} avatar={p.isBot ? botAvatar(p.displayName) : p.avatar} userId={p.userId} />;
}
