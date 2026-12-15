/** Pieces shared by the app's home screen and profile (the web's profileParts, Phases 5a and 5c). */
import { botAvatar, ltr, shortDate } from '@l400/client/ui';
import { levelFor, type MatchSummary, type PlayerRanks, type PlayerRef, type PlayerStats, RANK_PERIODS } from '@l400/shared';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { Avatar, Chip, Txt } from './kit';
import { openProfile } from './social';
import { colors } from './theme';

/** A gold-to-red bar, `share` full (0–1). */
export function ProgressBar({ share, height = 10 }: { share: number; height?: number }) {
  const pct = Math.max(0, Math.min(1, share)) * 100;
  return (
    <View style={{ height, borderRadius: height / 2, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.15)', direction: 'ltr' }}>
      {pct > 0 && (
        <Svg width={`${pct}%`} height={height}>
          <Defs>
            <LinearGradient id="xp" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={colors.gold} />
              <Stop offset="1" stopColor={colors['uno-red']} />
            </LinearGradient>
          </Defs>
          <Rect x="0" y="0" width="100%" height={height} rx={height / 2} fill="url(#xp)" />
        </Svg>
      )}
    </View>
  );
}

export function LevelBar({ xp }: { xp: number }) {
  const { t } = useTranslation();
  const l = levelFor(xp);
  return (
    <View style={{ width: '100%', gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Chip color={colors.gold} textColor="#000" testID="level">
          {t('profile.level', { n: l.level })}
        </Chip>
        <Txt weight="bold" size={13} color={colors.muted} testID="xp-text">
          {t('profile.xp', { n: ltr(`${l.into} / ${l.span}`) })}
        </Txt>
      </View>
      <View testID="xp-bar" dataSet={{ into: l.into, span: l.span }}>
        <ProgressBar share={l.into / l.span} />
      </View>
    </View>
  );
}

/** [test id, number, label, small line under it] */
type Tile = [string, string | number, string, string?];

/** Home shows four numbers (with the win streak, D40); the profile shows them all. */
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
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {tiles.map(([key, value, label, sub]) => (
        <View key={key} style={{ flexBasis: full ? '30%' : '22%', flexGrow: 1, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.3)', padding: 8, alignItems: 'center' }} testID={`stat-${key}`} dataSet={{ value: String(value) }}>
          <Txt weight="black" size={22} style={{ writingDirection: 'ltr' }} testID={`stat-${key}-value`}>
            {value}
          </Txt>
          <Txt size={12} color={colors.muted} style={{ textAlign: 'center' }}>
            {label}
          </Txt>
          {sub && (
            <Txt size={11} color="rgba(255,255,255,0.6)" style={{ textAlign: 'center' }} testID={`stat-${key}-sub`}>
              {sub}
            </Txt>
          )}
        </View>
      ))}
    </View>
  );
}

/** D38: the player's rank on each board ("This week · #1"), or "Not ranked yet". */
export function RanksStrip({ ranks }: { ranks: PlayerRanks }) {
  const { t } = useTranslation();
  const ranked = RANK_PERIODS.filter((p) => ranks[p] !== null);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }} testID="ranks-strip">
      {ranked.length === 0 ? (
        <Chip testID="not-ranked">🏆 {t('rankings.notRanked')}</Chip>
      ) : (
        ranked.map((p) => (
          <Pressable key={p} onPress={() => router.push(p === 'week' ? '/rankings' : { pathname: '/rankings', params: { period: p } })} testID={`rank-${p}`} dataSet={{ rank: ranks[p] ?? '' }}>
            <Chip color="rgba(255,212,0,0.15)" textColor={colors.gold}>
              🏆 {t(`rankings.periods.${p}`)} · {t('rankings.rank', { n: ranks[p] })}
            </Chip>
          </Pressable>
        ))
      )}
    </View>
  );
}

function PlayerName({ p }: { p: PlayerRef }) {
  const { t } = useTranslation();
  const text = p.deleted ? t('profile.deletedPlayer') : p.isBot ? `🤖 ${p.displayName}` : p.displayName;
  return p.username ? (
    <Txt size={12} style={{ textDecorationLine: 'underline' }} onPress={() => openProfile(p.username)}>
      {text}
    </Txt>
  ) : (
    <Txt size={12}>{text}</Txt>
  );
}

export function MatchRow({ m }: { m: MatchSummary }) {
  const { t, i18n } = useTranslation();
  const color = m.result === 'win' ? colors['uno-green'] : m.result === 'tie' ? colors['uno-blue'] : colors['uno-red'];
  const mine = m.teamScores[m.team];
  const theirs = m.teamScores[m.team === 0 ? 1 : 0];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.25)', padding: 10 }} testID="match-row" dataSet={{ result: m.result }}>
      <View style={{ width: 64, borderRadius: 999, paddingVertical: 2, alignItems: 'center', backgroundColor: color }}>
        <Txt weight="black" size={12}>
          {m.left ? t('profile.left') : t(`profile.${m.result}`)}
        </Txt>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {/* my team's score comes first in reading order: on the left in English, on the right in Arabic */}
          <View style={{ flexDirection: 'row', gap: 2 }} testID="match-score">
            <Txt weight="black" size={14}>
              {mine}
            </Txt>
            <Txt weight="black" size={14}>
              :
            </Txt>
            <Txt weight="black" size={14}>
              {theirs}
            </Txt>
          </View>
          <Txt size={12} color="rgba(255,255,255,0.6)">
            {shortDate(m.endedAt, i18n.language)}
          </Txt>
        </View>
        <Txt size={12} color="rgba(255,255,255,0.8)" numberOfLines={1}>
          {m.partner && (
            <>
              {t('profile.with', { name: '' })}
              <PlayerName p={m.partner} />
              {' · '}
            </>
          )}
          {t('profile.vs', { names: '' })}
          {m.opponents.map((o, i) => (
            <Txt key={i} size={12}>
              {i > 0 && t('profile.nameSep')}
              <PlayerName p={o} />
            </Txt>
          ))}
        </Txt>
      </View>
      {m.xp > 0 && (
        <Txt weight="black" size={12} color={colors.gold}>
          {t('profile.xpGained', { n: ltr(`+${m.xp}`) })}
        </Txt>
      )}
    </View>
  );
}

export function PlayerAvatar({ p, size = 28 }: { p: PlayerRef; size?: number }) {
  return <Avatar name={p.displayName} size={size} avatar={p.isBot ? botAvatar(p.displayName) : p.avatar} userId={p.userId} />;
}
