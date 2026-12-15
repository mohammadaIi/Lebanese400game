/**
 * The match in the app: the shared 3D table (expo-gl on phones, D45) with the
 * HUD on top. Same rules, timers and test ids as the web's game screen; the
 * screen stays on, and Android's back button opens the Leave dialog (D47).
 */
import { type GameDriver, useGameController } from '@l400/client/game';
import { useApp } from '@l400/client/net';
import { TableCanvas } from '@l400/client/table';
import type { Seat } from '@l400/engine';
import type { RoomSnapshot } from '@l400/shared';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BackHandler, Platform, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { BiddingPanel, LegendModal, MatchEnd, RoundOverlay, ScoreboardModal, SeatBadge, SpectatorRequests, TieDecision } from '../game/hud';
import { StickerLayer, StickerTray } from '../game/stickers';
import { goHome } from '../nav';
import { sound } from '../sound';
import { Btn, Modal, Txt } from '../ui/kit';
import { useWide } from '../ui/layout';
import { Pop, Pulse } from '../ui/motion';
import { SettingsButton } from '../ui/settings';
import { InviteFriendsButton } from '../ui/social';
import { colors } from '../ui/theme';

const KEEP_AWAKE = 'l400-match';

export function Game({ room, driver }: { room: RoomSnapshot; driver: GameDriver }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const quality = useApp((s) => s.settings.quality);
  const [modal, setModal] = useState<'scores' | 'legend' | 'leave' | 'restart' | null>(null);
  const g = useGameController(room, driver, { playSound: (cue) => sound.play(cue) });
  const { display, game, left, timerFraction, mySeat, spectator, delaySec, idle, myTurn, canBid, canDeal, playable, selected, turnName, selectedName, otherActive, canRestart, restarting } = g;
  const [teamA, teamB] = g.teamScores;

  // the screen stays on during a match (D47)
  useEffect(() => {
    if (Platform.OS === 'web') return;
    void activateKeepAwakeAsync(KEEP_AWAKE).catch(() => {});
    return () => void deactivateKeepAwake(KEEP_AWAKE).catch(() => {});
  }, []);

  // Android's back button: open the Leave dialog, or close the open one (D6, D47)
  useEffect(() => {
    if (Platform.OS !== 'android') return; // the only platform with a back button
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setModal((m) => (m === null ? 'leave' : null));
      return true;
    });
    return () => sub.remove();
  }, []);

  async function leave(newOwnerUserId?: string) {
    await g.leave(newOwnerUserId);
    setModal(null);
    goHome();
  }

  async function restart() {
    await g.restart();
    setModal(null);
  }

  const top = insets.top;
  const showTurnLine = (display.phase === 'playing' || display.phase === 'bidding') && !spectator && idle;

  return (
    <View
      style={styles.root}
      testID="game"
      dataSet={{ phase: display.phase, seq: display.seq, busy: display.busy ? '1' : '0', myturn: myTurn ? '1' : '0', playable: playable ? [...playable].join(',') : '', candeal: canDeal ? '1' : '0' }}
    >
      <View style={StyleSheet.absoluteFill}>
        <TableCanvas display={display} quality={quality} selected={selected} playable={playable} canDeal={canDeal} onCardTap={g.onCardTap} onCardSwipe={g.onCardSwipe} onDeckTap={g.deal} />
      </View>

      {/* the HUD keeps the table's left and right in every language */}
      <View style={[StyleSheet.absoluteFill, { direction: 'ltr' }]} pointerEvents="box-none">
        {([0, 1, 2, 3] as Seat[]).map((s) => (
          <SeatBadge key={s} room={room} display={display} seat={s} timerFraction={display.turn === s ? timerFraction : null} />
        ))}

        {/* top bar */}
        <View style={[styles.topBar, { paddingTop: top + 8, paddingLeft: insets.left + 8, paddingRight: insets.right + 8 }]} pointerEvents="box-none">
          <Svg style={StyleSheet.absoluteFill} pointerEvents="none" preserveAspectRatio="none" viewBox="0 0 10 10">
            <Defs>
              <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor="#000" stopOpacity={0.6} />
                <Stop offset="1" stopColor="#000" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="10" height="10" fill="url(#fade)" />
          </Svg>
          <View style={styles.group}>
            <Btn small label="🚪" onPress={() => setModal('leave')} accessibilityLabel={t('common.leave')} testID="leave" />
            {canRestart && <Btn small label="🔄" onPress={() => setModal('restart')} accessibilityLabel={t('game.restart')} testID="restart" />}
            <InviteFriendsButton room={room} compact />
          </View>
          <View style={styles.scorePill} testID="score-pill" dataSet={{ round: display.roundNumber, decisive: display.decisive ? '1' : '0', a: teamA, b: teamB }}>
            <Txt weight="bold" size={13} color="rgba(255,255,255,0.8)" numberOfLines={1} style={{ flexShrink: 1 }}>
              {display.decisive ? `⚡ ${t('game.decisive')}` : t('game.round', { n: display.roundNumber })}
            </Txt>
            <Txt weight="black" size={14} color={colors['team-a']}>
              {teamA}
            </Txt>
            <Txt size={14} color="rgba(255,255,255,0.5)">
              :
            </Txt>
            <Txt weight="black" size={14} color={colors['team-b']}>
              {teamB}
            </Txt>
          </View>
          <View style={styles.group}>
            <Btn small label="📊" onPress={() => setModal('scores')} accessibilityLabel={t('game.scores')} testID="open-scores" />
            <Btn small label="❓" onPress={() => setModal('legend')} accessibilityLabel={t('common.help')} testID="open-legend" />
            <SettingsButton />
          </View>
        </View>

        {spectator && (
          <View style={[styles.chip, { left: 8, top: top + 64, backgroundColor: 'rgba(21,97,201,0.8)' }]} testID="spectating">
            <Txt weight="bold" size={13}>
              👁 {t('game.spectating')} · {t('game.delayed', { s: delaySec })}
            </Txt>
          </View>
        )}
        {spectator && !game && (
          <View style={[styles.centerRow, { top: '42%' }]} pointerEvents="none" testID="spectator-wait">
            <View style={styles.message}>
              <Txt weight="bold" style={{ textAlign: 'center' }}>
                {t('game.spectatorWait', { s: delaySec })}
              </Txt>
            </View>
          </View>
        )}
        {room.paused && (
          <View style={[styles.centerRow, { top: top + 96 }]} pointerEvents="none">
            <View style={[styles.chip, { position: 'relative', backgroundColor: 'rgba(224,38,47,0.8)' }]}>
              <Txt weight="bold" size={13}>
                {t('game.paused')}
              </Txt>
            </View>
          </View>
        )}

        {/* centre messages */}
        <View style={[styles.centerRow, { top: '38%', gap: 8, zIndex: 20 }]} pointerEvents="none">
          {display.banner && (
            <Pop key={display.banner.id} style={styles.message} testID="banner">
              <Txt weight="black" size={18} style={{ textAlign: 'center' }}>
                {t(display.banner.key, display.banner.params ?? {})}
              </Txt>
            </Pop>
          )}
          {display.trickWinner !== null && (
            <Pop style={[styles.chip, { position: 'relative', backgroundColor: colors.gold }]}>
              <Txt weight="black" color="#000">
                {t('game.trickTo', { name: g.nameOf(display.trickWinner) })}
              </Txt>
            </Pop>
          )}
          {display.phase === 'dealing' && !display.dealing && (
            <View style={[styles.chip, { position: 'relative', backgroundColor: 'rgba(0,0,0,0.6)' }]} testID="deal-hint">
              <Txt weight="bold">{canDeal ? `👆 ${t('game.tapDeck')}` : t('game.dealing', { name: g.nameOf(display.dealer) })}</Txt>
            </View>
          )}
        </View>

        {/* my turn / waiting line just above my hand */}
        {showTurnLine && (
          <View style={[styles.centerRow, { bottom: wide ? '33%' : '24%', zIndex: 20 }]} pointerEvents="none">
            <Pulse active={myTurn} style={[styles.chip, { position: 'relative', backgroundColor: myTurn ? colors.gold : 'rgba(0,0,0,0.5)', maxWidth: '94%' }]} testID="turn-line">
              <Txt weight="bold" size={13} color={myTurn ? '#000' : '#fff'} style={{ textAlign: 'center' }}>
                {myTurn
                  ? `${t('game.yourTurn')}${left ? ` · ${Math.ceil(left.left)}s` : ''}${display.phase === 'playing' ? ` — ${selectedName ?? t('game.tapToPlay')}` : ''}`
                  : t('game.waitingFor', { name: turnName })}
              </Txt>
            </Pulse>
          </View>
        )}

        <StickerLayer perspective={display.perspective} />
        {!spectator && mySeat !== null && <StickerTray onSend={g.sendSticker} />}

        {canBid && <BiddingPanel display={display} onBid={g.bid} />}
        {display.roundOverlay && <RoundOverlay room={room} round={display.roundOverlay} />}
        {display.phase === 'awaitingTieDecision' && idle && <TieDecision isOwner={room.you.isOwner} seconds={left?.left ?? null} onDecide={g.decideTie} />}
        {display.phase === 'matchEnd' && idle && (
          <MatchEnd
            room={room}
            display={display}
            onHome={() => {
              g.resetRoom();
              goHome();
            }}
          />
        )}
        <SpectatorRequests room={room} onDecide={g.decideSpectator} />
      </View>

      {modal === 'scores' && <ScoreboardModal room={room} display={display} onClose={() => setModal(null)} />}
      {modal === 'legend' && <LegendModal onClose={() => setModal(null)} />}
      {modal === 'restart' && (
        <Modal title={t('game.restart')} onClose={() => setModal(null)} testID="restart-dialog">
          <Txt style={{ marginBottom: 16 }}>{t('game.restartQuestion')}</Txt>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Btn variant="red" label={t('game.confirm')} disabled={restarting} onPress={() => void restart()} style={{ flex: 1 }} testID="confirm-restart" />
            <Btn label={t('common.cancel')} onPress={() => setModal(null)} style={{ flex: 1 }} testID="cancel-restart" />
          </View>
        </Modal>
      )}
      {modal === 'leave' && (
        <Modal title={t('game.leaveTitle')} onClose={() => setModal(null)} testID="leave-dialog">
          {!spectator && display.phase !== 'matchEnd' && <Txt style={{ marginBottom: 12 }}>{t('game.leaveFinal')}</Txt>}
          {!spectator && room.you.isOwner && otherActive.length > 0 && display.phase !== 'matchEnd' ? (
            <View style={{ gap: 8 }}>
              <Txt weight="bold">{t('game.chooseOwner')}</Txt>
              {otherActive.map((s) =>
                s.occupant.kind === 'human' ? <Btn key={s.seat} label={`👑 ${s.occupant.displayName}`} onPress={() => void leave(s.occupant.kind === 'human' ? s.occupant.userId : undefined)} /> : null,
              )}
            </View>
          ) : (
            <Btn variant="red" label={t('common.leave')} onPress={() => void leave()} testID="confirm-leave" />
          )}
        </Modal>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors['night-900'], overflow: 'hidden' },
  topBar: { position: 'absolute', left: 0, right: 0, top: 0, paddingBottom: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, zIndex: 20 },
  group: { flexDirection: 'row', gap: 4, flexShrink: 0 },
  scorePill: { flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0, flexShrink: 1, backgroundColor: 'rgba(0,0,0,0.4)', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 },
  chip: { position: 'absolute', borderRadius: 999, paddingHorizontal: 16, paddingVertical: 4, zIndex: 20 },
  centerRow: { position: 'absolute', left: 0, right: 0, alignItems: 'center', paddingHorizontal: 16 },
  message: { backgroundColor: 'rgba(0,0,0,0.7)', borderRadius: 16, paddingHorizontal: 20, paddingVertical: 8, maxWidth: 480 },
});
