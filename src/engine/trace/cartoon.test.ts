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

/** A small sun: yellow face, black ring, two dot eyes and four short diagonal rays. */
function sun(): TraceImage {
  const W = 140;
  const H = 140;
  const data = new Uint8ClampedArray(W * H * 4);
  const seg = (x: number, y: number, ax: number, ay: number, bx: number, by: number) => {
    const vx = bx - ax;
    const vy = by - ay;
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy)));
    return Math.hypot(x - ax - t * vx, y - ay - t * vy);
  };
  const rays = [
    [40, 40, 30, 30],
    [100, 40, 110, 30],
    [40, 100, 30, 110],
    [100, 100, 110, 110],
  ];
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const d = Math.hypot(x + 0.5 - 70, y + 0.5 - 70);
      let c = [255, 255, 255];
      if (d < 30) c = [250, 210, 60];
      if (d >= 30 && d < 33) c = [15, 15, 15];
      if (Math.hypot(x + 0.5 - 60, y + 0.5 - 64) < 3.2 || Math.hypot(x + 0.5 - 80, y + 0.5 - 64) < 3.2) c = [15, 15, 15];
      if (rays.some(([ax, ay, bx, by]) => seg(x + 0.5, y + 0.5, ax, ay, bx, by) < 1.6)) c = [15, 15, 15];
      data.set([...c, 255], (y * W + x) * 4);
    }
  return { data, width: W, height: H };
}

describe('traceCartoon: small details', () => {
  const r = traceCartoon(sun(), { ...DEFAULT_TRACE, mode: 'cartoon' });
  const near = (x: number, y: number) => r.lines.some((l) => l.anchors.some((a) => Math.hypot(a.x - x, a.y - y) < 6));
  it('keeps short diagonal lines (sun rays)', () => {
    for (const [x, y] of [[32, 32], [108, 32], [32, 108], [108, 108]]) expect(near(x, y)).toBe(true);
  });
  it('keeps dots (eyes) as short thick lines', () => {
    expect(near(60, 64)).toBe(true);
    expect(near(80, 64)).toBe(true);
  });
});

describe('traceCartoon: parts without outlines', () => {
  it('gives a flat yellow sun on a blue sky (no dark outline) its own line', () => {
    const W = 120;
    const H = 120;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const d = Math.hypot(x + 0.5 - 60, y + 0.5 - 60);
        const c = d < 30 ? [250, 210, 60] : [70, 150, 200];
        data.set([...c, 255], (y * W + x) * 4);
      }
    const r = traceCartoon({ data, width: W, height: H }, { ...DEFAULT_TRACE, mode: 'cartoon' });
    const ring = r.lines.find((l) => l.closed);
    expect(ring).toBeTruthy();
    for (const a of ring!.anchors) expect(Math.abs(Math.hypot(a.x - 60, a.y - 60) - 30)).toBeLessThan(3);
  });
  it('adds no extra line where the picture already has one', () => {
    const r = traceCartoon(picture(), { ...DEFAULT_TRACE, mode: 'cartoon' });
    expect(r.lines).toHaveLength(2);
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

  it('draws one thing at a time, like an artist: outline, its shapes, then its lines', () => {
    const ring = (cx: number, cy: number, r: number) => Array.from({ length: 24 }, (_, i) => ({ x: cx + r * Math.cos((i * Math.PI) / 12), y: cy + r * Math.sin((i * Math.PI) / 12) }));
    const seg = (ax: number, ay: number, bx: number, by: number) => Array.from({ length: 6 }, (_, i) => ({ x: ax + ((bx - ax) * i) / 5, y: ay + ((by - ay) * i) / 5 }));
    const item = (id: string, pts: { x: number; y: number }[], open: boolean) => {
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      const b = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
      return { id, b, area: Math.max(1, (b.maxX - b.minX) * (b.maxY - b.minY)), open, pts };
    };
    const items = [
      // A house: roof shape, walls as one open line under it, a window with a cross, a door.
      item('roof', [...seg(100, 300, 200, 200), ...seg(200, 200, 300, 300)], false),
      item('walls', [...seg(102, 302, 110, 420), ...seg(110, 420, 290, 420), ...seg(290, 420, 298, 302)], true),
      item('window', [...seg(130, 320, 170, 320), ...seg(170, 320, 170, 360), ...seg(170, 360, 130, 360)], false),
      item('cross', seg(150, 320, 150, 360), true),
      item('door', [...seg(220, 340, 260, 340), ...seg(260, 340, 260, 420), ...seg(220, 340, 220, 420)], false),
      // A sun: circle, rays a little apart from it, eyes and a smile inside.
      item('sun', ring(400, 100, 40), false),
      item('rayTop', seg(400, 48, 400, 36), true),
      item('rayLeft', seg(348, 100, 336, 100), true),
      item('eye', seg(390, 90, 390, 92), true),
      item('smile', seg(385, 115, 415, 115), true),
    ];
    const order = smartOrder(items);
    expect(order).toEqual(['roof', 'walls', 'window', 'cross', 'door', 'sun', 'rayTop', 'rayLeft', 'eye', 'smile']);
  });
});
