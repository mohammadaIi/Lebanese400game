/**
 * Original card artwork, drawn in code (D19: pure UNO style, D20: black & red "400" back).
 * All 52 faces + the back are painted into one atlas canvas (one GPU texture).
 */
import { type Card, DECK, type UnoColor } from '@l400/engine';

export const ATLAS = { size: 2048, cellW: 204, cellH: 320, cols: 10 } as const;
export const BACK_INDEX = 52;

export const UNO_COLORS: Readonly<Record<UnoColor, string>> = {
  red: '#e0262f',
  blue: '#1561c9',
  yellow: '#f4c20d',
  green: '#27a243',
};

const INK = '#141414';
const FONT = '"Cairo", "Arial Black", Arial, sans-serif';

/** Atlas cell for a card index (0..51 = DECK order, 52 = back). */
export function cellOf(index: number): { x: number; y: number } {
  return { x: (index % ATLAS.cols) * ATLAS.cellW, y: Math.floor(index / ATLAS.cols) * ATLAS.cellH };
}

/** What a face shows — pure data, unit-tested. */
export function faceSpec(card: Card): { color: string; center: 'text' | 'draw2' | 'reverse' | 'skip'; label: string; underline: boolean } {
  const s = card.unoSymbol;
  const center = s === 'draw2' ? 'draw2' : s === 'reverse' ? 'reverse' : s === 'skip' ? 'skip' : 'text';
  return { color: UNO_COLORS[card.unoColor], center, label: card.unoLabel, underline: s === '6' || s === '9' };
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function outlinedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, fill: string, stroke: number, underline = false): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.transform(1, 0, -0.16, 1, 0, 0); // italic slant
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = stroke;
  ctx.strokeStyle = INK;
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = fill;
  ctx.fillText(text, 0, 0);
  if (underline) {
    const w = size * 0.42;
    ctx.fillStyle = INK;
    ctx.fillRect(-w / 2 - 2, size * 0.42 - 2, w + 4, size * 0.09 + 4);
    ctx.fillStyle = fill;
    ctx.fillRect(-w / 2, size * 0.42, w, size * 0.09);
  }
  ctx.restore();
}

/** Two small overlapping cards (+2). */
function drawTwoCards(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale: number, color: string): void {
  const w = 44 * scale;
  const h = 64 * scale;
  for (const [dx, dy] of [
    [-13, 9],
    [13, -9],
  ] as const) {
    ctx.save();
    ctx.translate(cx + dx * scale, cy + dy * scale);
    ctx.rotate(-0.2);
    roundRect(ctx, -w / 2, -h / 2, w, h, 7 * scale);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 4 * scale;
    ctx.strokeStyle = INK;
    ctx.stroke();
    roundRect(ctx, -w / 2 + 5 * scale, -h / 2 + 5 * scale, w - 10 * scale, h - 10 * scale, 4 * scale);
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2.5 * scale;
    ctx.stroke();
    ctx.restore();
  }
}

/** Two curved arrows chasing each other (Reverse). */
function drawReverse(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale: number, color: string): void {
  const r = 34 * scale;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.6);
  for (const flip of [0, Math.PI]) {
    ctx.save();
    ctx.rotate(flip);
    ctx.beginPath();
    ctx.arc(0, 0, r, Math.PI * 1.05, Math.PI * 1.85);
    ctx.lineWidth = 16 * scale;
    ctx.lineCap = 'butt';
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.lineWidth = 10 * scale;
    ctx.strokeStyle = color;
    ctx.stroke();
    // arrow head at the end of the arc
    const a = Math.PI * 1.85;
    const hx = Math.cos(a) * r;
    const hy = Math.sin(a) * r;
    ctx.translate(hx, hy);
    ctx.rotate(a + Math.PI / 2);
    ctx.beginPath();
    ctx.moveTo(0, -16 * scale);
    ctx.lineTo(18 * scale, 0);
    ctx.lineTo(0, 16 * scale);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 3.5 * scale;
    ctx.strokeStyle = INK;
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/** Circle with a slash (Stop / Skip). */
function drawSkip(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale: number, color: string): void {
  const r = 34 * scale;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.lineWidth = 18 * scale;
  ctx.strokeStyle = INK;
  ctx.stroke();
  ctx.lineWidth = 12 * scale;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.rotate(-Math.PI / 4);
  ctx.fillStyle = INK;
  ctx.fillRect(-r - 3 * scale, -9 * scale, 2 * r + 6 * scale, 18 * scale);
  ctx.fillStyle = color;
  ctx.fillRect(-r, -6 * scale, 2 * r, 12 * scale);
  ctx.restore();
}

function drawSymbol(ctx: CanvasRenderingContext2D, spec: ReturnType<typeof faceSpec>, cx: number, cy: number, scale: number, fill: string, textSize: number): void {
  if (spec.center === 'draw2') {
    if (scale > 0.6) drawTwoCards(ctx, cx, cy, scale, fill);
    else outlinedText(ctx, '+2', cx, cy, textSize, fill, 5);
  } else if (spec.center === 'reverse') drawReverse(ctx, cx, cy, scale, fill);
  else if (spec.center === 'skip') drawSkip(ctx, cx, cy, scale, fill);
  else outlinedText(ctx, spec.label, cx, cy, textSize, fill, scale > 0.6 ? 9 : 5, spec.underline);
}

export function drawFace(ctx: CanvasRenderingContext2D, card: Card, x: number, y: number): void {
  const { cellW: w, cellH: h } = ATLAS;
  const spec = faceSpec(card);
  ctx.save();
  ctx.translate(x, y);
  ctx.clearRect(0, 0, w, h);
  roundRect(ctx, 0, 0, w, h, 20);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  roundRect(ctx, 11, 11, w - 22, h - 22, 13);
  ctx.fillStyle = spec.color;
  ctx.fill();
  // tilted white oval
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(0.55);
  ctx.beginPath();
  ctx.ellipse(0, 0, w * 0.33, h * 0.44, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
  // big centre symbol, with a soft shadow
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowOffsetX = 5;
  ctx.shadowOffsetY = 5;
  drawSymbol(ctx, spec, w / 2, h / 2 + 4, 1.25, spec.color, 150);
  ctx.restore();
  // corner indices (top-left, and rotated bottom-right)
  for (const flip of [false, true]) {
    ctx.save();
    if (flip) {
      ctx.translate(w, h);
      ctx.rotate(Math.PI);
    }
    drawSymbol(ctx, spec, 38, 46, 0.48, '#ffffff', 46);
    ctx.restore();
  }
  ctx.restore();
}

export function drawBack(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  const { cellW: w, cellH: h } = ATLAS;
  ctx.save();
  ctx.translate(x, y);
  ctx.clearRect(0, 0, w, h);
  roundRect(ctx, 0, 0, w, h, 20);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  roundRect(ctx, 11, 11, w - 22, h - 22, 13);
  ctx.fillStyle = '#0d0d0d';
  ctx.fill();
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(0.55);
  ctx.beginPath();
  ctx.ellipse(0, 0, w * 0.34, h * 0.45, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#e0262f';
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(-0.42);
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowOffsetX = 4;
  ctx.shadowOffsetY = 5;
  outlinedText(ctx, '400', 0, 6, 92, '#ffd400', 10);
  ctx.restore();
  ctx.restore();
}

/** Paint the full atlas. Waits for the Cairo font so numbers render correctly. */
export async function paintAtlas(canvas: HTMLCanvasElement): Promise<void> {
  try {
    await document.fonts.load(`900 100px "Cairo"`);
  } catch {
    /* fall back to system font */
  }
  canvas.width = ATLAS.size;
  canvas.height = ATLAS.size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D not available');
  DECK.forEach((card, i) => {
    const c = cellOf(i);
    drawFace(ctx, card, c.x, c.y);
  });
  const b = cellOf(BACK_INDEX);
  drawBack(ctx, b.x, b.y);
}
