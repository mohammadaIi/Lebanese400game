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
/** Card height in world units (see cards3d CARD.h). */
const CARD_H = 1.0;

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

/**
 * My hand: a fan anchored to the camera so it always sits along the bottom of
 * the screen at a fixed share of its height, whatever the device shape.
 * Playable cards rise a little, others sink; the selected card lifts.
 */
export function myHand(ids: readonly CardId[], aspect: number, selected: CardId | null, playable: ReadonlySet<CardId> | null = null): Map<CardId, Xform> {
  const out = new Map<CardId, Xform>();
  const cam = cameraFor(aspect);
  const eye = new THREE.Vector3(...cam.position);
  const forward = new THREE.Vector3(...cam.target).sub(eye).normalize();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, forward).normalize();
  const tanHalf = Math.tan(((cam.fov / 2) * Math.PI) / 180);
  const portrait = aspect < 1;
  const cardShare = portrait ? 0.19 : 0.27; // card height as a share of screen height
  const visibleH = 1 / cardShare; // card height is 1 world unit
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
 * D22 — a real held fan. Every card pivots from one point at the bottom (where
 * the player's hand holds them); the tops open into an arc like a peacock tail.
 * The fan stands up leaning back toward its holder, backs facing the table
 * centre; side fans are turned toward the camera so the arc reads, and rolled
 * in their own plane toward their holder (owner's marks, 2026-12-01).
 */
export const FAN = {
  scale: 0.9,
  lean: (28 * Math.PI) / 180,
  turn: (40 * Math.PI) / 180,
  perCard: (8 * Math.PI) / 180,
  maxSpread: (90 * Math.PI) / 180,
  /** On screen the left fan turns counter-clockwise and the right fan clockwise, so each opens toward its player. */
  sideRoll: (50 * Math.PI) / 180,
  // each card sits just in front of the previous one (card thickness 0.012 × scale 0.9 ≈ 0.0108)
  depth: 0.0125,
} as const;

/** Where the opponent's hand holds the cards. */
export function fanPivot(pos: ScreenPosition): Vec3 {
  const pivots: Record<ScreenPosition, Vec3> = {
    bottom: [0, 0.35, 3.4],
    left: [-3.5, 0.35, 0.3],
    top: [0, 0.35, -2.85],
    right: [3.5, 0.35, 0.3],
  };
  return pivots[pos];
}

/** Orthonormal frame of a fan: n = where the backs face, v = card up (centre card), x = card right, f = card front (toward the holder). */
function fanFrame(pos: ScreenPosition) {
  const turn = FAN.turn;
  const toward: Record<ScreenPosition, [number, number]> = {
    bottom: [0, -1],
    left: [Math.cos(turn), Math.sin(turn)],
    top: [0, 1],
    right: [-Math.cos(turn), Math.sin(turn)],
  };
  const [dx, dz] = toward[pos];
  const up = new THREE.Vector3(0, 1, 0);
  const n = new THREE.Vector3(dx * Math.cos(FAN.lean), Math.sin(FAN.lean), dz * Math.cos(FAN.lean)).normalize();
  const v = up.clone().addScaledVector(n, -up.dot(n)).normalize();
  const f = n.clone().negate();
  const x = new THREE.Vector3().crossVectors(v, f).normalize();
  // n points at the viewer, so a positive turn about it reads counter-clockwise on screen
  const roll = pos === 'left' ? FAN.sideRoll : pos === 'right' ? -FAN.sideRoll : 0;
  if (roll) {
    v.applyAxisAngle(n, roll);
    x.applyAxisAngle(n, roll);
  }
  return { n, v, x, f };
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

/** Total opening angle of a fan of `count` cards. */
export function fanSpread(count: number): number {
  return count > 1 ? Math.min(FAN.maxSpread, FAN.perCard * (count - 1)) : 0;
}

export function heldFan(pos: ScreenPosition, count: number): Xform[] {
  const { n, v, x, f } = fanFrame(pos);
  const pivot = new THREE.Vector3(...fanPivot(pos));
  const radius = 0.5 * CARD_H * FAN.scale + 0.02;
  const step = count > 1 ? fanSpread(count) / (count - 1) : 0;
  // the right fan opens the other way, so both side fans are mirror images with the top card upright-ish
  const dir = pos === 'right' ? -1 : 1;
  const out: Xform[] = [];
  for (let i = 0; i < count; i++) {
    const theta = (i - (count - 1) / 2) * step * dir;
    const xi = x.clone().multiplyScalar(Math.cos(theta)).addScaledVector(v, Math.sin(theta));
    const vi = x.clone().multiplyScalar(-Math.sin(theta)).addScaledVector(v, Math.cos(theta));
    const c = pivot.clone().addScaledVector(vi, radius).addScaledVector(n, i * FAN.depth);
    out.push({ p: [c.x, c.y, c.z], r: eulerFromBasis(xi, vi, f), s: FAN.scale });
  }
  return out;
}

/** Top of a fan — where a card leaves the hand when it is played. */
export function fanTop(pos: ScreenPosition): Xform {
  const { v, x, f } = fanFrame(pos);
  const c = new THREE.Vector3(...fanPivot(pos)).addScaledVector(v, CARD_H * FAN.scale * 0.75);
  return { p: [c.x, c.y, c.z], r: eulerFromBasis(x, v, f), s: FAN.scale };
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
