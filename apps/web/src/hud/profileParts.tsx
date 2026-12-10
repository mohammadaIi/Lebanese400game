/** Pieces shared by the dashboard and the profile page (Phase 5a). */
import { levelFor, type MatchSummary, type PlayerRef, type PlayerStats } from '@l400/shared';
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

export function StatTiles({ stats, full = false }: { stats: PlayerStats; full?: boolean }) {
  const { t } = useTranslation();
  const tiles: [string, string | number, string][] = [
    ['games', stats.games, t('profile.games')],
    ['wins', stats.wins, t('profile.wins')],
    ['losses', stats.losses, t('profile.losses')],
    ['winrate', `${stats.winRate}%`, t('profile.winRate')],
  ];
  if (full) tiles.push(['ties', stats.ties, t('profile.ties')], ['made', stats.bidsMade, t('profile.bidsMade')], ['broken', stats.bidsBroken, t('profile.bidsBroken')]);
  return (
    <div className="grid grid-cols-4 gap-2">
      {tiles.map(([key, value, label]) => (
        <div key={key} className="rounded-2xl bg-black/30 p-2 text-center" data-testid={`stat-${key}`}>
          <div className="text-2xl font-black" dir="ltr">
            {value}
          </div>
          <div className="text-xs opacity-75">{label}</div>
        </div>
      ))}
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
