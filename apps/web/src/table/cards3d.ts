import { type CardId, DECK } from '@l400/engine';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ATLAS, BACK_INDEX, cellOf, paintAtlas } from './cardArt';

/** Card size in world units (UNO-like proportions) with real thickness. */
export const CARD = { w: 0.64, h: 1.0, t: 0.012, r: 0.07 } as const;

const INDEX_OF = new Map<CardId, number>(DECK.map((c, i) => [c.cardId, i]));

let atlas: THREE.CanvasTexture | null = null;
let atlasPromise: Promise<THREE.CanvasTexture> | null = null;

export function loadAtlas(): Promise<THREE.CanvasTexture> {
  if (atlas) return Promise.resolve(atlas);
  atlasPromise ??= (async () => {
    const canvas = document.createElement('canvas');
    await paintAtlas(canvas);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    atlas = tex;
    return tex;
  })();
  return atlasPromise;
}

/** A view onto one atlas cell (shares the GPU texture). */
function cellTexture(base: THREE.Texture, index: number): THREE.Texture {
  const t = base.clone();
  const { x, y } = cellOf(index);
  t.repeat.set(ATLAS.cellW / ATLAS.size, ATLAS.cellH / ATLAS.size);
  t.offset.set(x / ATLAS.size, 1 - (y + ATLAS.cellH) / ATLAS.size);
  t.needsUpdate = true;
  return t;
}

function roundedShape(): THREE.Shape {
  const { w, h, r } = CARD;
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

function cardUVs(g: THREE.BufferGeometry): void {
  const pos = g.getAttribute('position');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) / CARD.w + 0.5;
    uv[i * 2 + 1] = pos.getY(i) / CARD.h + 0.5;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

let geometry: THREE.BufferGeometry | null = null;

/** Rounded card with groups: 0 = face (+z), 1 = back (−z), 2 = edge/body. */
export function cardGeometry(): THREE.BufferGeometry {
  if (geometry) return geometry;
  const shape = roundedShape();
  const eps = 0.0006;
  const front = new THREE.ShapeGeometry(shape, 6);
  cardUVs(front);
  front.translate(0, 0, CARD.t / 2 + eps);
  const back = new THREE.ShapeGeometry(shape, 6);
  cardUVs(back);
  back.rotateY(Math.PI);
  back.translate(0, 0, -(CARD.t / 2 + eps));
  const body = new THREE.ExtrudeGeometry(shape, { depth: CARD.t, bevelEnabled: false, curveSegments: 6 });
  body.translate(0, 0, -CARD.t / 2);
  body.deleteAttribute('uv');
  cardUVs(body);
  const flat = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
  const merged = mergeGeometries([flat(front), flat(back), flat(body)], true);
  if (!merged) throw new Error('could not build card geometry');
  merged.computeBoundingSphere();
  geometry = merged;
  return merged;
}

const faceMats = new Map<CardId, THREE.MeshStandardMaterial>();
let backMat: THREE.MeshStandardMaterial | null = null;
let bodyMat: THREE.MeshStandardMaterial | null = null;

export function bodyMaterial(): THREE.MeshStandardMaterial {
  bodyMat ??= new THREE.MeshStandardMaterial({ color: '#f1ece2', roughness: 0.8 });
  return bodyMat;
}

export function backMaterial(base: THREE.Texture): THREE.MeshStandardMaterial {
  backMat ??= new THREE.MeshStandardMaterial({ map: cellTexture(base, BACK_INDEX), roughness: 0.5 });
  return backMat;
}

/** Each face card has its own material so it can be dimmed/highlighted. */
export function faceMaterial(base: THREE.Texture, id: CardId): THREE.MeshStandardMaterial {
  let m = faceMats.get(id);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ map: cellTexture(base, INDEX_OF.get(id) ?? 0), roughness: 0.45 });
    faceMats.set(id, m);
  }
  return m;
}
