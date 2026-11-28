import { describe, expect, it } from 'vitest';
import { colourName, traceCartoon } from './cartoon';
import { DEFAULT_TRACE, type TraceImage } from './trace';
import { smartOrder } from '../animation/drawAnim';

/** A red disc with a thick black ring around it and a black stroke under it, on white. */
function picture(): TraceImage {
  const W = 160;
  const H = 160;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x - 80, y - 70);
      let c = [255, 255, 255];
      if (d < 40) c = [220, 30, 40];
      if (d >= 40 && d < 46) c = [10, 10, 10];
      if (y >= 130 && y < 136 && x >= 30 && x < 130) c = [10, 10, 10];
      data.set([...c, 255], (y * W + x) * 4);
    }
  return { data, width: W, height: H };
}

describe('traceCartoon', () => {
  const r = traceCartoon(picture(), { ...DEFAULT_TRACE, mode: 'cartoon' });

  it('turns the ring into one closed centre line and the stroke into one open line', () => {
    expect(r.lines).toHaveLength(2);
    const ring = r.lines.find((l) => l.closed)!;
    const bar = r.lines.find((l) => !l.closed)!;
    expect(ring).toBeTruthy();
    expect(bar).toBeTruthy();
    // Line widths follow the ink (6 px).
    expect(ring.width).toBeGreaterThan(4);
    expect(ring.width).toBeLessThan(9);
    // The ring line runs along the middle of the ink (radius about 43).
    const radii = ring.anchors.map((a) => Math.hypot(a.x - 80, a.y - 70));
    for (const rad of radii) expect(Math.abs(rad - 43)).toBeLessThan(2.5);
    // Smooth: a circle needs only a few nodes.
    expect(ring.anchors.length).toBeLessThanOrEqual(12);
    expect(bar.anchors.length).toBeLessThanOrEqual(4);
  });

  it('fills the area inside the ring up to the middle of the line', () => {
    expect(r.fills).toHaveLength(1);
    const f = r.fills[0];
    expect(colourName(f.color)).toBe('Red');
    const radii = f.outer.map((a) => Math.hypot(a.x - 80, a.y - 70));
    for (const rad of radii) expect(rad).toBeGreaterThan(40);
  });
});

describe('smartOrder', () => {
  const box = (id: string, minX: number, minY: number, maxX: number, maxY: number) => ({ id, b: { minX, minY, maxX, maxY }, area: (maxX - minX) * (maxY - minY) });
  it('draws the big outline first, then the parts inside it, then the next big part', () => {
    const items = [
      box('eyeR', 60, 30, 70, 40),
      box('body', 10, 100, 90, 200),
      box('pupilL', 33, 33, 37, 37),
      box('head', 0, 0, 100, 90),
      box('eyeL', 30, 30, 40, 40),
      box('paw', 20, 180, 30, 195),
      box('mouth', 40, 60, 60, 70),
    ];
    expect(smartOrder(items)).toEqual(['head', 'eyeL', 'pupilL', 'eyeR', 'mouth', 'body', 'paw']);
  });
});
