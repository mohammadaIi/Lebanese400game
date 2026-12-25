/**
 * The game's mark, from the card back (D20, D55): a red oval tilted like the card's,
 * with the yellow «400» on top. Painted in the browser by tools/icons/make.ts.
 */
const RED = '#e0262f';
const YELLOW = '#ffd400';
const INK = '#141414';
export const BLACK = '#0d0d0d';
const FONT = '"Cairo", "Arial Black", Arial, sans-serif';

export interface MarkOptions {
  /** Fill the square with the card back's black first (app icon), else transparent. */
  background: string | null;
  /** Part of the square the mark fills (Android's adaptive icons keep to the middle). */
  scale: number;
  /** One colour on transparent (Android's notification and themed icons, browsers' badge). */
  mono: boolean;
}

export function paintMark(canvas: HTMLCanvasElement, size: number, o: MarkOptions): void {
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  if (o.background) {
    ctx.fillStyle = o.background;
    ctx.fillRect(0, 0, size, size);
  }
  const s = size * o.scale;
  ctx.save();
  ctx.translate(size / 2, size / 2);
  // the oval
  ctx.save();
  ctx.rotate(0.55);
  ctx.beginPath();
  ctx.ellipse(0, 0, s * 0.3, s * 0.44, 0, 0, Math.PI * 2);
  ctx.fillStyle = o.mono ? '#ffffff' : RED;
  ctx.fill();
  ctx.restore();
  // «400»: slanted, outlined, a soft shadow (as on the card back)
  ctx.save();
  ctx.rotate(-0.42);
  ctx.transform(1, 0, -0.16, 1, 0, 0);
  ctx.font = `900 ${s * 0.36}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  const y = s * 0.03;
  if (o.mono) {
    // one colour: the number is cut out of the oval, with a gap where the outline was
    ctx.globalCompositeOperation = 'destination-out';
    ctx.lineWidth = s * 0.05;
    ctx.strokeText('400', 0, y);
    ctx.fillText('400', 0, y);
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = '#ffffff';
    ctx.fillText('400', 0, y);
  } else {
    ctx.shadowColor = 'rgba(0,0,0,0.5)';
    ctx.shadowOffsetX = s * 0.012;
    ctx.shadowOffsetY = s * 0.016;
    ctx.lineWidth = s * 0.05;
    ctx.strokeStyle = INK;
    ctx.strokeText('400', 0, y);
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = YELLOW;
    ctx.fillText('400', 0, y);
  }
  ctx.restore();
  ctx.restore();
}
