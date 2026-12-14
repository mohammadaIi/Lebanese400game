/**
 * D18 — Lebanese café terrace at dusk: a rooftop in Beirut.
 * Round wooden table with a woven mat, cement-tile floor, bistro chairs, potted
 * plants, a railing with string lights, and the city glowing below.
 * Everything is simple geometry + code-painted textures (original, light;
 * baked into images for the phone apps, D45).
 */
import { useMemo } from 'react';
import * as THREE from 'three';
import { TABLE_RADIUS } from './layout';
import { useTerraceTextures } from './textureSource';

const FLOOR_Y = -3.0;
const RAIL_Z = -8.2;

function Chair({ x, z, yaw }: { x: number; z: number; yaw: number }) {
  const metal = '#2d2a28';
  const wood = '#8a5a35';
  return (
    <group position={[x, FLOOR_Y, z]} rotation={[0, yaw, 0]}>
      <mesh position={[0, 1.55, 0]} castShadow>
        <cylinderGeometry args={[0.85, 0.85, 0.12, 24]} />
        <meshStandardMaterial color={wood} roughness={0.7} />
      </mesh>
      {[0, 1, 2, 3].map((i) => {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        return (
          <mesh key={i} position={[Math.cos(a) * 0.62, 0.78, Math.sin(a) * 0.62]} rotation={[Math.sin(a) * 0.08, 0, -Math.cos(a) * 0.08]}>
            <cylinderGeometry args={[0.04, 0.04, 1.56, 8]} />
            <meshStandardMaterial color={metal} metalness={0.6} roughness={0.4} />
          </mesh>
        );
      })}
      <mesh position={[0, 2.45, 0.78]} rotation={[0.12, 0, 0]}>
        <torusGeometry args={[0.7, 0.06, 8, 24, Math.PI]} />
        <meshStandardMaterial color={metal} metalness={0.6} roughness={0.4} />
      </mesh>
      <mesh position={[0, 2.05, 0.8]} rotation={[0.12, 0, 0]}>
        <boxGeometry args={[1.3, 0.5, 0.06]} />
        <meshStandardMaterial color={wood} roughness={0.7} />
      </mesh>
    </group>
  );
}

function Plant({ x, z, s = 1 }: { x: number; z: number; s?: number }) {
  return (
    <group position={[x, FLOOR_Y, z]} scale={s}>
      <mesh position={[0, 0.7, 0]}>
        <cylinderGeometry args={[0.75, 0.55, 1.4, 16]} />
        <meshStandardMaterial color="#b5652e" roughness={0.85} />
      </mesh>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <mesh key={i} position={[Math.cos(i) * 0.45, 1.9 + (i % 3) * 0.45, Math.sin(i * 1.7) * 0.45]}>
          <icosahedronGeometry args={[0.65 - (i % 3) * 0.08, 0]} />
          <meshStandardMaterial color={i % 2 ? '#3f7a3a' : '#2f6330'} roughness={0.9} flatShading />
        </mesh>
      ))}
    </group>
  );
}

/** Warm bulbs on a sagging wire between posts along the railing. */
function StringLights() {
  const { bulbs, wire } = useMemo(() => {
    const posts = [-13, -6.5, 0, 6.5, 13];
    const pts: THREE.Vector3[] = [];
    for (let p = 0; p < posts.length - 1; p++) {
      const a = posts[p]!;
      const b = posts[p + 1]!;
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        pts.push(new THREE.Vector3(a + (b - a) * t, 1.9 - Math.sin(Math.PI * t) * 0.9, RAIL_Z + 0.2));
      }
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    return { bulbs: pts.filter((_, i) => i % 2 === 0), wire: geo };
  }, []);
  const mesh = useMemo(() => {
    const m = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 10, 8), new THREE.MeshBasicMaterial({ color: '#ffd58a', toneMapped: false }), bulbs.length);
    const mat = new THREE.Matrix4();
    bulbs.forEach((p, i) => m.setMatrixAt(i, mat.makeTranslation(p.x, p.y - 0.1, p.z)));
    return m;
  }, [bulbs]);
  return (
    <group>
      <primitive object={mesh} />
      <lineSegments geometry={wire}>
        <lineBasicMaterial color="#1c1612" />
      </lineSegments>
      {[-13, -6.5, 0, 6.5, 13].map((x) => (
        <mesh key={x} position={[x, FLOOR_Y + 2.6, RAIL_Z + 0.2]}>
          <cylinderGeometry args={[0.06, 0.06, 5.2, 8]} />
          <meshStandardMaterial color="#1f1b18" metalness={0.5} roughness={0.5} />
        </mesh>
      ))}
    </group>
  );
}

export function Terrace({ shadows }: { shadows: boolean }) {
  const tex = useTerraceTextures();
  if (!tex) return <color attach="background" args={['#1a1230']} />; // the phone apps load the pictures first
  return (
    <group>
      <color attach="background" args={['#1a1230']} />
      <fog attach="fog" args={['#2a1838', 22, 95]} />
      <hemisphereLight args={['#8c7bd0', '#3a2414', 0.75]} />
      <directionalLight
        position={[-6, 14, 9]}
        intensity={1.6}
        color="#ffe2b8"
        castShadow={shadows}
        shadow-mapSize={[1024, 1024]}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-bias={-0.0004}
      />
      <pointLight position={[0, 5.5, -1]} intensity={22} distance={16} color="#ffcf8a" />
      <pointLight position={[0, 1.6, RAIL_Z + 1]} intensity={14} distance={10} color="#ffb870" />

      {/* table */}
      <mesh position={[0, -0.1, 0]} receiveShadow castShadow>
        <cylinderGeometry args={[TABLE_RADIUS, TABLE_RADIUS, 0.2, 64]} />
        <meshStandardMaterial map={tex.wood} roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.002, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <circleGeometry args={[TABLE_RADIUS - 0.45, 64]} />
        <meshStandardMaterial map={tex.mat} roughness={0.95} />
      </mesh>
      <mesh position={[0, -1.6, 0]}>
        <cylinderGeometry args={[0.35, 0.55, 2.8, 16]} />
        <meshStandardMaterial color="#2a211b" roughness={0.6} />
      </mesh>

      {/* terrace floor */}
      <mesh position={[0, FLOOR_Y, 0]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
        <planeGeometry args={[40, 2 * Math.abs(RAIL_Z)]} />
        <meshStandardMaterial map={tex.tiles} roughness={0.9} />
      </mesh>
      {/* railing */}
      <mesh position={[0, FLOOR_Y + 1.15, RAIL_Z]}>
        <boxGeometry args={[40, 0.12, 0.18]} />
        <meshStandardMaterial color="#1f1b18" metalness={0.5} roughness={0.5} />
      </mesh>
      {Array.from({ length: 41 }, (_, i) => (
        <mesh key={i} position={[-20 + i, FLOOR_Y + 0.58, RAIL_Z]}>
          <boxGeometry args={[0.05, 1.15, 0.05]} />
          <meshStandardMaterial color="#1f1b18" metalness={0.5} roughness={0.5} />
        </mesh>
      ))}
      <StringLights />

      {/* the city below */}
      <mesh position={[0, -34, -70]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[260, 130]} />
        <meshBasicMaterial map={tex.city} />
      </mesh>

      <Chair x={-6.3} z={0.2} yaw={Math.PI / 2} />
      <Chair x={6.3} z={0.2} yaw={-Math.PI / 2} />
      <Chair x={0} z={-6.2} yaw={0} />
      <Plant x={-9.5} z={-6} s={1.2} />
      <Plant x={9.8} z={-5.5} />
      <Plant x={-10.5} z={4.5} s={0.9} />
      <Plant x={10.5} z={5} s={1.1} />
    </group>
  );
}
