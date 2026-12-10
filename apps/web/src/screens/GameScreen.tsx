import { type CardId, getCard, type Seat } from '@l400/engine';
import type { RoomSnapshot } from '@l400/shared';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { SettingsButton } from '../App';
import { sound } from '../audio/SoundEngine';
import type { GameDriver } from '../game/driver';
import { BiddingPanel, MatchEnd, RoundOverlay, ScoreboardModal, SeatBadge, SpectatorRequests, secondsLeft, seatName, TieDecision, useClockOffset, useNow } from '../hud/hud';
import { InviteFriendsButton } from '../hud/social';
import { StickerLayer, StickerTray } from '../hud/stickers';
import { errorText, LegendModal, Modal } from '../hud/ui';
import { client, RequestError } from '../net/client';
import { toast, useApp } from '../net/store';
import { TableCanvas } from '../table/TableCanvas';
import { useAct } from './Lobby';

export function GameScreen({ room, driver }: { room: RoomSnapshot; driver: GameDriver }) {
  const { t, i18n } = useTranslation();
  const nav = useNavigate();
  const act = useAct();
  const display = useSyncExternalStore(driver.subscribe, driver.getState);
  const game = useApp((s) => s.game);
  const quality = useApp((s) => s.settings.quality);
  const offset = useClockOffset();
  const now = useNow();
  const [selected, setSelected] = useState<CardId | null>(null);
  const [pending, setPending] = useState(false);
  const [modal, setModal] = useState<'scores' | 'legend' | 'leave' | 'restart' | null>(null);
  const [restarting, setRestarting] = useState(false);
  const mySeat = display.viewerSeat;
  const spectator = room.you.role === 'spectator';
  const delaySec = Math.round((room.spectatorDelayMs ?? 0) / 1000);
  const idle = !display.busy;

  const timer = game?.timer ?? null;
  const left = secondsLeft(timer, now, offset);
  const timerFraction = left ? left.left / Math.max(1, left.total) : null;
  const myTurn = mySeat !== null && display.turn === mySeat && idle;
  const canPlay = myTurn && display.phase === 'playing' && !pending;
  const canBid = myTurn && display.phase === 'bidding' && !pending;
  const canDeal = mySeat !== null && display.phase === 'dealing' && display.dealer === mySeat && idle && !pending;
  const playable = useMemo(() => (canPlay && game ? new Set(game.view.legalCards) : null), [canPlay, game]);

  // countdown ticks in the last 5 seconds of my turn
  const lastTick = useRef<number | null>(null);
  useEffect(() => {
    if (!left || !(myTurn || canDeal)) {
      lastTick.current = null;
      return;
    }
    const s = Math.ceil(left.left);
    if (s <= 5 && s > 0 && s !== lastTick.current) {
      lastTick.current = s;
      sound.play('tick');
    }
  }, [left, myTurn, canDeal]);

  useEffect(() => {
    if (!canPlay) setSelected(null);
  }, [canPlay]);

  async function send(action: Parameters<typeof client.act>[0]) {
    setPending(true);
    try {
      await client.act(action);
    } catch (err) {
      const code = err instanceof RequestError ? err.error.code : undefined;
      if (code !== 'STALE_SEQ') toast(errorText(t, code), 'error');
    } finally {
      setPending(false);
    }
  }

  function play(id: CardId) {
    setSelected(null);
    void send({ type: 'play', cardId: id });
  }

  /** Swipe to play (owner, 2026-12-01): same checks as a tap; true when the move was sent. */
  function onCardSwipe(id: CardId): boolean {
    if (!playable) return false; // not my turn — the card slides back
    if (!playable.has(id)) {
      toast(t('errors.MUST_FOLLOW_SUIT'));
      return false;
    }
    play(id);
    return true;
  }

  function onCardTap(id: CardId) {
    if (!playable) return;
    if (!playable.has(id)) {
      toast(t('errors.MUST_FOLLOW_SUIT'));
      return;
    }
    if (selected === id) play(id);
    else {
      setSelected(id);
      sound.play('click');
    }
  }

  const otherActive = room.seats.filter((s) => s.occupant.kind === 'human' && !s.occupant.left && s.occupant.userId !== room.you.userId);
  async function leave(newOwnerUserId?: string) {
    if (spectator) await act('spectate:leave');
    else await act('room:leave', newOwnerUserId ? { newOwnerUserId } : {});
    client.resetRoom();
    nav('/');
  }

  // D28 — only the room owner, only while the match is on (the server checks this too)
  const canRestart = room.you.isOwner && !spectator && room.status === 'playing' && display.phase !== 'matchEnd';
  async function restart() {
    setRestarting(true);
    await act('game:restart');
    setRestarting(false);
    setModal(null);
  }

  const turnName = display.turn !== null ? seatName(room, display.turn) : '';
  const selectedName = selected ? getCard(selected).displayName[i18n.language === 'ar' ? 'ar' : 'en'] : null;
  const teamA = (display.scores[0] ?? 0) + (display.scores[2] ?? 0);
  const teamB = (display.scores[1] ?? 0) + (display.scores[3] ?? 0);

  return (
    <main className="fixed inset-0 overflow-hidden select-none" data-testid="game" data-phase={display.phase} data-seq={display.seq} data-busy={display.busy ? '1' : '0'} data-myturn={myTurn ? '1' : '0'} data-playable={playable ? [...playable].join(',') : ''} data-candeal={canDeal ? '1' : '0'}>
      <div className="absolute inset-0">
        <TableCanvas
          display={display}
          quality={quality}
          selected={selected}
          playable={playable}
          canDeal={canDeal}
          onCardTap={onCardTap}
          onCardSwipe={onCardSwipe}
          onDeckTap={() => void send({ type: 'deal' })}
        />
      </div>

      {/* top bar */}
      <header className="absolute inset-x-0 top-0 z-20 flex items-center justify-between gap-2 bg-gradient-to-b from-black/60 to-transparent p-2">
        <div className="flex shrink-0 gap-1">
          <button className="btn btn-ghost !px-2.5 !py-1.5 sm:!px-3" onClick={() => setModal('leave')} data-testid="leave">
            🚪
          </button>
          {canRestart && (
            <button className="btn btn-ghost !px-2.5 !py-1.5 sm:!px-3" onClick={() => setModal('restart')} aria-label={t('game.restart')} title={t('game.restart')} data-testid="restart">
              🔄
            </button>
          )}
          <InviteFriendsButton room={room} compact />
        </div>
        <div className="flex min-w-0 items-center gap-3 rounded-full bg-black/40 px-3 py-1 text-sm font-bold" dir="ltr">
          <span className="truncate opacity-80">{display.decisive ? `⚡ ${t('game.decisive')}` : t('game.round', { n: display.roundNumber })}</span>
          <span className="text-team-a">{teamA}</span>
          <span className="opacity-50">:</span>
          <span className="text-team-b">{teamB}</span>
        </div>
        <div className="flex shrink-0 gap-1">
          <button className="btn btn-ghost !px-2.5 !py-1.5 sm:!px-3" onClick={() => setModal('scores')} data-testid="open-scores">
            📊
          </button>
          <button className="btn btn-ghost !px-2.5 !py-1.5 sm:!px-3" onClick={() => setModal('legend')} aria-label={t('common.help')}>
            ❓
          </button>
          <SettingsButton className="!px-2.5 !py-1.5 sm:!px-3" />
        </div>
      </header>

      {spectator && (
        <div className="absolute left-2 top-16 z-20 rounded-full bg-uno-blue/80 px-4 py-1 text-sm font-bold" data-testid="spectating">
          👁 {t('game.spectating')} · {t('game.delayed', { s: delaySec })}
        </div>
      )}
      {spectator && !game && (
        <div className="absolute inset-x-0 top-[42%] z-20 flex justify-center px-6 text-center" data-testid="spectator-wait">
          <div className="rounded-2xl bg-black/70 px-5 py-3 font-bold">{t('game.spectatorWait', { s: delaySec })}</div>
        </div>
      )}
      {room.paused && <div className="absolute left-1/2 top-24 z-20 -translate-x-1/2 rounded-full bg-uno-red/80 px-4 py-1 text-sm font-bold">{t('game.paused')}</div>}

      {([0, 1, 2, 3] as Seat[]).map((s) => (
        <SeatBadge key={s} room={room} display={display} seat={s} timerFraction={display.turn === s ? timerFraction : null} />
      ))}

      {/* centre messages */}
      <div className="pointer-events-none absolute inset-x-0 top-[38%] z-20 flex flex-col items-center gap-2 px-4 text-center">
        {display.banner && (
          <div key={display.banner.id} className="pop rounded-2xl bg-black/70 px-5 py-2 text-lg font-black" data-testid="banner">
            {t(display.banner.key, display.banner.params ?? {})}
          </div>
        )}
        {display.trickWinner !== null && <div className="pop rounded-full bg-gold px-4 py-1 font-black text-black">{t('game.trickTo', { name: seatName(room, display.trickWinner) })}</div>}
        {display.phase === 'dealing' && !display.dealing && (
          <div className="rounded-full bg-black/60 px-4 py-1 font-bold" data-testid="deal-hint">
            {canDeal ? `👆 ${t('game.tapDeck')}` : t('game.dealing', { name: seatName(room, display.dealer) })}
          </div>
        )}
      </div>

      {/* my turn / waiting line just above my hand */}
      {(display.phase === 'playing' || display.phase === 'bidding') && !spectator && idle && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[24%] z-20 flex justify-center sm:bottom-[33%]">
          <div className={`rounded-full px-4 py-1 text-sm font-bold ${myTurn ? 'turn-pulse bg-gold text-black' : 'bg-black/50'}`} data-testid="turn-line">
            {myTurn
              ? `${t('game.yourTurn')}${left ? ` · ${Math.ceil(left.left)}s` : ''}${display.phase === 'playing' ? ` — ${selectedName ?? t('game.tapToPlay')}` : ''}`
              : t('game.waitingFor', { name: turnName })}
          </div>
        </div>
      )}

      <StickerLayer perspective={display.perspective} />
      {!spectator && mySeat !== null && <StickerTray onSend={(id) => act('game:sticker', { stickerId: id })} />}

      {canBid && <BiddingPanel display={display} onBid={(n) => void send({ type: 'bid', amount: n })} />}
      {display.roundOverlay && <RoundOverlay room={room} round={display.roundOverlay} />}
      {display.phase === 'awaitingTieDecision' && idle && (
        <TieDecision isOwner={room.you.isOwner} seconds={left?.left ?? null} onDecide={(d) => void send({ type: 'decideTie', decision: d })} />
      )}
      {display.phase === 'matchEnd' && idle && (
        <MatchEnd
          room={room}
          display={display}
          onHome={() => {
            client.resetRoom();
            nav('/');
          }}
        />
      )}
      <SpectatorRequests room={room} onDecide={(userId, approve) => void act('spectate:decide', { userId, approve })} />

      {modal === 'scores' && <ScoreboardModal room={room} display={display} onClose={() => setModal(null)} />}
      {modal === 'legend' && <LegendModal onClose={() => setModal(null)} />}
      {modal === 'restart' && (
        <Modal title={t('game.restart')} onClose={() => setModal(null)} testId="restart-dialog">
          <p className="mb-4 opacity-90">{t('game.restartQuestion')}</p>
          <div className="flex gap-2">
            <button className="btn btn-red flex-1" disabled={restarting} onClick={() => void restart()} data-testid="confirm-restart">
              {t('game.confirm')}
            </button>
            <button className="btn btn-ghost flex-1" onClick={() => setModal(null)} data-testid="cancel-restart">
              {t('common.cancel')}
            </button>
          </div>
        </Modal>
      )}
      {modal === 'leave' && (
        <Modal title={t('game.leaveTitle')} onClose={() => setModal(null)} testId="leave-dialog">
          {!spectator && display.phase !== 'matchEnd' && <p className="mb-3 opacity-90">{t('game.leaveFinal')}</p>}
          {!spectator && room.you.isOwner && otherActive.length > 0 && display.phase !== 'matchEnd' ? (
            <>
              <p className="mb-2 font-bold">{t('game.chooseOwner')}</p>
              <div className="flex flex-col gap-2">
                {otherActive.map((s) =>
                  s.occupant.kind === 'human' ? (
                    <button key={s.seat} className="btn btn-ghost" onClick={() => void leave(s.occupant.kind === 'human' ? s.occupant.userId : undefined)}>
                      👑 {s.occupant.displayName}
                    </button>
                  ) : null,
                )}
              </div>
            </>
          ) : (
            <button className="btn btn-red w-full" onClick={() => void leave()} data-testid="confirm-leave">
              {t('common.leave')}
            </button>
          )}
        </Modal>
      )}
    </main>
  );
}
