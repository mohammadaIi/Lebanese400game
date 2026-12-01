/**
 * Renders every card on the table from the driver's display state.
 * - Face cards (my hand, cards on the table, all hands for spectators) are
 *   individual meshes that glide to their targets (and lift while moving).
 * - Hidden cards (opponents' fans, trick piles, the deck, the deal animation)
 *   are drawn with instanced meshes to keep draw calls low on phones.
 */
import { type CardId, type Seat, sortHand } from '@l400/engine';
import { type ThreeEvent, useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { DisplayState } from '../game/driver';
import { backMaterial, bodyMaterial, cardGeometry, faceMaterial } from './cards3d';
import { dealTarget, deckSlot, myHand, opponentRow, openRow, pileSlot, posOf, rowExit, trickSlot, type Xform } from './layout';

const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler(0, 0, 0, 'YXZ');
const tmpM = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1);

function quatOf(x: Xform, out: THREE.Quaternion): THREE.Quaternion {
  tmpE.set(x.r[0], x.r[1], x.r[2], 'YXZ');
  return out.setFromEuler(tmpE);
}

interface FaceItem {
  id: CardId;
  target: Xform;
  from?: Xform;
  dim: boolean;
  selected: boolean;
  interactive: boolean;
}

function FaceCard({ item, atlas, speed, onTap, onSwipeUp }: { item: FaceItem; atlas: THREE.Texture; speed: number; onTap?: (id: CardId) => void; onSwipeUp?: (id: CardId) => void }) {
  const ref = useRef<THREE.Mesh>(null);
  const goalP = useMemo(() => new THREE.Vector3(), []);
  const goalQ = useMemo(() => new THREE.Quaternion(), []);
  const materials = useMemo(() => [faceMaterial(atlas, item.id), backMaterial(atlas), bodyMaterial()], [atlas, item.id]);
  const down = useRef<{ y: number } | null>(null);

  // start where the card comes from (e.g. the player's hand) on first mount
  useEffect(() => {
    const m = ref.current;
    if (!m) return;
    const start = item.from ?? item.target;
    m.position.set(...start.p);
    quatOf(start, m.quaternion);
    m.scale.setScalar(start.s ?? 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const mat = materials[0] as THREE.MeshStandardMaterial;
    mat.color.setScalar(item.dim ? 0.38 : 1);
    mat.emissive.set(item.selected ? '#ffb43a' : '#000000');
    mat.emissiveIntensity = item.selected ? 0.22 : 0;
  }, [item.dim, item.selected, materials]);

  useFrame((_, dt) => {
    const m = ref.current;
    if (!m) return;
    goalP.set(...item.target.p);
    quatOf(item.target, goalQ);
    const k = 1 - Math.exp(-dt * 13 * speed);
    const dist = m.position.distanceTo(goalP);
    m.position.lerp(goalP, k);
    if (dist > 0.05) m.position.y += Math.min(0.5, dist * 0.18) * k; // gentle arc while flying
    m.quaternion.slerp(goalQ, k);
    const sc = m.scale.x + ((item.target.s ?? 1) - m.scale.x) * k;
    m.scale.setScalar(sc);
  });

  const handlers = item.interactive
    ? {
        onPointerDown: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          down.current = { y: e.nativeEvent.clientY };
        },
        onPointerUp: (e: ThreeEvent<PointerEvent>) => {
          e.stopPropagation();
          const d = down.current;
          down.current = null;
          if (!d) return;
          if (e.nativeEvent.clientY - d.y < -40) onSwipeUp?.(item.id);
          else onTap?.(item.id);
        },
      }
    : {};

  return <mesh ref={ref} geometry={cardGeometry()} material={materials} castShadow name={`card-${item.id}`} {...handlers} />;
}

/** Instanced hidden cards; each key glides to its target. */
function Backs({ items, atlas, speed }: { items: { key: string; x: Xform; from?: Xform }[]; atlas: THREE.Texture; speed: number }) {
  const max = 140;
  const mesh = useMemo(() => {
    const m = new THREE.InstancedMesh(cardGeometry(), [backMaterial(atlas), backMaterial(atlas), bodyMaterial()], max);
    m.castShadow = true;
    m.frustumCulled = false;
    return m;
  }, [atlas]);
  const state = useRef(new Map<string, { p: THREE.Vector3; q: THREE.Quaternion; s: number }>());
  const goalP = useMemo(() => new THREE.Vector3(), []);
  const scaleV = useMemo(() => new THREE.Vector3(), []);

  useFrame((_, dt) => {
    const k = 1 - Math.exp(-dt * 11 * speed);
    const seen = new Set<string>();
    let i = 0;
    for (const { key, x, from } of items) {
      if (i >= max) break;
      seen.add(key);
      let s = state.current.get(key);
      goalP.set(...x.p);
      quatOf(x, tmpQ);
      if (!s) {
        // new cards appear where they come from (e.g. the dealt pile) and glide into place
        const start = from ?? x;
        s = { p: new THREE.Vector3(...start.p), q: quatOf(start, new THREE.Quaternion()), s: start.s ?? 1 };
        state.current.set(key, s);
      } else {
        s.p.lerp(goalP, k);
        s.q.slerp(tmpQ, k);
        s.s += ((x.s ?? 1) - s.s) * k;
      }
      mesh.setMatrixAt(i++, tmpM.compose(s.p, s.q, scaleV.setScalar(s.s)));
    }
    for (const key of state.current.keys()) if (!seen.has(key)) state.current.delete(key);
    mesh.count = i;
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <primitive object={mesh} />;
}

/** 52 backs flying from the dealer to each seat in turn, to the left. */
function DealAnimation({ display, atlas }: { display: DisplayState; atlas: THREE.Texture }) {
  const mesh = useMemo(() => {
    const m = new THREE.InstancedMesh(cardGeometry(), [backMaterial(atlas), backMaterial(atlas), bodyMaterial()], 52);
    m.frustumCulled = false;
    return m;
  }, [atlas]);
  const start = useRef(performance.now());
  useEffect(() => {
    start.current = performance.now();
  }, [display.dealId]);
  const pA = useMemo(() => new THREE.Vector3(), []);
  const pB = useMemo(() => new THREE.Vector3(), []);
  const qA = useMemo(() => new THREE.Quaternion(), []);
  const qB = useMemo(() => new THREE.Quaternion(), []);

  useFrame(() => {
    const t = ((performance.now() - start.current) / 1000) * display.speed;
    const dealerPos = posOf(display.perspective, display.dealer);
    const stagger = 1.45 / 52;
    for (let k = 0; k < 52; k++) {
      const seat = ((display.dealer + 1 + k) % 4) as Seat;
      const from = deckSlot(dealerPos, 51 - k);
      const to = dealTarget(posOf(display.perspective, seat), Math.floor(k / 4));
      const u = Math.min(1, Math.max(0, (t - k * stagger) / 0.22));
      const e = u * (2 - u);
      pA.set(...from.p);
      pB.set(...to.p);
      pA.lerp(pB, e);
      pA.y += Math.sin(Math.PI * e) * 0.6;
      quatOf(from, qA);
      quatOf(to, qB);
      qA.slerp(qB, e);
      mesh.setMatrixAt(k, tmpM.compose(pA, qA, ONE));
    }
    mesh.count = 52;
    mesh.instanceMatrix.needsUpdate = true;
  });
  return <primitive object={mesh} />;
}

export interface CardsLayerProps {
  display: DisplayState;
  atlas: THREE.Texture;
  aspect: number;
  selected: CardId | null;
  /** Cards I may play now (null when it isn't my turn to play). */
  playable: Set<CardId> | null;
  canDeal: boolean;
  onCardTap: (id: CardId) => void;
  onCardSwipe: (id: CardId) => void;
  onDeckTap: () => void;
}

export function CardsLayer({ display, atlas, aspect, selected, playable, canDeal, onCardTap, onCardSwipe, onDeckTap }: CardsLayerProps) {
  const persp = display.perspective;
  const faces: FaceItem[] = [];
  const backs: { key: string; x: Xform; from?: Xform }[] = [];

  if (!display.dealing) {
    // hands
    for (const seat of [0, 1, 2, 3] as Seat[]) {
      const pos = posOf(persp, seat);
      const known = display.hands[seat];
      if (known && known.length) {
        const ids = sortHand(known);
        const mineHere = display.viewerSeat === seat;
        const xf = pos === 'bottom' ? myHand(ids, aspect, mineHere ? selected : null, mineHere ? playable : null) : openRow(pos, ids);
        const mine = display.viewerSeat === seat;
        for (const id of ids) {
          faces.push({
            id,
            target: xf.get(id) as Xform,
            from: pos === 'bottom' ? dealTarget('bottom', 6) : undefined,
            dim: mine && playable !== null && !playable.has(id),
            selected: mine && selected === id,
            interactive: mine,
          });
        }
      } else if (!known) {
        const spawn = dealTarget(pos, 6);
        opponentRow(pos, display.handCounts[seat] ?? 0, aspect).forEach((x, i) => backs.push({ key: `row-${seat}-${i}`, x, from: spawn }));
      }
    }
  }

  // cards on the table (and swept to the winner's pile)
  display.table.forEach((p, order) => {
    const pos = posOf(persp, p.seat);
    const target =
      display.sweeping && display.trickWinner !== null
        ? pileSlot(posOf(persp, display.trickWinner), display.piles[display.trickWinner] ?? 0)
        : trickSlot(pos, order, p.cardId);
    // an opponent's card leaves the middle of their row; known cards (mine, spectators) glide from where they are
    faces.push({ id: p.cardId, target, from: rowExit(pos, aspect), dim: false, selected: false, interactive: false });
  });

  // trick piles
  for (const seat of [0, 1, 2, 3] as Seat[]) {
    for (let k = 0; k < (display.piles[seat] ?? 0); k++) backs.push({ key: `pile-${seat}-${k}`, x: pileSlot(posOf(persp, seat), k) });
  }

  // deck waiting for the dealer's gesture
  const showDeck = display.phase === 'dealing' && !display.dealing;
  if (showDeck) {
    const dealerPos = posOf(persp, display.dealer);
    for (let k = 0; k < 26; k++) backs.push({ key: `deck-${k}`, x: deckSlot(dealerPos, k * 2) });
  }
  const deckAt = deckSlot(posOf(persp, display.dealer), 26);

  return (
    <group>
      {faces.map((f) => (
        <FaceCard key={f.id} item={f} atlas={atlas} speed={display.speed} onTap={onCardTap} onSwipeUp={onCardSwipe} />
      ))}
      <Backs items={backs} atlas={atlas} speed={display.speed} />
      {display.dealing && <DealAnimation display={display} atlas={atlas} />}
      {showDeck && canDeal && (
        <group position={[deckAt.p[0], 0.02, deckAt.p[2]]}>
          <DeckGlow />
          <mesh
            name="deck-hit"
            position={[0, 0.2, 0]}
            onClick={(e) => {
              e.stopPropagation();
              onDeckTap();
            }}
          >
            <boxGeometry args={[1.4, 0.4, 1.6]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
        </group>
      )}
    </group>
  );
}

function DeckGlow() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const m = ref.current;
    if (!m) return;
    const s = 1 + Math.sin(clock.elapsedTime * 4) * 0.08;
    m.scale.set(s, s, s);
    (m.material as THREE.MeshBasicMaterial).opacity = 0.55 + Math.sin(clock.elapsedTime * 4) * 0.25;
  });
  return (
    <mesh ref={ref} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
      <ringGeometry args={[0.78, 0.9, 48]} />
      <meshBasicMaterial color="#ffd400" transparent opacity={0.7} toneMapped={false} />
    </mesh>
  );
}
