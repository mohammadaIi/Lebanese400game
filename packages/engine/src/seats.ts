/**
 * Seating model.
 *
 * Seats 0..3 go around the table TO THE LEFT: seat s's left-hand neighbour is s+1.
 * Owner-confirmed: play, bidding and the deal all pass to the left.
 *
 *   Team 0 = seats 0 & 2, Team 1 = seats 1 & 3 (partners sit opposite).
 *
 * Screen layout for a viewer at seat v (viewer always at the bottom):
 *   bottom = v, left = v+1, top = v+2 (partner), right = v+3.
 */
export type Seat = 0 | 1 | 2 | 3;
export type TeamId = 0 | 1;

export const SEATS: readonly Seat[] = [0, 1, 2, 3];

export function isSeat(x: unknown): x is Seat {
  return x === 0 || x === 1 || x === 2 || x === 3;
}

/** The player on `s`'s left — next to act. */
export function nextSeat(s: Seat): Seat {
  return ((s + 1) % 4) as Seat;
}

export function partnerOf(s: Seat): Seat {
  return ((s + 2) % 4) as Seat;
}

export function teamOf(s: Seat): TeamId {
  return (s % 2) as TeamId;
}

export function teamSeats(t: TeamId): [Seat, Seat] {
  return t === 0 ? [0, 2] : [1, 3];
}

export function isOpponent(a: Seat, b: Seat): boolean {
  return teamOf(a) !== teamOf(b);
}

export type ScreenPosition = 'bottom' | 'left' | 'top' | 'right';

/** Where `seat` is drawn for a viewer sitting at `viewer`. */
export function screenPosition(viewer: Seat, seat: Seat): ScreenPosition {
  const rel = (seat - viewer + 4) % 4;
  return (['bottom', 'left', 'top', 'right'] as const)[rel] as ScreenPosition;
}

/** Seats in action order starting from `first`. */
export function seatsFrom(first: Seat): Seat[] {
  return [first, nextSeat(first), nextSeat(nextSeat(first)), nextSeat(nextSeat(nextSeat(first)))];
}
