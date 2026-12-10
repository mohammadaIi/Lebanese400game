import { Canvas, useThree } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { E2E } from '../flags';
import type { Quality } from '../net/store';
import { CardsLayer, type CardsLayerProps } from './CardsLayer';
import { loadAtlas } from './cards3d';
import { cameraFor } from './layout';
import { Terrace } from './Terrace';

declare global {
  interface Window {
    __l400Scene?: {
      project: (name: string, local?: [number, number, number]) => { x: number; y: number } | null;
      names: (prefix: string) => string[];
    };
  }
}

/** Test hook (dev builds or ?e2e=1): page coordinates of a named 3D object, so tests can click real cards. */
function TestHooks() {
  const { scene, camera, gl } = useThree();
  useEffect(() => {
    if (!E2E) return;
    const v = new THREE.Vector3();
    window.__l400Scene = {
      project(name, local) {
        const obj = scene.getObjectByName(name);
        if (!obj) return null;
        obj.updateWorldMatrix(true, false);
        if (local) v.set(...local).applyMatrix4(obj.matrixWorld);
        else obj.getWorldPosition(v);
        v.project(camera);
        const r = gl.domElement.getBoundingClientRect();
        return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
      },
      names(prefix) {
        const out: string[] = [];
        scene.traverse((o) => {
          if (o.name.startsWith(prefix)) out.push(o.name);
        });
        return out;
      },
    };
    return () => {
      delete window.__l400Scene;
    };
  }, [scene, camera, gl]);
  return null;
}

function CameraRig() {
  const { camera, size } = useThree();
  useEffect(() => {
    const c = cameraFor(size.width / Math.max(1, size.height));
    camera.position.set(...c.position);
    (camera as THREE.PerspectiveCamera).fov = c.fov;
    camera.lookAt(...c.target);
    camera.updateProjectionMatrix();
  }, [camera, size]);
  return null;
}

/** Resolve "auto" from the device: phones get medium, desktops high. */
export function resolveQuality(q: Quality): Exclude<Quality, 'auto'> {
  if (q !== 'auto') return q;
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  const cores = navigator.hardwareConcurrency ?? 4;
  return small || cores <= 4 ? 'medium' : 'high';
}

type Props = Omit<CardsLayerProps, 'atlas' | 'aspect'> & { quality: Quality };

export function TableCanvas({ quality, ...props }: Props) {
  const q = resolveQuality(quality);
  const [atlas, setAtlas] = useState<THREE.Texture | null>(null);
  const [aspect, setAspect] = useState(() => window.innerWidth / Math.max(1, window.innerHeight));
  useEffect(() => {
    let alive = true;
    void loadAtlas().then((t) => alive && setAtlas(t));
    return () => {
      alive = false;
    };
  }, []);
  useEffect(() => {
    const on = () => setAspect(window.innerWidth / Math.max(1, window.innerHeight));
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const dpr: [number, number] = q === 'low' ? [1, 1] : q === 'medium' ? [1, 1.5] : [1, 2];
  return (
    <Canvas
      // the table owns every touch: a swipe on a card must never scroll or zoom the page
      style={{ touchAction: 'none' }}
      data-testid="table-canvas"
      dpr={dpr}
      shadows={q === 'high'}
      gl={{ antialias: q !== 'low', powerPreference: 'high-performance', preserveDrawingBuffer: true }}
      camera={{ fov: 40, near: 0.1, far: 400, position: [0, 8, 8] }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.NeutralToneMapping; // keeps the UNO colours saturated
        gl.toneMappingExposure = 1.0;
      }}
    >
      <CameraRig />
      <TestHooks />
      <Terrace shadows={q === 'high'} />
      {atlas && <CardsLayer {...props} atlas={atlas} aspect={aspect} />}
    </Canvas>
  );
}
