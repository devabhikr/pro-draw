import { describe, expect, it } from 'vitest';
import { colourName, hasOutlines, traceCartoon, traceLineArt } from './cartoon';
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

/** Paints a picture from a function of (x, y) → rgb. */
function paint(W: number, H: number, at: (x: number, y: number) => number[]): TraceImage {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([...at(x, y), 255], (y * W + x) * 4);
  return { data, width: W, height: H };
}

describe('traceCartoon: one shape per part', () => {
  it('makes a brick wall ONE red shape, with the brick lines as lines on top', () => {
    // Red box 40..160 x 40..120 with a black 4 px outline and 2 px brick lines.
    const img = paint(200, 160, (x, y) => {
      const inBox = x >= 40 && x < 160 && y >= 40 && y < 120;
      const edge = inBox && (x < 44 || x >= 156 || y < 44 || y >= 116);
      const row = Math.floor((y - 44) / 18);
      const brick = inBox && ((y - 44) % 18 < 2 || (x - 44 + (row % 2) * 15) % 30 < 2);
      return edge || brick ? [20, 20, 20] : inBox ? [210, 70, 60] : [255, 255, 255];
    });
    const r = traceCartoon(img, { ...DEFAULT_TRACE });
    expect(r.fills).toHaveLength(1);
    expect(colourName(r.fills[0].color)).toBe('Red');
    expect(r.lines.length).toBeGreaterThan(5);
  });

  it('keeps a faint thin line (lighter than the line darkness) instead of skipping it', () => {
    // Black ring, and a grey 2 px line across it that is never darker than 140.
    const img = paint(160, 160, (x, y) => {
      const d = Math.hypot(x - 80, y - 80);
      if (d >= 50 && d < 55) return [15, 15, 15];
      if (d < 50 && Math.abs(y - 80) < 1) return [140, 140, 150];
      return d < 50 ? [250, 220, 150] : [255, 255, 255];
    });
    const r = traceCartoon(img, { ...DEFAULT_TRACE });
    const across = r.lines.filter((l) => !l.closed && l.anchors.every((a) => Math.abs(a.y - 80) < 3));
    expect(across.length).toBe(1);
    const xs = across[0].anchors.map((a) => a.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(90);
  });

  it('keeps a bold square frame as ONE line, without black blobs at its corners', () => {
    // Thin 2 px circles and a line (they set the usual line width) and a bold 9 px square frame.
    const img = paint(220, 150, (x, y) => {
      const d = Math.hypot(x - 50, y - 70);
      if ((d >= 30 && d < 32) || (d >= 20 && d < 22) || (d >= 10 && d < 12)) return [10, 10, 10];
      if (y >= 130 && y < 132 && x >= 10 && x < 210) return [10, 10, 10];
      const inner = x >= 109 && x < 191 && y >= 29 && y < 111;
      const outer = x >= 100 && x < 200 && y >= 20 && y < 120;
      if (outer && !inner) return [10, 10, 10];
      return inner ? [170, 220, 255] : [255, 255, 255];
    });
    const r = traceCartoon(img, { ...DEFAULT_TRACE });
    const frame = r.lines.filter((l) => l.anchors.every((a) => a.x > 90));
    expect(frame).toHaveLength(1);
    expect(frame[0].closed).toBe(true);
    expect(frame[0].width).toBeGreaterThan(6);
    expect(r.fills.every((f) => colourName(f.color) !== 'Black')).toBe(true);
  });
});

describe('hasOutlines', () => {
  it('finds black outlines in a cartoon, but not in flat colour areas', () => {
    expect(hasOutlines(picture())).toBe(true);
    // Same disc without the black ring and line: colours only.
    const flat = paint(160, 160, (x, y) => (Math.hypot(x - 80, y - 70) < 40 ? [220, 30, 40] : [255, 255, 255]));
    expect(hasOutlines(flat)).toBe(false);
    // A big solid dark area is not an outline either.
    const dark = paint(160, 160, (x, y) => (Math.hypot(x - 80, y - 70) < 60 ? [20, 20, 30] : [255, 255, 255]));
    expect(hasOutlines(dark)).toBe(false);
  });
});

/** Black rings on white: `edges` gives each ring as two thin edges with a white strip between (a "double line"). */
function rings(edges: boolean): TraceImage {
  const W = 160;
  const H = 160;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x - 80, y - 80);
      const ink = edges ? (d >= 40 && d < 42) || (d >= 45 && d < 47) : d >= 40 && d < 46;
      const c = ink ? 10 : 255;
      data.set([c, c, c, 255], (y * W + x) * 4);
    }
  return { data, width: W, height: H };
}

describe('traceLineArt', () => {
  it('turns a black ring into ONE line along its middle, not two edges', () => {
    const r = traceLineArt(rings(false), { ...DEFAULT_TRACE, mode: 'shapes', threshold: 128 });
    expect(r.lines).toHaveLength(1);
    expect(r.fills).toHaveLength(0);
    const radii = r.lines[0].anchors.map((a) => Math.hypot(a.x - 80, a.y - 80));
    for (const rad of radii) expect(Math.abs(rad - 43)).toBeLessThan(2.5);
  });

  it('joins a double line into one when asked', () => {
    const o = { ...DEFAULT_TRACE, mode: 'shapes' as const, threshold: 128 };
    expect(traceLineArt(rings(true), o).lines).toHaveLength(2);
    const joined = traceLineArt(rings(true), { ...o, joinGap: 6 }).lines;
    expect(joined).toHaveLength(1);
    expect(joined[0].closed).toBe(true);
    // Along the middle of the pair (radius 40–47), not on one of the edges.
    for (const a of joined[0].anchors) expect(Math.abs(Math.hypot(a.x - 80, a.y - 80) - 43.5)).toBeLessThan(3.5);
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

describe('joinChains', () => {
  it('keeps a short line split into tiny pieces at two-chain bends (a smile), but still cuts real spurs', async () => {
    const { joinChains } = await import('./cartoon');
    const W = 100;
    const row = (y: number, x0: number, x1: number) => Array.from({ length: x1 - x0 + 1 }, (_, i) => y * W + x0 + i);
    // Smile: three 4-px pieces joined at nodes 0 and 1 (each shared by two chains only).
    const smile = [
      { pts: row(10, 0, 3), a: -1, b: 0 },
      { pts: row(10, 3, 6), a: 0, b: 1 },
      { pts: row(10, 6, 9), a: 1, b: -1 },
    ];
    const kept = joinChains(smile, W, 7, 3);
    expect(kept).toHaveLength(1);
    expect(kept[0].pts.length).toBeGreaterThanOrEqual(9);
    // A long line with a short spur hanging off a real junction (node 2, three chains).
    const spurred = [
      { pts: row(20, 0, 30), a: -1, b: 2 },
      { pts: row(20, 30, 60), a: 2, b: -1 },
      { pts: [21 * W + 30, 22 * W + 30, 23 * W + 30], a: 2, b: -1 },
    ];
    const out = joinChains(spurred, W, 7, 3);
    expect(out).toHaveLength(1);
    expect(out[0].pts.length).toBeGreaterThanOrEqual(60);
  });
});
