/**
 * The match HUD in the app, drawn over the 3D table like the web's: seat
 * badges with the turn countdown, bidding, banners, scores, the tie decision,
 * the match end and spectator requests. Same test ids as the web.
 * Seats keep the table's left and right in Arabic too (the table is never mirrored).
 */
import type { DisplayState } from '@l400/client/game';
import { UNO_COLORS } from '@l400/client/table';
import { botAvatar, seatName } from '@l400/client/ui';
import { DEFAULT_CONFIG, type RoundResult, type Seat, screenPosition, teamOf } from '@l400/engine';
import type { RoomSnapshot } from '@l400/shared';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, G } from 'react-native-svg';
import { Avatar, Btn, Modal, Txt } from '../ui/kit';
import { useDir, useWide } from '../ui/layout';
import { Pop, Pulse } from '../ui/motion';
import { colors } from '../ui/theme';

const SEATS = [0, 1, 2, 3] as Seat[];
const TEAM_COLOR = [colors['team-a'], colors['team-b']] as const;

/** Where each badge sits on screen (the web's BADGE_POS; `top` is below the top bar). */
function badgePos(pos: string, wide: boolean, top: number): ViewStyle {
  switch (pos) {
    case 'bottom':
      return { left: 8, bottom: wide ? '36%' : '31%' };
    case 'left':
      return { left: 8, top: '30%' };
    case 'right':
      return { right: 8, top: '30%' };
    default:
      return wide ? { left: '50%', marginLeft: 88, top: top + 56 } : { left: 0, right: 0, top: top + 64, alignItems: 'center' };
  }
}

function Ring({ fraction }: { fraction: number }) {
  const r = 27;
  const c = 2 * Math.PI * r;
  return (
    <Svg style={{ position: 'absolute', left: -3, top: -3 }} width={60} height={60} viewBox="0 0 60 60" pointerEvents="none">
      <Circle cx={30} cy={30} r={r} stroke="rgba(255,255,255,0.15)" strokeWidth={4} fill="none" />
      <G rotation={-90} origin="30, 30">
        <Circle cx={30} cy={30} r={r} stroke={fraction < 0.25 ? '#ff4a52' : '#ffd400'} strokeWidth={4} fill="none" strokeDasharray={`${c}`} strokeDashoffset={c * (1 - fraction)} strokeLinecap="round" />
      </G>
    </Svg>
  );
}

export function SeatBadge({ room, display, seat, timerFraction }: { room: RoomSnapshot; display: DisplayState; seat: Seat; timerFraction: number | null }) {
  const { t } = useTranslation();
  const wide = useWide();
  const insets = useSafeAreaInsets();
  const o = room.seats[seat]?.occupant;
  const pos = screenPosition(display.perspective, seat);
  const name = seatName(room, seat);
  const active = display.turn === seat && (display.phase === 'bidding' || display.phase === 'playing' || display.phase === 'dealing');
  const bid = display.bids[seat];
  const tricks = display.piles[seat] ?? 0;
  const score = display.scores[seat] ?? 0;
  const isMe = display.viewerSeat === seat;
  let status: string | null = null;
  if (o?.kind === 'bot') status = `🤖 ${t('game.status.bot')}`;
  else if (o?.kind === 'human' && o.left) status = t('game.status.left');
  else if (o?.kind === 'human' && o.control === 'bot') status = `🤖 ${t('game.status.botPlaying')}`;
  else if (o?.kind === 'human' && !o.connected) status = t('game.status.disconnected');
  return (
    <View pointerEvents="none" style={[styles.badge, badgePos(pos, wide, insets.top)]} testID={`badge-${pos}`} dataSet={{ seat, bid: bid ?? '', tricks, score }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Pulse active={active} style={{ width: 54, height: 54 }}>
          <Avatar name={name} team={teamOf(seat)} size={48} avatar={o?.kind === 'human' ? o.avatar : o?.kind === 'bot' ? botAvatar(o.name) : null} userId={o?.kind === 'human' ? o.userId : null} />
          {active && timerFraction !== null && <Ring fraction={timerFraction} />}
          {display.dealer === seat && (
            <View style={styles.dealer}>
              <Txt weight="black" size={10} color="#000">
                D
              </Txt>
            </View>
          )}
        </Pulse>
        <View style={styles.badgeInfo}>
          <Txt weight="bold" size={14} numberOfLines={1} style={{ maxWidth: 112 }}>
            {name}
            {isMe && <Txt color={colors.gold}> ★</Txt>}
          </Txt>
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Txt weight="bold" size={12}>
              🎯 {bid ?? '–'}
            </Txt>
            <Txt weight="bold" size={12}>
              🃏 {tricks}
            </Txt>
            <Txt weight="bold" size={12} color={score < 0 ? colors.red : '#bbf7d0'}>
              {score}
            </Txt>
          </View>
          {status && (
            <Txt size={11} color="rgba(255,255,255,0.8)">
              {status}
            </Txt>
          )}
        </View>
      </View>
    </View>
  );
}

export function BiddingPanel({ display, onBid, minBid = 2, maxBid = 11 }: { display: DisplayState; onBid: (n: number) => void; minBid?: number; maxBid?: number }) {
  const { t } = useTranslation();
  const dir = useDir();
  const total = display.bids.reduce<number>((a, b) => a + (b ?? 0), 0);
  const bids = Array.from({ length: maxBid - minBid + 1 }, (_, i) => minBid + i);
  return (
    <View style={styles.bidWrap} pointerEvents="box-none">
      <Pop style={[styles.panel, { width: '92%', maxWidth: 416, direction: dir }]} testID="bidding-panel">
        <Txt weight="black" size={18} style={{ textAlign: 'center' }}>
          {t('game.bidTitle')}
        </Txt>
        <Txt size={14} color={colors.muted} style={{ textAlign: 'center', marginBottom: 12 }}>
          {t('game.bidTotal', { total, min: DEFAULT_CONFIG.minTotalBids })}
        </Txt>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, direction: 'ltr' }}>
          {bids.map((n) => (
            <Btn key={n} variant="primary" label={String(n)} onPress={() => onBid(n)} style={{ width: '18%', flexGrow: 1, paddingHorizontal: 0, paddingVertical: 8 }} textStyle={{ fontSize: 18 }} testID={`bid-${n}`} />
          ))}
        </View>
      </Pop>
    </View>
  );
}

function Cell({ children, flex = 1, start = false, color, bold = false }: { children: React.ReactNode; flex?: number; start?: boolean; color?: string; bold?: boolean }) {
  return (
    <Txt size={13} weight={bold ? 'black' : 'regular'} color={color} numberOfLines={1} style={{ flex, textAlign: start ? 'auto' : 'center' }}>
      {children}
    </Txt>
  );
}

function ScoreTable({ room, round, scores }: { room: RoomSnapshot; round: RoundResult | null; scores: number[] }) {
  const { t } = useTranslation();
  return (
    <View>
      <View style={styles.tr}>
        <Cell flex={2.4} start>
          {' '}
        </Cell>
        {round && <Cell color={colors.muted}>{t('game.bid')}</Cell>}
        {round && <Cell color={colors.muted}>{t('game.tricks')}</Cell>}
        {round && (
          <Cell flex={1.6} color={colors.muted}>
            ±
          </Cell>
        )}
        <Cell color={colors.muted}>{t('game.scores')}</Cell>
      </View>
      {SEATS.map((s) => (
        <View key={s} style={[styles.tr, styles.trLine]}>
          <Cell flex={2.4} start bold>
            <Txt color={TEAM_COLOR[teamOf(s)]}>●</Txt> {seatName(room, s)}
          </Cell>
          {round && <Cell>{round.bids[s]}</Cell>}
          {round && <Cell>{round.tricksWon[s]}</Cell>}
          {round && (
            <Cell flex={1.6} color={round.broken[s] ? colors.red : colors.green}>
              {round.roundScores[s]! > 0 ? '+' : ''}
              {round.roundScores[s]} {round.broken[s] ? `(${t('game.broken')})` : '✔'}
            </Cell>
          )}
          <Cell bold>{scores[s]}</Cell>
        </View>
      ))}
      <View style={[styles.tr, styles.trLine, { borderTopColor: 'rgba(255,255,255,0.2)' }]}>
        <Cell flex={2.4} start bold>
          {t('game.teamTotal')}
        </Cell>
        <Cell flex={round ? 5.6 : 1} bold>
          <Txt weight="black" color={colors['team-a']}>
            {(scores[0] ?? 0) + (scores[2] ?? 0)}
          </Txt>
          {' · '}
          <Txt weight="black" color={colors['team-b']}>
            {(scores[1] ?? 0) + (scores[3] ?? 0)}
          </Txt>
        </Cell>
      </View>
    </View>
  );
}

export function RoundOverlay({ room, round }: { room: RoomSnapshot; round: RoundResult }) {
  const { t } = useTranslation();
  const dir = useDir();
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.center, { zIndex: 30 }]} testID="round-overlay">
      <Pop style={[styles.panel, { width: '100%', maxWidth: 448, direction: dir }]}>
        <Txt weight="black" size={20} style={{ textAlign: 'center', marginBottom: 8 }}>
          {round.decisive ? t('game.decisive') : t('game.roundOver', { n: round.number })}
        </Txt>
        <ScoreTable room={room} round={round} scores={round.scoresAfter} />
      </Pop>
    </View>
  );
}

export function ScoreboardModal({ room, display, onClose }: { room: RoomSnapshot; display: DisplayState; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Modal title={t('game.scores')} onClose={onClose} testID="scoreboard">
      <ScoreTable room={room} round={null} scores={display.scores} />
      {display.history.length > 0 && (
        <View style={{ marginTop: 16 }}>
          <View style={styles.tr}>
            <Cell flex={0.6} color={colors.muted}>
              #
            </Cell>
            {SEATS.map((s) => (
              <Cell key={s} color={colors.muted}>
                {seatName(room, s)}
              </Cell>
            ))}
          </View>
          {display.history.map((h) => (
            <View key={h.number} style={[styles.tr, styles.trLine]}>
              <Cell flex={0.6}>{h.decisive ? '⚡' : h.number}</Cell>
              {SEATS.map((s) => (
                <Cell key={s} color={h.broken[s] ? colors.red : colors.green}>
                  {h.roundScores[s]! > 0 ? '+' : ''}
                  {h.roundScores[s]}
                </Cell>
              ))}
            </View>
          ))}
        </View>
      )}
    </Modal>
  );
}

export function TieDecision({ isOwner, seconds, onDecide }: { isOwner: boolean; seconds: number | null; onDecide: (d: 'decisive' | 'tie') => void }) {
  const { t } = useTranslation();
  const dir = useDir();
  return (
    <View style={[StyleSheet.absoluteFill, styles.center, styles.dim, { zIndex: 40 }]} testID="tie-decision">
      <Pop style={[styles.panel, { width: '100%', maxWidth: 384, direction: dir, gap: 12 }]}>
        <Txt weight="black" size={20} style={{ textAlign: 'center' }}>
          {t('game.tieTitle')}
        </Txt>
        {isOwner ? (
          <>
            <Txt style={{ textAlign: 'center' }}>{t('game.tieQuestion')}</Txt>
            <Btn variant="primary" label={`⚡ ${t('game.playDecisive')}`} onPress={() => onDecide('decisive')} testID="decide-decisive" />
            <Btn label={`🤝 ${t('game.endTie')}`} onPress={() => onDecide('tie')} testID="decide-tie" />
          </>
        ) : (
          <Txt style={{ textAlign: 'center' }}>{t('game.ownerDeciding')}</Txt>
        )}
        {seconds !== null && (
          <Txt size={14} color={colors.muted} style={{ textAlign: 'center' }}>
            {t('game.autoDecisive', { s: Math.ceil(seconds) })}
          </Txt>
        )}
      </Pop>
    </View>
  );
}

export function MatchEnd({ room, display, onHome }: { room: RoomSnapshot; display: DisplayState; onHome: () => void }) {
  const { t } = useTranslation();
  const dir = useDir();
  const r = display.result;
  if (!r) return null;
  let title = t('game.tie');
  // my result (a spectator has none) — also read by the end-to-end tests
  const mine = display.viewerSeat === null ? 'watch' : r.outcome !== 'win' ? 'tie' : teamOf(display.viewerSeat) === r.winningTeam ? 'win' : 'loss';
  if (r.outcome === 'win') {
    if (display.viewerSeat === null) title = t('game.teamWins', { n: r.winningTeam + 1 });
    else title = mine === 'win' ? t('game.youWin') : t('game.youLose');
  }
  return (
    <View style={[StyleSheet.absoluteFill, styles.center, styles.dim, { zIndex: 40 }]} testID="match-end" dataSet={{ outcome: mine }}>
      <Pop style={[styles.panel, { width: '100%', maxWidth: 448, direction: dir }]}>
        <Txt size={13} color={colors.muted} style={{ textAlign: 'center', letterSpacing: 2 }}>
          {t('game.matchOver')}
        </Txt>
        <Txt weight="black" size={28} color={colors.gold} style={{ textAlign: 'center', marginVertical: 8 }}>
          {title}
        </Txt>
        <ScoreTable room={room} round={null} scores={display.scores} />
        <Btn variant="primary" label={t('game.backHome')} onPress={onHome} style={{ marginTop: 16 }} testID="back-home" />
      </Pop>
    </View>
  );
}

export function SpectatorRequests({ room, onDecide }: { room: RoomSnapshot; onDecide: (userId: string, approve: boolean) => void }) {
  const { t } = useTranslation();
  const dir = useDir();
  const insets = useSafeAreaInsets();
  if (!room.you.isOwner || room.pendingSpectators.length === 0) return null;
  return (
    <View style={{ position: 'absolute', right: 8, top: insets.top + 112, width: 256, maxWidth: '70%', gap: 8, zIndex: 30 }} testID="spectator-requests">
      {room.pendingSpectators.map((p) => (
        <Pop key={p.userId} style={[styles.panel, { padding: 12, direction: dir, gap: 8 }]}>
          <Txt weight="bold" size={14}>
            👁 {t('game.wantsToWatch', { name: p.displayName })}
          </Txt>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn small variant="primary" label={t('game.approve')} onPress={() => onDecide(p.userId, true)} style={{ flex: 1 }} testID={`approve-${p.userId}`} />
            <Btn small label={t('game.deny')} onPress={() => onDecide(p.userId, false)} style={{ flex: 1 }} testID={`deny-${p.userId}`} />
          </View>
        </Pop>
      ))}
    </View>
  );
}

/** D19: faces are pure UNO style, so the meaning is explained here. */
export function LegendModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const swatch = (c: string, label: string) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: c }} />
      <Txt style={{ flexShrink: 1 }}>{label}</Txt>
    </View>
  );
  return (
    <Modal title={t('legend.title')} onClose={onClose} testID="legend">
      <View style={{ gap: 4 }}>
        <Txt weight="bold" color={colors.gold}>
          {t('legend.colors')}
        </Txt>
        {swatch(UNO_COLORS.red, t('legend.red'))}
        {swatch(UNO_COLORS.blue, t('legend.blue'))}
        {swatch(UNO_COLORS.yellow, t('legend.yellow'))}
        {swatch(UNO_COLORS.green, t('legend.green'))}
        <Txt weight="bold" color={colors.gold} style={{ marginTop: 12 }}>
          {t('legend.ranks')}
        </Txt>
        <Txt>{t('legend.one')}</Txt>
        <Txt>{t('legend.skip')}</Txt>
        <Txt>{t('legend.draw2')}</Txt>
        <Txt>{t('legend.reverse')}</Txt>
        <Txt>{t('legend.zero')}</Txt>
        <Txt size={14} color={colors.muted} style={{ marginTop: 12 }}>
          {t('legend.order')}
        </Txt>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  badge: { position: 'absolute', zIndex: 10 },
  badgeInfo: { backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 12, paddingHorizontal: 8, paddingVertical: 4 },
  dealer: { position: 'absolute', right: -2, bottom: -2, backgroundColor: colors.gold, borderRadius: 999, paddingHorizontal: 4 },
  panel: { backgroundColor: 'rgba(26,18,48,0.95)', borderWidth: 1, borderColor: colors.panelBorder, borderRadius: 20, padding: 16 },
  bidWrap: { position: 'absolute', left: 0, right: 0, bottom: '36%', alignItems: 'center', zIndex: 20 },
  center: { alignItems: 'center', justifyContent: 'center', padding: 16 },
  dim: { backgroundColor: 'rgba(0,0,0,0.5)' },
  tr: { flexDirection: 'row', alignItems: 'center', paddingVertical: 4, gap: 4 },
  trLine: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.1)' },
});
