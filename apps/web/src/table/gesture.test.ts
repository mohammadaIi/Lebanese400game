import { describe, expect, it } from 'vitest';
import { classifySwipe, pastPlayLine, playLine, SWIPE } from './gesture';

describe('swipe to play (owner, 2026-12-01)', () => {
  const phone = 664;
  const desktop = 760;

  it('a touch without moving is a tap — however long it lasts', () => {
    expect(classifySwipe({ dx: 0, dy: 0, vy: 0, viewportH: phone })).toBe('tap');
    expect(classifySwipe({ dx: 6, dy: -9, vy: 0, viewportH: phone })).toBe('tap');
  });

  it('sliding up past the play line plays the card, slowly or not', () => {
    for (const h of [phone, desktop, 1200]) {
      const line = playLine(h);
      expect(classifySwipe({ dx: 0, dy: -line, vy: 0, viewportH: h })).toBe('play');
      expect(classifySwipe({ dx: 20, dy: -line - 40, vy: 0.1, viewportH: h })).toBe('play');
      expect(classifySwipe({ dx: 0, dy: -(line - 2), vy: 0, viewportH: h })).toBe('cancel');
    }
    expect(playLine(400)).toBe(SWIPE.minPx); // never too short on small screens
    expect(playLine(1200)).toBe(100);
  });

  it('a quick flick plays from a shorter distance', () => {
    expect(classifySwipe({ dx: 0, dy: -30, vy: 1.2, viewportH: desktop })).toBe('play');
    expect(classifySwipe({ dx: 0, dy: -30, vy: 0.2, viewportH: desktop })).toBe('cancel');
    expect(classifySwipe({ dx: 0, dy: -20, vy: 2, viewportH: desktop })).toBe('cancel'); // too short even for a flick
  });

  it('sideways, downward or short slides play nothing', () => {
    expect(classifySwipe({ dx: 150, dy: -20, vy: 0, viewportH: desktop })).toBe('cancel'); // browsing the hand
    expect(classifySwipe({ dx: -120, dy: -90, vy: 0.3, viewportH: desktop })).toBe('cancel'); // more sideways than up
    expect(classifySwipe({ dx: 0, dy: 120, vy: -1, viewportH: desktop })).toBe('cancel'); // downward
    expect(classifySwipe({ dx: 0, dy: -25, vy: 0, viewportH: desktop })).toBe('cancel');
  });

  it('the card glows exactly when letting go would play it (by distance)', () => {
    const line = playLine(desktop);
    expect(pastPlayLine(0, -line, desktop)).toBe(true);
    expect(pastPlayLine(0, -(line - 1), desktop)).toBe(false);
    expect(pastPlayLine(200, -line, desktop)).toBe(false);
  });
});
