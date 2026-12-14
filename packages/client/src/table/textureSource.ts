/**
 * Web: the table pictures are painted in code at start-up (D18). The phone
 * apps load the same pictures, baked into images (textureSource.native.ts).
 */
import { useMemo } from 'react';
import * as THREE from 'three';
import { paintAtlas } from './cardArt';
import { TERRACE_ART, TERRACE_NAMES } from './terraceArt';
import { dressAtlas, dressTerrace, type TerraceTextures } from './textures';

export async function loadCardAtlas(): Promise<THREE.Texture> {
  const canvas = document.createElement('canvas');
  await paintAtlas(canvas);
  return dressAtlas(new THREE.CanvasTexture(canvas));
}

function paintTerrace(): TerraceTextures {
  const out: Partial<TerraceTextures> = {};
  for (const name of TERRACE_NAMES) {
    const { size, paint } = TERRACE_ART[name];
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas unavailable');
    paint(ctx);
    out[name] = dressTerrace(name, new THREE.CanvasTexture(canvas));
  }
  return out as TerraceTextures;
}

/** The terrace pictures (ready on the first render on the web). */
export function useTerraceTextures(): TerraceTextures | null {
  return useMemo(paintTerrace, []);
}
