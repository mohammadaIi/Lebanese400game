/**
 * Phone apps (D45): the same 3D table through React Three Fiber's native
 * renderer (expo-gl). The web version is TableCanvas.tsx.
 */
import { useThree } from '@react-three/fiber';
import { Canvas } from '@react-three/fiber/native';
import { useEffect, useState } from 'react';
import { Dimensions } from 'react-native';
import * as THREE from 'three';
import type { Quality } from '../net/store';
import { CameraRig } from './CameraRig';
import { CardsLayer, type CardsLayerProps } from './CardsLayer';
import { loadAtlas } from './cards3d';
import { Terrace } from './Terrace';

/** "Auto" on phones is medium (D45); tablets get high. */
export function resolveQuality(q: Quality): Exclude<Quality, 'auto'> {
  if (q !== 'auto') return q;
  const { width, height } = Dimensions.get('window');
  return Math.min(width, height) < 600 ? 'medium' : 'high';
}

/** The cards follow the canvas's own shape. */
function Cards(props: Omit<CardsLayerProps, 'aspect'>) {
  const size = useThree((s) => s.size);
  return <CardsLayer {...props} aspect={size.width / Math.max(1, size.height)} />;
}

type Props = Omit<CardsLayerProps, 'atlas' | 'aspect'> & { quality: Quality };

export function TableCanvas({ quality, ...props }: Props) {
  const q = resolveQuality(quality);
  const [atlas, setAtlas] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    let alive = true;
    loadAtlas().then(
      (t) => alive && setAtlas(t),
      (err: unknown) => console.warn('card pictures', err),
    );
    return () => {
      alive = false;
    };
  }, []);
  return (
    <Canvas
      style={{ flex: 1 }}
      shadows={q === 'high'}
      gl={{ antialias: q !== 'low' }}
      camera={{ fov: 40, near: 0.1, far: 400, position: [0, 8, 8] }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.NeutralToneMapping; // keeps the UNO colours saturated
        gl.toneMappingExposure = 1.0;
      }}
    >
      <CameraRig />
      <Terrace shadows={q === 'high'} />
      {atlas && <Cards {...props} atlas={atlas} />}
    </Canvas>
  );
}
