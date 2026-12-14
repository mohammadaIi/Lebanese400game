/**
 * Phase 6 (D44) — the room and game-screen logic shared by the web app and
 * the phone apps: who may act, which cards can be played, tap / swipe rules,
 * leaving and restarting. Each app draws its own screen around it.
 */
import { type CardId, getCard, type Seat } from '@l400/engine';
import type { ClientAction, RoomSnapshot, SoundCue, StickerId } from '@l400/shared';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import { client, RequestError } from '../net/client';
import { toast, useApp } from '../net/store';
import { secondsLeft, seatName, useAct, useClockOffset, useNow } from '../ui/hooks';
import { errorText } from '../ui/text';
import { GameDriver } from './driver';

/** The latest value, for callbacks used inside effects that must not re-run. */
function useLatest<T>(value: T): { readonly current: T } {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

export interface RoomVisitOptions {
  playSound: (cue: SoundCue) => void;
  /** Extra animation speed-up: background, fast test runs, reduced motion. */
  boost: () => number;
  /** Back to home: the room closed, I was removed or refused, or it could not be joined. */
  exit: () => void;
}

/**
 * Being in room `code`: join (or take my seat back after a reload / reconnect),
 * one animation driver for the whole visit, and leaving when the room goes away.
 */
export function useRoomVisit(code: string, options: RoomVisitOptions): { room: RoomSnapshot | null; driver: GameDriver } {
  const { t } = useTranslation();
  const opts = useLatest(options);
  const room = useApp((s) => s.room);
  const closed = useApp((s) => s.closed);
  const spectate = useApp((s) => s.spectate);

  // One driver per room visit: it sees every game snapshot from the start.
  const driver = useMemo(() => new GameDriver({ playSound: (cue) => opts.current.playSound(cue), boost: () => opts.current.boost() }), [opts]);
  useEffect(() => {
    const current = useApp.getState().game;
    if (current) driver.push({ ...current, events: [] });
    return client.onGame((g) => driver.push(g));
  }, [driver]);

  // Opened from a link or after a restart: take our seat back.
  useEffect(() => {
    client.connect();
    const r = useApp.getState().room;
    if (r && r.code === code) return;
    client.request('room:join', { code }).catch((err: unknown) => {
      toast(errorText(t, err instanceof RequestError ? err.error.code : undefined), 'error');
      opts.current.exit();
    });
  }, [code, t, opts]);

  useEffect(() => {
    if (!closed || closed.code !== code) return;
    if (closed.reason === 'kicked') toast(t('errors.KICKED'), 'error');
    opts.current.exit();
  }, [closed, code, t, opts]);

  useEffect(() => {
    if (spectate?.status !== 'denied') return;
    toast(t('game.denied'), 'error');
    opts.current.exit();
  }, [spectate, t, opts]);

  return { room: room && room.code === code ? room : null, driver };
}

/** Everything the game screen shows and does, for the player or spectator viewing it. */
export function useGameController(room: RoomSnapshot, driver: GameDriver, options: { playSound: (cue: SoundCue) => void }) {
  const { t, i18n } = useTranslation();
  const opts = useLatest(options);
  const act = useAct();
  const display = useSyncExternalStore(driver.subscribe, driver.getState);
  const game = useApp((s) => s.game);
  const offset = useClockOffset();
  const now = useNow();
  const [selected, setSelected] = useState<CardId | null>(null);
  const [pending, setPending] = useState(false);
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
      opts.current.playSound('tick');
    }
  }, [left, myTurn, canDeal, opts]);

  useEffect(() => {
    if (!canPlay) setSelected(null);
  }, [canPlay]);

  async function send(action: ClientAction) {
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

  /** Tap a card to pick it, tap it again to play it. */
  function onCardTap(id: CardId) {
    if (!playable) return;
    if (!playable.has(id)) {
      toast(t('errors.MUST_FOLLOW_SUIT'));
      return;
    }
    if (selected === id) play(id);
    else {
      setSelected(id);
      opts.current.playSound('click');
    }
  }

  /** The other players still at the table: an owner who leaves picks the next owner among them (D5). */
  const otherActive = room.seats.filter((s) => s.occupant.kind === 'human' && !s.occupant.left && s.occupant.userId !== room.you.userId);

  /** Leave the table (D6); the caller then goes home. */
  async function leave(newOwnerUserId?: string) {
    if (spectator) await act('spectate:leave');
    else await act('room:leave', newOwnerUserId ? { newOwnerUserId } : {});
    client.resetRoom();
  }

  // D28 — only the room owner, only while the match is on (the server checks this too)
  const canRestart = room.you.isOwner && !spectator && room.status === 'playing' && display.phase !== 'matchEnd';
  /** Restart from round 1; resolves when the server answered. */
  async function restart() {
    setRestarting(true);
    await act('game:restart');
    setRestarting(false);
  }

  const turnName = display.turn !== null ? seatName(room, display.turn) : '';
  const selectedName = selected ? getCard(selected).displayName[i18n.language === 'ar' ? 'ar' : 'en'] : null;
  const teamScores: [number, number] = [(display.scores[0] ?? 0) + (display.scores[2] ?? 0), (display.scores[1] ?? 0) + (display.scores[3] ?? 0)];

  return {
    display,
    game,
    left,
    timerFraction,
    mySeat,
    spectator,
    delaySec,
    idle,
    myTurn,
    canPlay,
    canBid,
    canDeal,
    playable,
    selected,
    turnName,
    selectedName,
    teamScores,
    otherActive,
    canRestart,
    restarting,
    onCardTap,
    onCardSwipe,
    deal: () => void send({ type: 'deal' }),
    bid: (amount: number) => void send({ type: 'bid', amount }),
    decideTie: (decision: 'decisive' | 'tie') => void send({ type: 'decideTie', decision }),
    leave,
    /** After the match: forget the room before going home. */
    resetRoom: () => client.resetRoom(),
    restart,
    sendSticker: (stickerId: StickerId) => act('game:sticker', { stickerId }),
    decideSpectator: (userId: string, approve: boolean) => void act('spectate:decide', { userId, approve }),
    /** The seat a player sits in, by name (for banners and the turn line). */
    nameOf: (seat: Seat) => seatName(room, seat),
  };
}

export type GameController = ReturnType<typeof useGameController>;
