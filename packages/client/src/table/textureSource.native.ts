/**
 * Phone apps (D45): the table pictures are the web's paintings, baked into
 * images by `pnpm textures` and given to the client by the app
 * (`configureClient({ textures })`).
 */
import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { clientConfig, type TextureName } from '../config';
import { TERRACE_NAMES } from './terraceArt';
import { dressAtlas, dressTerrace, type TerraceTextures } from './textures';

/**
 * expo-gl takes an image file only through three's "data texture" upload,
 * which React Three Fiber's loader marks on the loaded texture alone. As a
 * class field the mark also survives the per-card clones of the atlas.
 */
class AppImageTexture extends THREE.Texture {
  readonly isDataTexture = true;
}

async function loadBaked(name: TextureName): Promise<THREE.Texture> {
  const source = clientConfig().textures[name];
  if (source === undefined) throw new Error(`table picture "${name}" missing: pass it to configureClient({ textures })`);
  // React Three Fiber's native TextureLoader takes bundled images (require()) as well as file URLs.
  const loaded = await new THREE.TextureLoader().loadAsync(source as string);
  const t = new AppImageTexture();
  t.image = loaded.image;
  t.flipY = true;
  t.needsUpdate = true;
  return t;
}

export async function loadCardAtlas(): Promise<THREE.Texture> {
  return dressAtlas(await loadBaked('cards'));
}

let terrace: Promise<TerraceTextures> | null = null;

function loadTerrace(): Promise<TerraceTextures> {
  terrace ??= Promise.all(TERRACE_NAMES.map(async (name) => [name, dressTerrace(name, await loadBaked(name))] as const)).then(
    (pairs) => Object.fromEntries(pairs) as TerraceTextures,
  );
  return terrace;
}

/** The terrace pictures, once loaded (null until then). */
export function useTerraceTextures(): TerraceTextures | null {
  const [textures, setTextures] = useState<TerraceTextures | null>(null);
  useEffect(() => {
    let alive = true;
    loadTerrace().then(
      (t) => alive && setTextures(t),
      (err: unknown) => console.warn('terrace pictures', err),
    );
    return () => {
      alive = false;
    };
  }, []);
  return textures;
}
