import { DECK, sortHand } from '@l400/engine';
import { describe, expect, it } from 'vitest';
import { faceSpec, UNO_COLORS } from './cardArt';
import * as THREE from 'three';
import { cameraFor, handDragOffset, myHand, opponentRow, pileSlot, posOf, rowExit, trickSlot, type Xform } from './layout';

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

  it('swipe to play: a dragged card follows the finger exactly, on phones and desktop', () => {
    for (const [W, H] of [
      [1280, 760],
      [390, 664],
      [360, 780],
    ] as const) {
      const aspect = W / H;
      const c = cameraFor(aspect);
      const cam = new THREE.PerspectiveCamera(c.fov, aspect, 0.1, 100);
      cam.position.set(...c.position);
      cam.lookAt(new THREE.Vector3(...c.target));
      cam.updateMatrixWorld();
      const screen = (v: THREE.Vector3) => {
        const p = v.clone().project(cam);
        return [((p.x + 1) / 2) * W, ((1 - p.y) / 2) * H];
      };
      const ids = sortHand(DECK.slice(0, 13).map((d) => d.cardId));
      const card = new THREE.Vector3(...myHand(ids, aspect, null).get(ids[6]!)!.p);
      const [x0, y0] = screen(card);
      for (const [dx, dy] of [
        [0, -120],
        [40, -80],
      ] as const) {
        const [x1, y1] = screen(card.clone().add(new THREE.Vector3(...handDragOffset(aspect, dx, dy, H))));
        expect(x1! - x0!).toBeCloseTo(dx, -1); // within a few pixels
        expect(y1! - y0!).toBeCloseTo(dy, -1);
      }
    }
  });

  it('trick slots, fans and piles are distinct per seat position', () => {
    const slots = (['bottom', 'left', 'top', 'right'] as const).map((p) => trickSlot(p, 0, 'HA').p);
    expect(new Set(slots.map((p) => `${p[0].toFixed(2)},${p[2].toFixed(2)}`)).size).toBe(4);
    expect(pileSlot('top', 3).p[1]).toBeGreaterThan(pileSlot('top', 0).p[1]);
  });
});

describe('opponent rows (D22 revised — standing rows like the UNO reference)', () => {
  const quat = (x: Xform) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x.r[0], x.r[1], x.r[2], 'YXZ'));
  const local = (x: Xform, lx: number, ly: number, lz = 0) =>
    new THREE.Vector3(lx, ly, lz).multiplyScalar(x.s ?? 1).applyQuaternion(quat(x)).add(new THREE.Vector3(...x.p));
  const back = (x: Xform) => new THREE.Vector3(0, 0, -1).applyQuaternion(quat(x));
  const corners: [number, number][] = [
    [-0.32, -0.5],
    [0.32, -0.5],
    [-0.32, 0.5],
    [0.32, 0.5],
  ];
  const SHAPES = [0.46, 390 / 664, 1, 16 / 9]; // tall phone … desktop
  const SIDES = ['left', 'top', 'right'] as const;
  const camera = (aspect: number) => {
    const c = cameraFor(aspect);
    const cam = new THREE.PerspectiveCamera(c.fov, aspect, 0.1, 100);
    cam.position.set(...c.position);
    cam.lookAt(new THREE.Vector3(...c.target));
    cam.updateMatrixWorld();
    return cam;
  };

  it('one card per card in hand', () => {
    for (const pos of SIDES) {
      expect(opponentRow(pos, 13, 1)).toHaveLength(13);
      expect(opponentRow(pos, 1, 1)).toHaveLength(1);
      expect(opponentRow(pos, 0, 1)).toHaveLength(0);
    }
  });

  it('each card stands in front of the one before it, the backs face the viewer, and no card cuts into the next', () => {
    for (const aspect of SHAPES) {
      const eye = camera(aspect).position;
      for (const pos of SIDES) {
        const row = opponentRow(pos, 13, aspect);
        row.forEach((x, i) => {
          // all cards are parallel (they only turn within their own plane)…
          expect(back(x).angleTo(back(row[0]!))).toBeLessThan(1e-6);
          const toEye = eye.clone().sub(new THREE.Vector3(...x.p)).normalize();
          expect(back(x).dot(toEye)).toBeGreaterThan(0.25);
          if (i === 0) return;
          // …and each one lies on the viewer's side of the one before, more than a card's thickness away
          const prev = row[i - 1]!;
          const gap = new THREE.Vector3(...x.p).sub(new THREE.Vector3(...prev.p)).dot(back(prev));
          expect(gap).toBeGreaterThan(0.012 * (x.s ?? 1));
        });
      }
    }
  });

  it('every card stands on the table — none sinks into it or floats above it', () => {
    for (const aspect of SHAPES) {
      for (const pos of SIDES) {
        for (const x of opponentRow(pos, 13, aspect)) {
          const low = Math.min(...corners.map(([lx, ly]) => local(x, lx, ly).y));
          expect(low).toBeGreaterThan(0.005);
          expect(low).toBeLessThan(0.05);
        }
      }
    }
  });

  it("left and right rows are mirror images; the partner's row is level and evenly spaced", () => {
    for (const aspect of SHAPES) {
      const l = opponentRow('left', 9, aspect);
      const r = opponentRow('right', 9, aspect);
      l.forEach((x, i) => {
        for (const [lx, ly] of corners) {
          const a = local(x, -lx, ly);
          const b = local(r[i]!, lx, ly);
          expect(b.x).toBeCloseTo(-a.x, 6);
          expect(b.y).toBeCloseTo(a.y, 6);
          expect(b.z).toBeCloseTo(a.z, 6);
        }
      });
      const top = opponentRow('top', 9, aspect);
      const gaps = top.slice(1).map((x, i) => x.p[0] - top[i]!.p[0]);
      for (const g of gaps) expect(g).toBeCloseTo(gaps[0]!, 9);
      expect(gaps[0]).toBeGreaterThan(0);
      for (const x of top) expect(x.p[2]).toBeCloseTo(top[0]!.p[2], 9);
    }
  });

  it('rows grow with the cards in hand and every card stays on screen, phones to desktop', () => {
    for (const aspect of SHAPES) {
      const cam = camera(aspect);
      for (const pos of SIDES) {
        const span = (n: number) => {
          const row = opponentRow(pos, n, aspect);
          return new THREE.Vector3(...row[0]!.p).distanceTo(new THREE.Vector3(...row.at(-1)!.p));
        };
        expect(span(13)).toBeGreaterThan(span(5));
        for (const x of opponentRow(pos, 13, aspect)) {
          for (const [lx, ly] of corners) {
            const v = local(x, lx, ly).project(cam);
            expect(Math.abs(v.x), `${pos} @ ${aspect.toFixed(2)}`).toBeLessThan(0.99);
            expect(Math.abs(v.y), `${pos} @ ${aspect.toFixed(2)}`).toBeLessThan(0.99);
          }
        }
        // a played card leaves from just above the middle of the row
        expect(rowExit(pos, aspect).p[1]).toBeGreaterThan(opponentRow(pos, 1, aspect)[0]!.p[1]);
      }
    }
  });
});
