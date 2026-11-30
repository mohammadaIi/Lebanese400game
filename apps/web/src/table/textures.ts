/**
 * Procedural textures for the café terrace (D18) — painted in code, no image files.
 */
import * as THREE from 'three';

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function rand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function toTexture(c: HTMLCanvasElement, repeat = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat !== 1) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat, repeat);
  }
  return t;
}

/** Warm walnut planks with grain. */
export function woodTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 1024);
  const r = rand(7);
  const planks = 6;
  for (let p = 0; p < planks; p++) {
    const y0 = (p * 1024) / planks;
    const tone = 0.85 + r() * 0.25;
    ctx.fillStyle = `rgb(${Math.round(112 * tone)},${Math.round(68 * tone)},${Math.round(38 * tone)})`;
    ctx.fillRect(0, y0, 1024, 1024 / planks);
    for (let k = 0; k < 70; k++) {
      const yy = y0 + r() * (1024 / planks);
      ctx.strokeStyle = `rgba(${r() < 0.5 ? '60,34,18' : '150,98,58'},${0.18 + r() * 0.25})`;
      ctx.lineWidth = 0.6 + r() * 2;
      ctx.beginPath();
      for (let x = 0; x <= 1024; x += 16) ctx.lineTo(x, yy + Math.sin(x / (60 + r() * 40) + k) * 3);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(25,12,5,0.55)';
    ctx.fillRect(0, y0, 1024, 3);
  }
  return toTexture(c);
}

/** Woven café table mat with a Levantine eight-point-star pattern (muted so cards pop). */
export function matTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(1024, 1024);
  ctx.fillStyle = '#7a2b25';
  ctx.fillRect(0, 0, 1024, 1024);
  const r = rand(3);
  for (let i = 0; i < 9000; i++) {
    ctx.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,230,200'},${r() * 0.05})`;
    ctx.fillRect(r() * 1024, r() * 1024, 2, 2);
  }
  const star = (x: number, y: number, s: number, fill: string) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = fill;
    for (const a of [0, Math.PI / 4]) {
      ctx.save();
      ctx.rotate(a);
      ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.restore();
    }
    ctx.restore();
  };
  const step = 128;
  for (let y = 0; y <= 1024; y += step) {
    for (let x = 0; x <= 1024; x += step) {
      star(x, y, 58, 'rgba(232,196,128,0.22)');
      star(x, y, 34, 'rgba(122,43,37,1)');
      star(x, y, 14, 'rgba(232,196,128,0.3)');
      star(x + step / 2, y + step / 2, 22, 'rgba(60,90,60,0.35)');
    }
  }
  // border bands
  for (const [inset, col] of [
    [18, 'rgba(232,196,128,0.55)'],
    [34, 'rgba(60,90,60,0.6)'],
  ] as const) {
    ctx.strokeStyle = col;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(512, 512, 512 - inset, 0, Math.PI * 2);
    ctx.stroke();
  }
  return toTexture(c);
}

/** Classic Lebanese cement floor tile (repeats). */
export function tileTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = '#d9cbb0';
  ctx.fillRect(0, 0, 256, 256);
  ctx.translate(128, 128);
  ctx.fillStyle = '#2f6f73';
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2);
    ctx.beginPath();
    ctx.moveTo(0, -18);
    ctx.quadraticCurveTo(52, -70, 0, -122);
    ctx.quadraticCurveTo(-52, -70, 0, -18);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = '#b5652e';
  for (let i = 0; i < 4; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 2 + Math.PI / 4);
    ctx.beginPath();
    ctx.arc(0, -96, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.beginPath();
  ctx.arc(0, 0, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,30,20,0.35)';
  ctx.lineWidth = 3;
  ctx.strokeRect(-128, -128, 256, 256);
  return toTexture(c, 10);
}

/** Beirut by night, seen from above: streets and windows glowing. */
export function cityTexture(): THREE.CanvasTexture {
  const [c, ctx] = canvas(2048, 2048);
  const g = ctx.createLinearGradient(0, 0, 0, 2048);
  g.addColorStop(0, '#120c22');
  g.addColorStop(1, '#0b0a14');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 2048, 2048);
  const r = rand(11);
  for (let i = 0; i < 1400; i++) {
    const w = 18 + r() * 60;
    const h = 18 + r() * 60;
    const x = r() * 2048;
    const y = r() * 2048;
    ctx.fillStyle = `rgba(${20 + r() * 25},${16 + r() * 18},${34 + r() * 30},1)`;
    ctx.fillRect(x, y, w, h);
    for (let k = 0; k < 6; k++) {
      if (r() < 0.55) continue;
      ctx.fillStyle = r() < 0.8 ? `rgba(255,${190 + r() * 50},${110 + r() * 60},${0.5 + r() * 0.5})` : 'rgba(170,210,255,0.8)';
      ctx.fillRect(x + r() * w, y + r() * h, 2 + r() * 3, 2 + r() * 3);
    }
  }
  // glowing avenues
  for (let i = 0; i < 18; i++) {
    ctx.strokeStyle = `rgba(255,170,90,${0.25 + r() * 0.35})`;
    ctx.lineWidth = 2 + r() * 4;
    ctx.beginPath();
    const vertical = r() < 0.5;
    const o = r() * 2048;
    if (vertical) {
      ctx.moveTo(o, 0);
      ctx.lineTo(o + (r() - 0.5) * 400, 2048);
    } else {
      ctx.moveTo(0, o);
      ctx.lineTo(2048, o + (r() - 0.5) * 400);
    }
    ctx.stroke();
  }
  const t = toTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}
