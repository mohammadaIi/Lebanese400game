/**
 * Rankings in the app (D38), as on the web: ranked wins this week, this month
 * or all time; everyone, or my friends and me. Only accounts are listed;
 * guests can look. A player can hide from every board (D42). Plus the home card.
 */
import { client, isGuest, useApp } from '@l400/client/net';
import { MEDAL, useBoard } from '@l400/client/ui';
import { type LeaderboardRow, RANK_PERIODS, RANK_SCOPES, type RankPeriod, type RankScope } from '@l400/shared';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { accountsEnabled } from '../net/auth';
import { goBack } from '../nav';
import { Avatar, Btn, Header, LinkText, Panel, Screen, Skeleton, Tabs, Txt } from '../ui/kit';
import { OpenSettingsButton, SettingsButton } from '../ui/settings';
import { Bell, openProfile } from '../ui/social';
import { colors } from '../ui/theme';

/** One row: rank (a medal for the top 3), picture, name and level, wins and games. */
export function RankRow({ r, me, compact = false }: { r: LeaderboardRow; me: boolean; compact?: boolean }) {
  const { t } = useTranslation();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        borderRadius: 16,
        paddingHorizontal: 8,
        paddingVertical: 6,
        backgroundColor: me ? 'rgba(255,212,0,0.15)' : 'rgba(255,255,255,0.04)',
        borderWidth: me ? 1 : 0,
        borderColor: 'rgba(255,212,0,0.6)',
      }}
      testID="rank-row"
      dataSet={{ rank: r.rank, username: r.user.username ?? '', me: me ? '1' : '0' }}
    >
      <Txt weight="black" size={18} style={{ width: 32, textAlign: 'center', writingDirection: 'ltr' }}>
        {MEDAL[r.rank - 1] ?? r.rank}
      </Txt>
      <Avatar name={r.user.displayName} avatar={r.user.avatar} userId={r.user.id} size={compact ? 32 : 40} />
      <Pressable style={{ flex: 1, minWidth: 0 }} onPress={() => openProfile(r.user.username)} disabled={!r.user.username} accessibilityRole={r.user.username ? 'link' : undefined}>
        <Txt weight="bold" numberOfLines={1}>
          {r.user.displayName}
        </Txt>
        {!compact && (
          <Txt size={12} color={colors.muted}>
            {t('profile.level', { n: r.user.level })}
          </Txt>
        )}
      </Pressable>
      <Txt weight="black" size={18} style={{ width: 48, textAlign: 'center', writingDirection: 'ltr' }} testID="rank-wins">
        {r.wins}
      </Txt>
      {!compact && (
        <Txt size={14} color={colors.muted} style={{ width: 48, textAlign: 'center', writingDirection: 'ltr' }} testID="rank-games">
          {r.games}
        </Txt>
      )}
    </View>
  );
}

export function Rankings() {
  const { t } = useTranslation();
  const session = useApp((s) => s.session);
  const guest = isGuest(session);
  const params = useLocalSearchParams<{ period?: string; scope?: string }>();
  const period: RankPeriod = RANK_PERIODS.find((p) => p === params.period) ?? 'week';
  const scope: RankScope = !guest && params.scope === 'friends' ? 'friends' : 'all';
  const [attempt, setAttempt] = useState(0);
  const board = useBoard(period, scope, attempt);

  useEffect(() => {
    client.connect(); // notifications keep arriving on this page
  }, []);

  function choose(next: { period?: RankPeriod; scope?: RankScope }) {
    router.setParams({ period: next.period ?? period, scope: next.scope ?? scope });
  }

  const loaded = board !== null && board !== 'failed' ? board : null;
  const meId = loaded?.me?.user.id;
  // D38: my row is pinned below the top 100 when I'm not among them
  const pinned = loaded?.me && !loaded.rows.some((r) => r.user.id === meId) ? loaded.me : null;

  return (
    <Screen scroll testID="rankings-page">
      <View style={{ width: '100%', maxWidth: 768, alignSelf: 'center', gap: 12 }}>
        <Header
          title={`🏆 ${t('rankings.title')}`}
          onBack={goBack}
          backTestID="rankings-back"
          right={
            <>
              {session && <Bell />}
              <SettingsButton />
            </>
          }
        />

        <Tabs tabs={RANK_PERIODS} value={period} onChange={(p) => choose({ period: p })} label={(p) => t(`rankings.periods.${p}`)} testID={(p) => `period-${p}`} />

        {guest ? (
          <Panel style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderColor: 'rgba(255,212,0,0.6)' }} testID="rankings-guest">
            <Txt weight="bold" size={14} style={{ flexShrink: 1 }}>
              {t('rankings.guest')}
            </Txt>
            {accountsEnabled && <Btn small variant="primary" label={t('auth.signUp')} onPress={() => router.push('/account')} />}
          </Panel>
        ) : (
          <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8 }} accessibilityRole="radiogroup">
            {RANK_SCOPES.map((s) => (
              <Pressable
                key={s}
                accessibilityRole="radio"
                accessibilityState={{ checked: scope === s }}
                onPress={() => choose({ scope: s })}
                style={{ borderRadius: 999, paddingHorizontal: 16, paddingVertical: 6, backgroundColor: scope === s ? '#fff' : 'rgba(255,255,255,0.1)' }}
                testID={`scope-${s}`}
                dataSet={{ checked: scope === s }}
              >
                <Txt weight="bold" size={14} color={scope === s ? '#000' : colors.text}>
                  {s === 'all' ? '🌍' : '👥'} {t(`rankings.scopes.${s}`)}
                </Txt>
              </Pressable>
            ))}
          </View>
        )}

        {loaded?.hidden && (
          <Panel style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderColor: 'rgba(255,212,0,0.6)' }} testID="rankings-hidden">
            <View style={{ flexShrink: 1 }}>
              <Txt weight="bold" size={14}>
                🙈 {t('rankings.hidden')}
              </Txt>
              <Txt size={12} color={colors.muted}>
                {t('rankings.hiddenHint')}
              </Txt>
            </View>
            <OpenSettingsButton tab="privacy" />
          </Panel>
        )}

        <Panel style={{ padding: 8, gap: 6 }} testID="leaderboard" dataSet={{ period, scope, loaded: loaded ? '1' : '0' }}>
          {board === 'failed' ? (
            <View style={{ alignItems: 'center', gap: 12, padding: 16 }}>
              <Txt>{t('rankings.loadFailed')}</Txt>
              <Btn label={t('rankings.retry')} onPress={() => setAttempt((n) => n + 1)} />
            </View>
          ) : !loaded ? (
            <Skeleton rows={4} />
          ) : loaded.rows.length === 0 ? (
            <View style={{ alignItems: 'center', gap: 8, padding: 20 }} testID="leaderboard-empty">
              <Txt size={36}>🏆</Txt>
              <Txt color="rgba(255,255,255,0.8)" style={{ textAlign: 'center' }}>
                {t(scope === 'friends' ? 'rankings.emptyFriends' : 'rankings.empty')}
              </Txt>
            </View>
          ) : (
            <>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, opacity: 0.6 }}>
                <Txt weight="bold" size={11} style={{ width: 32, textAlign: 'center' }}>
                  #
                </Txt>
                <Txt weight="bold" size={11} style={{ flex: 1, paddingStart: 50 }}>
                  {t('rankings.player')}
                </Txt>
                <Txt weight="bold" size={11} style={{ width: 48, textAlign: 'center' }}>
                  {t('rankings.wins')}
                </Txt>
                <Txt weight="bold" size={11} style={{ width: 48, textAlign: 'center' }}>
                  {t('rankings.games')}
                </Txt>
              </View>
              {loaded.rows.map((r) => (
                <RankRow key={r.user.id} r={r} me={r.user.id === meId} />
              ))}
              {pinned && (
                <>
                  <Txt color="rgba(255,255,255,0.5)" style={{ textAlign: 'center' }}>
                    ⋮
                  </Txt>
                  <RankRow r={pinned} me />
                </>
              )}
            </>
          )}
        </Panel>

        {loaded && !loaded.me && !guest && !loaded.hidden && loaded.rows.length > 0 && (
          <Txt size={14} color="rgba(255,255,255,0.8)" style={{ textAlign: 'center' }} testID="not-ranked">
            {t('rankings.notRankedHint')}
          </Txt>
        )}
        <Txt size={12} color="rgba(255,255,255,0.6)" style={{ textAlign: 'center' }}>
          {t('rankings.hint')}
        </Txt>
      </View>
    </Screen>
  );
}

/** Home card (brief §12.1): my rank this week and the top 3. */
export function RankingCard() {
  const { t } = useTranslation();
  const guest = useApp((s) => isGuest(s.session));
  const board = useBoard('week', 'all');
  const loaded = board !== null && board !== 'failed' ? board : null;
  const me = loaded?.me ?? null;
  return (
    <Panel style={{ gap: 10 }} testID="ranking-card">
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Txt weight="black" style={{ flexShrink: 1 }}>
          🏆 {t('rankings.title')} · {t('rankings.periods.week')}
        </Txt>
        <LinkText label={t('rankings.see')} onPress={() => router.push('/rankings')} testID="rankings-link" />
      </View>
      {loaded && (
        <View
          style={{ borderRadius: 16, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: me ? 'rgba(255,212,0,0.15)' : 'rgba(255,255,255,0.05)' }}
          testID="my-rank"
          dataSet={{ rank: me?.rank ?? '', hidden: loaded.hidden ? '1' : '0' }}
        >
          <Txt weight="bold" size={14} color={me ? colors.gold : 'rgba(255,255,255,0.8)'}>
            {me
              ? t('rankings.myRank', { rank: t('rankings.rank', { n: me.rank }) })
              : guest
                ? t('rankings.guest')
                : loaded.hidden
                  ? `🙈 ${t('rankings.hidden')}`
                  : t('rankings.notRankedHint')}
          </Txt>
        </View>
      )}
      {loaded && loaded.rows.length > 0 && (
        <View style={{ gap: 6 }}>
          {loaded.rows.slice(0, 3).map((r) => (
            <RankRow key={r.user.id} r={r} me={r.user.id === me?.user.id} compact />
          ))}
        </View>
      )}
    </Panel>
  );
}
