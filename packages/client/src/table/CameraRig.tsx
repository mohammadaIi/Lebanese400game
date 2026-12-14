import { useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import type * as THREE from 'three';
import { cameraFor } from './layout';

/** Frames the table for the screen's shape (portrait phones see more of the hand). */
export function CameraRig() {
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
