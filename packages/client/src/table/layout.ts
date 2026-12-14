/**
 * Where everything sits on the table (pure maths — unit tested).
 * Screen positions follow the engine: the viewer is always at the bottom,
 * the left-hand opponent on the left, the partner at the top (spec §11.2).
 */
import type { CardId, Seat } from '@l400/engine';
import { screenPosition, type ScreenPosition } from '@l400/engine';
import * as THREE from 'three';

export type Vec3 = [number, number, number];
/** Euler angles applied in 'YXZ' order: yaw, then tilt, then roll. */
export interface Xform {
  p: Vec3;
  r: Vec3;
  /** Uniform scale (default 1). */
  s?: number;
}

export const TABLE_RADIUS = 4.3;
/** Card size in world units (see cards3d CARD). */
const CARD_H = 1.0;
const CARD_W = 0.64;

export function posOf(perspective: Seat, seat: Seat): ScreenPosition {
  return screenPosition(perspective, seat);
}

/** Camera framing for the viewport aspect ratio (portrait phones get a higher, wider view). */
export function cameraFor(aspect: number): { position: Vec3; target: Vec3; fov: number } {
  const t = Math.min(1, Math.max(0, (aspect - 0.5) / (1.6 - 0.5))); // 0 = tall phone, 1 = wide desktop
  const lerp = (a: number, b: number) => a + (b - a) * t;
  return { position: [0, lerp(13.2, 7.7), lerp(9.6, 7.3)], target: [0, 0, lerp(1.25, 0.85)], fov: lerp(56, 40) };
}

const YAW: Record<ScreenPosition, number> = { bottom: 0, left: -Math.PI / 2, top: Math.PI, right: Math.PI / 2 };
const FLAT_UP = -Math.PI / 2; // face up, lying on the table
const FLAT_DOWN = Math.PI / 2; // face down

/** Small deterministic rotation jitter so piles look natural. */
function jitter(key: string, amount: number): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return (((h >>> 0) % 1000) / 1000 - 0.5) * 2 * amount;
}

/** The camera's screen axes and the hand's scale: card height 1 world unit = this share of the screen height. */
function handFrame(aspect: number) {
  const cam = cameraFor(aspect);
  const eye = new THREE.Vector3(...cam.position);
  const forward = new THREE.Vector3(...cam.target).sub(eye).normalize();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, forward).normalize();
  const portrait = aspect < 1;
  const cardShare = portrait ? 0.19 : 0.27; // card height as a share of screen height
  const visibleH = 1 / cardShare; // card height is 1 world unit
  return { cam, eye, forward, right, up, portrait, visibleH };
}

/**
 * My hand: a fan anchored to the camera so it always sits along the bottom of
 * the screen at a fixed share of its height, whatever the device shape.
 * Playable cards rise a little, others sink; the selected card lifts.
 */
export function myHand(ids: readonly CardId[], aspect: number, selected: CardId | null, playable: ReadonlySet<CardId> | null = null): Map<CardId, Xform> {
  const out = new Map<CardId, Xform>();
  const { cam, eye, forward, right, up, portrait, visibleH } = handFrame(aspect);
  const tanHalf = Math.tan(((cam.fov / 2) * Math.PI) / 180);
  const dist = visibleH / (2 * tanHalf);
  const visibleW = visibleH * aspect;
  const centre = eye
    .clone()
    .addScaledVector(forward, dist)
    .addScaledVector(up, -visibleH * (portrait ? 0.38 : 0.33));
  const n = ids.length;
  const usable = visibleW * (portrait ? 0.96 : 0.8) - 0.64;
  const spacing = n > 1 ? Math.min(0.5, usable / (n - 1)) : 0;
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(eye, new THREE.Vector3(...cam.target), new THREE.Vector3(0, 1, 0)));
  const base = new THREE.Euler().setFromQuaternion(q, 'YXZ');
  ids.forEach((id, i) => {
    const k = i - (n - 1) / 2;
    const lift = id === selected ? 0.34 : playable ? (playable.has(id) ? 0.1 : -0.1) : 0;
    const p = centre
      .clone()
      .addScaledVector(right, k * spacing)
      .addScaledVector(up, lift - k * k * (portrait ? 0.0015 : 0.004))
      .addScaledVector(forward, -i * 0.004);
    out.set(id, { p: [p.x, p.y, p.z], r: [base.x, base.y, base.z - k * (portrait ? 0.012 : 0.03)] });
  });
  return out;
}

/**
 * Swipe to play: how far a card of my hand moves when the finger has moved
 * (dx, dy) screen pixels — it tracks the finger exactly, and comes a little
 * toward the viewer so it stays in front of the other cards.
 */
export function handDragOffset(aspect: number, dxPx: number, dyPx: number, viewportH: number): Vec3 {
  const { forward, right, up, visibleH } = handFrame(aspect);
  const k = visibleH / Math.max(1, viewportH);
  const v = right.multiplyScalar(dxPx * k).addScaledVector(up, -dyPx * k).addScaledVector(forward, -0.08);
  return [v.x, v.y, v.z];
}

/**
 * D22 (revised 2026-12-01 — the owner's marks and the UNO reference): each
 * opponent's hidden hand is a row of standing card backs at their edge of the
 * table. The side players' rows run along the table from the far corner to the
 * near one; the partner's runs across the far edge. Every card stands almost
 * upright, faces the table centre and is turned a little toward the next card,
 * so the row stacks like a real spread of cards — each card in front of the
 * one before it, the last one showing its whole back — with a slight fan.
 */
export const ROW = {
  /** Card size relative to a card lying on the table. */
  scale: 1.12,
  /** Distance between neighbouring cards along the row (world units). */
  spacing: { side: 0.27, top: 0.19 },
  /** Lean back toward the holder (more on tall phones, whose camera looks down more steeply — see rowFit). */
  lean: { phone: (30 * Math.PI) / 180, wide: (14 * Math.PI) / 180 },
  /** Turn toward the next card: the cards stack without cutting into each other and show their backs. */
  turn: { side: (38 * Math.PI) / 180, top: (16 * Math.PI) / 180 },
  /** Fan: each card tilts a little more than the one before (per card). */
  fan: (2.2 * Math.PI) / 180,
  /** Every card stands on the cloth: its lowest corner this far above the table top. */
  lift: 0.02,
} as const;

/** Row centre, direction from the first card to the last, and the way to the table centre. */
const ROW_AT: Record<'left' | 'top' | 'bottom', { c: Vec3; d: Vec3; inward: Vec3 }> = {
  left: { c: [-3.6, 0, 0], d: [0, 0, 1], inward: [1, 0, 0] },
  top: { c: [0, 0, 0], d: [1, 0, 0], inward: [0, 0, 1] }, // centre set per screen shape (rowFit)
  bottom: { c: [0, 0, 3.45], d: [-1, 0, 0], inward: [0, 0, -1] },
};

/**
 * Per screen shape, so rows stay clear of the seat badges and the 😊 button.
 * Tall phones see less of the sides: side rows move in, closer to the viewer
 * (below the side badges) and close up; the partner's row sits under their badge.
 * Wide screens: side rows end above my badge; the partner's row sits left of their
 * badge and below the score.
 */
function rowFit(aspect: number) {
  const t = Math.min(1, Math.max(0, (aspect - 0.5) / (1.6 - 0.5))); // 0 = tall phone, 1 = wide desktop
  const lerp = (a: number, b: number) => a + (b - a) * t;
  return {
    inset: lerp(0.75, 0),
    along: lerp(1.3, -0.4),
    spacing: lerp(0.82, 0.93),
    scale: lerp(0.92, 1),
    lean: lerp(ROW.lean.phone, ROW.lean.wide),
    top: [lerp(0, -0.45), lerp(-3.25, -3.08)] as const,
  };
}

const tmpBasis = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpEuler = new THREE.Euler(0, 0, 0, 'YXZ');

function eulerFromBasis(x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3): Vec3 {
  tmpBasis.makeBasis(x, y, z);
  tmpQuat.setFromRotationMatrix(tmpBasis);
  tmpEuler.setFromQuaternion(tmpQuat, 'YXZ');
  return [tmpEuler.x, tmpEuler.y, tmpEuler.z];
}

/** The same transform reflected left ↔ right (a proper rotation, so the card back is not mirrored). */
function mirrorX(x: Xform): Xform {
  return { ...x, p: [-x.p[0], x.p[1], x.p[2]], r: [x.r[0], -x.r[1], -x.r[2]] };
}

/** An opponent's hidden hand: one transform per card, first (furthest back) to last (in front). */
export function opponentRow(pos: ScreenPosition, count: number, aspect: number): Xform[] {
  if (pos === 'right') return opponentRow('left', count, aspect).map(mirrorX);
  const side = pos === 'left';
  const fit = rowFit(aspect);
  const at = ROW_AT[pos];
  const up = new THREE.Vector3(0, 1, 0);
  const d = new THREE.Vector3(...at.d);
  const inward = new THREE.Vector3(...at.inward);
  const turn = side ? ROW.turn.side : ROW.turn.top;
  const spacing = (side ? ROW.spacing.side : ROW.spacing.top) * fit.spacing;
  const scale = ROW.scale * fit.scale;
  // back normal: toward the table centre, turned toward the next card, leaning back toward the holder
  const n0 = inward.clone().multiplyScalar(Math.cos(turn)).addScaledVector(d, Math.sin(turn));
  const n = n0.clone().multiplyScalar(Math.cos(fit.lean)).addScaledVector(up, Math.sin(fit.lean));
  const u = up.clone().multiplyScalar(Math.cos(fit.lean)).addScaledVector(n0, -Math.sin(fit.lean));
  const f = n.clone().negate();
  const x = new THREE.Vector3().crossVectors(u, f);
  // the fan opens outward: tops of the first cards lean back along the row, the last ones forward
  const spread = Math.sign(new THREE.Vector3().crossVectors(n0, up).dot(d)) || 1;
  const centre = side
    ? new THREE.Vector3(...at.c).addScaledVector(inward, fit.inset).addScaledVector(d, fit.along)
    : pos === 'top'
      ? new THREE.Vector3(fit.top[0], 0, fit.top[1])
      : new THREE.Vector3(...at.c);
  const out: Xform[] = [];
  for (let i = 0; i < count; i++) {
    const k = i - (count - 1) / 2;
    const roll = k * ROW.fan * spread;
    const ui = u.clone().applyAxisAngle(n, roll);
    const xi = x.clone().applyAxisAngle(n, roll);
    const p = centre.clone().addScaledVector(d, k * spacing);
    // stand the card on the table: its lowest bottom corner just touches the cloth
    const low = Math.min(...[-1, 1].map((sx) => (sx * xi.y * CARD_W - ui.y * CARD_H) * 0.5 * scale));
    p.y = ROW.lift - low;
    out.push({ p: [p.x, p.y, p.z], r: eulerFromBasis(xi, ui, f), s: scale });
  }
  return out;
}

/** Where a played card leaves an opponent's hand: just above the middle of their row. */
export function rowExit(pos: ScreenPosition, aspect: number): Xform {
  const mid = opponentRow(pos, 1, aspect)[0] as Xform;
  return { ...mid, p: [mid.p[0], mid.p[1] + 0.3, mid.p[2]] };
}

/** Known cards of another seat (spectators): face up, flat, readable from the bottom. */
export function openRow(pos: ScreenPosition, ids: readonly CardId[]): Map<CardId, Xform> {
  const anchor: Record<ScreenPosition, Vec3> = {
    bottom: [0, 0.02, 2.9],
    left: [-3.15, 0.02, 0.1],
    top: [0, 0.02, -3.05],
    right: [3.15, 0.02, 0.1],
  };
  const vertical = pos === 'left' || pos === 'right';
  const out = new Map<CardId, Xform>();
  const n = ids.length;
  ids.forEach((id, i) => {
    const k = i - (n - 1) / 2;
    const [ax, ay, az] = anchor[pos];
    out.set(id, {
      p: vertical ? [ax, ay + i * 0.0015, az + k * 0.36] : [ax + k * 0.36, ay + i * 0.0015, az],
      r: [FLAT_UP, 0, 0],
    });
  });
  return out;
}

/** Where a played card lands in the middle of the table. */
export function trickSlot(pos: ScreenPosition, order: number, cardId: CardId): Xform {
  const slot: Record<ScreenPosition, Vec3> = {
    bottom: [0, 0, 0.78],
    left: [-0.82, 0, 0.05],
    top: [0, 0, -0.7],
    right: [0.82, 0, 0.05],
  };
  const [x, , z] = slot[pos];
  return { p: [x, 0.012 + order * 0.004, z], r: [FLAT_UP, jitter(cardId, 0.22), 0] };
}

/** Tricks a seat has won this round, face down near them. */
export function pileSlot(pos: ScreenPosition, k: number): Xform {
  const base: Record<ScreenPosition, Vec3> = {
    bottom: [2.45, 0, 2.15],
    left: [-2.95, 0, 1.55],
    top: [-2.45, 0, -2.25],
    right: [2.95, 0, -1.45],
  };
  const [x, , z] = base[pos];
  return { p: [x + k * 0.025, 0.008 + k * 0.006, z - k * 0.012], r: [FLAT_DOWN, YAW[pos] + Math.PI + jitter(`${pos}${k}`, 0.18), 0] };
}

/** The deck in front of the dealer before dealing. */
export function deckSlot(pos: ScreenPosition, k: number): Xform {
  const base: Record<ScreenPosition, Vec3> = {
    bottom: [-1.25, 0, 2.25],
    left: [-2.3, 0, -0.95],
    top: [1.25, 0, -2.25],
    right: [2.3, 0, 0.95],
  };
  const [x, , z] = base[pos];
  return { p: [x, 0.008 + k * 0.0045, z], r: [FLAT_DOWN, YAW[pos] + Math.PI + 0.15, 0] };
}

/** Where dealt cards gather for each seat during the deal animation. */
export function dealTarget(pos: ScreenPosition, k: number): Xform {
  const base: Record<ScreenPosition, Vec3> = {
    bottom: [0, 0, 2.6],
    left: [-2.7, 0, 0.1],
    top: [0, 0, -2.6],
    right: [2.7, 0, 0.1],
  };
  const [x, , z] = base[pos];
  return { p: [x, 0.008 + k * 0.004, z], r: [FLAT_DOWN, YAW[pos] + Math.PI + jitter(`d${pos}${k}`, 0.25), 0] };
}
