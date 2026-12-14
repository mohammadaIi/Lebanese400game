/**
 * Texture settings shared by the painted (web) and the baked (phone apps)
 * table pictures, so both look the same (D45).
 */
import * as THREE from 'three';
import { TERRACE_ART, type TerraceName } from './terraceArt';

export type TerraceTextures = Record<TerraceName, THREE.Texture>;

/** Colours as painted, sharp at a slant, and repeated across their surface. */
export function dressTerrace(name: TerraceName, t: THREE.Texture): THREE.Texture {
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  const { repeat } = TERRACE_ART[name];
  if (repeat !== 1) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
  }
  return t;
}

export function dressAtlas(t: THREE.Texture): THREE.Texture {
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
