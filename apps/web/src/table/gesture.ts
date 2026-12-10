/**
 * Swipe to play (owner, 2026-12-01): sliding a card of my hand up toward the
 * table plays it; a touch without moving is a tap. Pure — unit tested.
 * Screen coordinates: dy < 0 is upward.
 */
export const SWIPE = {
  /** Movement (px) that still counts as a tap. */
  tapSlop: 14,
  /** Distance to slide up to play: this share of the screen height, never less than `minPx`. */
  share: 1 / 12,
  minPx: 45,
  /** A quick upward flick plays from a shorter distance: speed (px/ms) and distance (px). */
  flickSpeed: 0.6,
  flickMinPx: 25,
  /** The move must be mostly upward: up ≥ ratio × sideways. */
  upRatio: 1.2,
} as const;

export type SwipeResult = 'tap' | 'play' | 'cancel';

export interface SwipeInput {
  dx: number;
  dy: number;
  /** Recent upward speed in px/ms (positive = up). */
  vy: number;
  viewportH: number;
}

/** How far up a card must be slid to play it. */
export function playLine(viewportH: number): number {
  return Math.max(SWIPE.minPx, viewportH * SWIPE.share);
}

/** While dragging: letting go now would play the card (it glows). */
export function pastPlayLine(dx: number, dy: number, viewportH: number): boolean {
  const up = -dy;
  return up >= playLine(viewportH) && up >= SWIPE.upRatio * Math.abs(dx);
}

/** What a finished press on a card of my hand means. */
export function classifySwipe({ dx, dy, vy, viewportH }: SwipeInput): SwipeResult {
  if (Math.hypot(dx, dy) <= SWIPE.tapSlop) return 'tap';
  const up = -dy;
  if (up <= 0 || up < SWIPE.upRatio * Math.abs(dx)) return 'cancel'; // down or sideways
  if (up >= playLine(viewportH)) return 'play';
  if (vy >= SWIPE.flickSpeed && up >= SWIPE.flickMinPx) return 'play';
  return 'cancel';
}
