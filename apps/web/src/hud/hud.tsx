import type { RoundResult, Seat } from '@l400/engine';
import { screenPosition, teamOf } from '@l400/engine';
import type { RoomSnapshot, TurnTimer } from '@l400/shared';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DisplayState } from '../game/driver';
import { useApp } from '../net/store';
import { Avatar, botAvatar, Modal } from './ui';

export function useNow(ms = 250): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

/** Seconds left on the server timer (corrected for clock offset). */
export function secondsLeft(timer: TurnTimer | null, now: number, offset: number): { left: number; total: number } | null {
  if (!timer) return null;
  const serverNow = now + offset;
  const total = (timer.deadline - timer.startsAt) / 1000;
  const left = Math.max(0, Math.min(total, (timer.deadline - Math.max(serverNow, timer.startsAt)) / 1000));
  return { left, total };
}

export function seatName(room: RoomSnapshot, seat: Seat): string {
  const o = room.seats[seat]?.occupant;
  if (!o || o.kind === 'empty') return '—';
  return o.kind === 'bot' ? o.name : o.displayName;
}

const BADGE_POS: Record<string, string> = {
  bottom: 'left-2 bottom-[31%] sm:bottom-[36%]',
  left: 'left-2 top-[30%]',
  top: 'left-1/2 -translate-x-1/2 top-16 sm:left-[calc(50%+5.5rem)] sm:top-14 sm:translate-x-0',
  right: 'right-2 top-[30%]',
};

function Ring({ fraction }: { fraction: number }) {
  const r = 27;
  const c = 2 * Math.PI * r;
  return (
    <svg className="pointer-events-none absolute -inset-[6px]" width={60} height={60} viewBox="0 0 60 60" aria-hidden>
      <circle cx={30} cy={30} r={r} stroke="rgb(255 255 255 / 0.15)" strokeWidth={4} fill="none" />
      <circle
        cx={30}
        cy={30}
        r={r}
        stroke={fraction < 0.25 ? '#ff4a52' : '#ffd400'}
        strokeWidth={4}
        fill="none"
        strokeDasharray={c}
        strokeDashoffset={c * (1 - fraction)}
        strokeLinecap="round"
        transform="rotate(-90 30 30)"
      />
    </svg>
  );
}

export function SeatBadge({ room, display, seat, timerFraction }: { room: RoomSnapshot; display: DisplayState; seat: Seat; timerFraction: number | null }) {
  const { t } = useTranslation();
  const o = room.seats[seat]?.occupant;
  const pos = screenPosition(display.perspective, seat);
  const name = seatName(room, seat);
  const active = display.turn === seat && (display.phase === 'bidding' || display.phase === 'playing' || display.phase === 'dealing');
  const bid = display.bids[seat];
  const tricks = display.piles[seat] ?? 0;
  const isMe = display.viewerSeat === seat;
  let status: string | null = null;
  if (o?.kind === 'bot') status = `🤖 ${t('game.status.bot')}`;
  else if (o?.kind === 'human' && o.left) status = t('game.status.left');
  else if (o?.kind === 'human' && o.control === 'bot') status = `🤖 ${t('game.status.botPlaying')}`;
  else if (o?.kind === 'human' && !o.connected) status = t('game.status.disconnected');
  return (
    <div className={`pointer-events-none absolute z-10 flex items-center gap-2 ${BADGE_POS[pos]}`} data-testid={`badge-${pos}`}>
      <div className={`relative rounded-full ${active ? 'turn-pulse' : ''}`}>
        <Avatar
          name={name}
          team={teamOf(seat)}
          size={48}
          avatar={o?.kind === 'human' ? o.avatar : o?.kind === 'bot' ? botAvatar(o.name) : null}
          userId={o?.kind === 'human' ? o.userId : null}
        />
        {active && timerFraction !== null && <Ring fraction={timerFraction} />}
        {display.dealer === seat && <span className="absolute -bottom-1 -right-1 rounded-full bg-gold px-1 text-[10px] font-black text-black">D</span>}
      </div>
      <div className="rounded-xl bg-black/55 px-2 py-1 text-xs leading-tight shadow">
        <div className="max-w-28 truncate text-sm font-bold">
          {name}
          {isMe && <span className="text-gold"> ★</span>}
        </div>
        <div className="flex gap-1.5 font-bold" dir="ltr">
          <span title={t('game.bid')}>🎯 {bid ?? '–'}</span>
          <span title={t('game.tricks')}>🃏 {tricks}</span>
          <span className={(display.scores[seat] ?? 0) < 0 ? 'text-red-300' : 'text-green-200'}>{display.scores[seat] ?? 0}</span>
        </div>
        {status && <div className="text-[11px] opacity-80">{status}</div>}
      </div>
    </div>
  );
}

export function BiddingPanel({ display, onBid, minBid = 2, maxBid = 11 }: { display: DisplayState; onBid: (n: number) => void; minBid?: number; maxBid?: number }) {
  const { t } = useTranslation();
  const total = display.bids.reduce<number>((a, b) => a + (b ?? 0), 0);
  return (
    <div className="panel pop absolute bottom-[36%] left-1/2 z-20 w-[min(92vw,26rem)] -translate-x-1/2 bg-night-900/90 p-4 text-center" data-testid="bidding-panel">
      <h3 className="text-lg font-black">{t('game.bidTitle')}</h3>
      <p className="mb-3 text-sm opacity-80">{t('game.bidTotal', { total })}</p>
      <div className="grid grid-cols-5 gap-2" dir="ltr">
        {Array.from({ length: maxBid - minBid + 1 }, (_, i) => minBid + i).map((n) => (
          <button key={n} className="btn btn-primary !px-0 !py-2 text-lg" onClick={() => onBid(n)} data-testid={`bid-${n}`}>
            {n}
          </button>
        ))}
      </div>
    </div>
  );
}

function ScoreTable({ room, round, scores }: { room: RoomSnapshot; round: RoundResult | null; scores: number[] }) {
  const { t } = useTranslation();
  const seats = [0, 1, 2, 3] as Seat[];
  return (
    <table className="w-full text-center text-sm">
      <thead className="opacity-70">
        <tr>
          <th className="text-start">&nbsp;</th>
          {round && <th>{t('game.bid')}</th>}
          {round && <th>{t('game.tricks')}</th>}
          {round && <th>±</th>}
          <th>{t('game.scores')}</th>
        </tr>
      </thead>
      <tbody>
        {seats.map((s) => (
          <tr key={s} className="border-t border-white/10">
            <td className="py-1 text-start font-bold">
              <span className={teamOf(s) === 0 ? 'text-team-a' : 'text-team-b'}>●</span> {seatName(room, s)}
            </td>
            {round && <td>{round.bids[s]}</td>}
            {round && <td>{round.tricksWon[s]}</td>}
            {round && (
              <td className={round.broken[s] ? 'text-red-300' : 'text-green-300'}>
                {round.roundScores[s]! > 0 ? '+' : ''}
                {round.roundScores[s]} {round.broken[s] ? `(${t('game.broken')})` : '✔'}
              </td>
            )}
            <td className="font-black">{scores[s]}</td>
          </tr>
        ))}
        <tr className="border-t border-white/20 font-black">
          <td className="py-1 text-start">{t('game.teamTotal')}</td>
          <td colSpan={round ? 4 : 1}>
            <span className="text-team-a">{(scores[0] ?? 0) + (scores[2] ?? 0)}</span> · <span className="text-team-b">{(scores[1] ?? 0) + (scores[3] ?? 0)}</span>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export function RoundOverlay({ room, round }: { room: RoomSnapshot; round: RoundResult }) {
  const { t } = useTranslation();
  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-4" data-testid="round-overlay">
      <div className="panel pop w-full max-w-md bg-night-900/95 p-4">
        <h3 className="mb-2 text-center text-xl font-black">{round.decisive ? t('game.decisive') : t('game.roundOver', { n: round.number })}</h3>
        <ScoreTable room={room} round={round} scores={round.scoresAfter} />
      </div>
    </div>
  );
}

export function ScoreboardModal({ room, display, onClose }: { room: RoomSnapshot; display: DisplayState; onClose: () => void }) {
  const { t } = useTranslation();
  const seats = [0, 1, 2, 3] as Seat[];
  return (
    <Modal title={t('game.scores')} onClose={onClose} testId="scoreboard">
      <ScoreTable room={room} round={null} scores={display.scores} />
      {display.history.length > 0 && (
        <table className="mt-4 w-full text-center text-xs">
          <thead className="opacity-70">
            <tr>
              <th>#</th>
              {seats.map((s) => (
                <th key={s} className="max-w-16 truncate">
                  {seatName(room, s)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {display.history.map((h) => (
              <tr key={h.number} className="border-t border-white/10">
                <td>{h.decisive ? '⚡' : h.number}</td>
                {seats.map((s) => (
                  <td key={s} className={h.broken[s] ? 'text-red-300' : 'text-green-300'}>
                    {h.roundScores[s]! > 0 ? '+' : ''}
                    {h.roundScores[s]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Modal>
  );
}

export function TieDecision({ isOwner, seconds, onDecide }: { isOwner: boolean; seconds: number | null; onDecide: (d: 'decisive' | 'tie') => void }) {
  const { t } = useTranslation();
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/50 p-4" data-testid="tie-decision">
      <div className="panel pop w-full max-w-sm bg-night-900/95 p-5 text-center">
        <h3 className="text-xl font-black">{t('game.tieTitle')}</h3>
        {isOwner ? (
          <>
            <p className="my-3">{t('game.tieQuestion')}</p>
            <div className="flex flex-col gap-2">
              <button className="btn btn-primary" onClick={() => onDecide('decisive')} data-testid="decide-decisive">
                ⚡ {t('game.playDecisive')}
              </button>
              <button className="btn btn-ghost" onClick={() => onDecide('tie')} data-testid="decide-tie">
                🤝 {t('game.endTie')}
              </button>
            </div>
          </>
        ) : (
          <p className="my-3">{t('game.ownerDeciding')}</p>
        )}
        {seconds !== null && <p className="mt-3 text-sm opacity-70">{t('game.autoDecisive', { s: Math.ceil(seconds) })}</p>}
      </div>
    </div>
  );
}

export function MatchEnd({ room, display, onHome }: { room: RoomSnapshot; display: DisplayState; onHome: () => void }) {
  const { t } = useTranslation();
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
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55 p-4" data-testid="match-end" data-outcome={mine}>
      <div className="panel pop w-full max-w-md bg-night-900/95 p-5 text-center">
        <p className="text-sm uppercase tracking-widest opacity-70">{t('game.matchOver')}</p>
        <h2 className="my-2 text-3xl font-black text-gold">{title}</h2>
        <ScoreTable room={room} round={null} scores={display.scores} />
        <button className="btn btn-primary mt-4 w-full" onClick={onHome} data-testid="back-home">
          {t('game.backHome')}
        </button>
      </div>
    </div>
  );
}

export function SpectatorRequests({ room, onDecide }: { room: RoomSnapshot; onDecide: (userId: string, approve: boolean) => void }) {
  const { t } = useTranslation();
  if (!room.you.isOwner || room.pendingSpectators.length === 0) return null;
  return (
    <div className="absolute right-2 top-28 z-30 flex w-64 flex-col gap-2" data-testid="spectator-requests">
      {room.pendingSpectators.map((p) => (
        <div key={p.userId} className="panel pop bg-night-900/90 p-3 text-sm">
          <p className="mb-2 font-bold">👁 {t('game.wantsToWatch', { name: p.displayName })}</p>
          <div className="flex gap-2">
            <button className="btn btn-primary flex-1 !py-1" onClick={() => onDecide(p.userId, true)} data-testid={`approve-${p.userId}`}>
              {t('game.approve')}
            </button>
            <button className="btn btn-ghost flex-1 !py-1" onClick={() => onDecide(p.userId, false)}>
              {t('game.deny')}
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function useClockOffset(): number {
  return useApp((s) => s.clockOffset);
}
