import { DECK, sortHand } from '@l400/engine';
import { describe, expect, it } from 'vitest';
import { faceSpec, UNO_COLORS } from './cardArt';
import * as THREE from 'three';
import { cameraFor, FAN, fanPivot, fanSpread, heldFan, myHand, pileSlot, posOf, trickSlot, type Xform } from './layout';

describe('card faces (D19 pure UNO style)', () => {
  it('52 distinct faces with the confirmed colours and symbols', () => {
    const keys = new Set(DECK.map((c) => `${faceSpec(c).color}|${faceSpec(c).center}|${faceSpec(c).label}`));
    expect(keys.size).toBe(52);
    const ha = DECK.find((c) => c.cardId === 'HA')!;
    expect(faceSpec(ha)).toMatchObject({ color: UNO_COLORS.red, center: 'text', label: '1' });
    expect(faceSpec(DECK.find((c) => c.cardId === 'SQ')!)).toMatchObject({ color: UNO_COLORS.blue, center: 'draw2' });
    expect(faceSpec(DECK.find((c) => c.cardId === 'DJ')!)).toMatchObject({ color: UNO_COLORS.yellow, center: 'reverse' });
    expect(faceSpec(DECK.find((c) => c.cardId === 'CK')!)).toMatchObject({ color: UNO_COLORS.green, center: 'skip' });
    expect(faceSpec(DECK.find((c) => c.cardId === 'H10')!)).toMatchObject({ label: '0' });
    expect(faceSpec(DECK.find((c) => c.cardId === 'S6')!).underline).toBe(true);
  });
});

describe('table layout (spec §11.2)', () => {
  it('viewer bottom, left-hand player left, partner top', () => {
    expect([0, 1, 2, 3].map((s) => posOf(0, s as 0))).toEqual(['bottom', 'left', 'top', 'right']);
    expect(posOf(2, 0)).toBe('top');
  });

  it('camera adapts from tall phones to wide screens', () => {
    const phone = cameraFor(0.46);
    const desk = cameraFor(16 / 9);
    expect(phone.fov).toBeGreaterThan(desk.fov);
    expect(phone.position[1]).toBeGreaterThan(desk.position[1]);
  });

  it('my hand: one transform per card, left-to-right, selected card lifted, unplayable sunk', () => {
    for (const aspect of [0.46, 1, 16 / 9]) {
      const ids = sortHand(DECK.slice(0, 13).map((c) => c.cardId));
      const plain = myHand(ids, aspect, null);
      expect(plain.size).toBe(13);
      const xs = ids.map((id) => plain.get(id)!.p[0]);
      expect([...xs].sort((a, b) => a - b)).toEqual(xs);
      const lifted = myHand(ids, aspect, ids[3]!);
      expect(lifted.get(ids[3]!)!.p[1]).toBeGreaterThan(plain.get(ids[3]!)!.p[1]);
      const playable = new Set([ids[0]!]);
      const withPlayable = myHand(ids, aspect, null, playable);
      expect(withPlayable.get(ids[0]!)!.p[1]).toBeGreaterThan(withPlayable.get(ids[1]!)!.p[1] - 0.01);
    }
  });

  it('trick slots, fans and piles are distinct per seat position', () => {
    const slots = (['bottom', 'left', 'top', 'right'] as const).map((p) => trickSlot(p, 0, 'HA').p);
    expect(new Set(slots.map((p) => `${p[0].toFixed(2)},${p[2].toFixed(2)}`)).size).toBe(4);
    expect(pileSlot('top', 3).p[1]).toBeGreaterThan(pileSlot('top', 0).p[1]);
  });
});

describe('held fans (D22 — real hands)', () => {
  const quat = (x: Xform) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x.r[0], x.r[1], x.r[2], 'YXZ'));
  const local = (x: Xform, lx: number, ly: number, lz = 0) =>
    new THREE.Vector3(lx, ly, lz).multiplyScalar(x.s ?? 1).applyQuaternion(quat(x)).add(new THREE.Vector3(...x.p));

  it('every card pivots from the same point (bottom centres meet at the hand, stacked like a real deck)', () => {
    for (const pos of ['left', 'top', 'right'] as const) {
      const pivot = new THREE.Vector3(...fanPivot(pos));
      heldFan(pos, 13).forEach((x, i) => {
        const back = new THREE.Vector3(0, 0, -1).applyQuaternion(quat(x));
        const d = local(x, 0, -0.5).sub(pivot);
        const along = d.dot(back); // stacking offset toward the viewer
        expect(along).toBeCloseTo(i * FAN.depth, 5);
        expect(d.addScaledVector(back, -along).length()).toBeLessThan(0.03); // in the fan plane: at the pivot
      });
      expect(FAN.depth).toBeGreaterThan(0.012 * FAN.scale); // no card cuts into the next one
    }
  });

  it('cards open evenly into an arc; the spread grows with the number of cards and is capped', () => {
    const angle = (fan: Xform[]) => {
      const up = (x: Xform) => new THREE.Vector3(0, 1, 0).applyQuaternion(quat(x));
      return up(fan[0]!).angleTo(up(fan[fan.length - 1]!));
    };
    expect(angle(heldFan('top', 13))).toBeCloseTo(fanSpread(13), 5);
    expect(fanSpread(13)).toBeLessThanOrEqual(FAN.maxSpread);
    expect(angle(heldFan('top', 5))).toBeLessThan(angle(heldFan('top', 13)));
    const tops = heldFan('top', 9).map((x) => local(x, 0, 0.5));
    const gaps = tops.slice(1).map((p, i) => p.distanceTo(tops[i]!));
    for (const g of gaps) expect(g).toBeCloseTo(gaps[0]!, 2);
    expect(heldFan('left', 1)).toHaveLength(1);
    expect(heldFan('left', 0)).toHaveLength(0);
  });

  it('side fans open toward their player (owner marks): left turned counter-clockwise, right clockwise, mirror images', () => {
    for (const aspect of [0.46, 16 / 9]) {
      const c = cameraFor(aspect);
      const cam = new THREE.PerspectiveCamera(c.fov, aspect, 0.1, 100);
      cam.position.set(...c.position);
      cam.lookAt(new THREE.Vector3(...c.target));
      cam.updateMatrixWorld();
      // where a card points on screen: 0° = straight up, positive = clockwise
      const screenAngle = (x: Xform) => {
        const b = local(x, 0, -0.5).project(cam);
        const t = local(x, 0, 0.5).project(cam);
        return (Math.atan2((t.x - b.x) * aspect, t.y - b.y) * 180) / Math.PI;
      };
      const left = heldFan('left', 13).map(screenAngle);
      const right = heldFan('right', 13).map(screenAngle);
      expect(left[6]!).toBeLessThan(-60); // the middle card leans toward the left-hand player…
      expect(left[6]!).toBeGreaterThan(-120); // …without hanging down
      right.forEach((a, i) => expect(a).toBeCloseTo(-left[i]!, 4));
      // the top card of the stack is the most upright one, so its back reads the right way up
      expect(Math.abs(left[12]!)).toBeLessThan(Math.abs(left[0]!));
    }
  });

  it('backs face the camera (side fans are turned toward it, not edge-on)', () => {
    for (const aspect of [0.46, 16 / 9]) {
      const cam = new THREE.Vector3(...cameraFor(aspect).position);
      for (const pos of ['left', 'top', 'right'] as const) {
        for (const x of heldFan(pos, 13)) {
          const back = new THREE.Vector3(0, 0, -1).applyQuaternion(quat(x));
          const toCam = cam.clone().sub(new THREE.Vector3(...x.p)).normalize();
          expect(back.dot(toCam)).toBeGreaterThan(0.45);
        }
      }
    }
  });
});
