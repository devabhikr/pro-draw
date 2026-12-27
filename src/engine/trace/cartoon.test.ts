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

  it('keeps every white part of a black-and-white colouring page as its own shape', () => {
    // A white lipstick-like outline: cap, band and body, split by black lines.
    const img = paint(200, 260, (x, y) => {
      const inBox = x >= 50 && x < 150 && y >= 20 && y < 240;
      const edge = inBox && (x < 54 || x >= 146 || y < 24 || y >= 236 || (y >= 90 && y < 94) || (y >= 130 && y < 134));
      return edge ? [20, 20, 20] : [255, 255, 255];
    });
    const r = traceCartoon(img, { ...DEFAULT_TRACE });
    expect(r.fills).toHaveLength(3);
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

describe('shiny black eyes', () => {
  /** A thin black outline circle with a solid black eye inside it; the eye has a small white shine. */
  function eye(): TraceImage {
    const W = 200;
    const H = 200;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const d = Math.hypot(x - 100, y - 100);
        let c = [255, 255, 255];
        if (d >= 80 && d < 85) c = [10, 10, 10];
        if (Math.hypot(x - 100, y - 110) < 22) c = [10, 10, 10];
        if (Math.hypot(x - 108, y - 102) < 6) c = [255, 255, 255];
        data.set([...c, 255], (y * W + x) * 4);
      }
    return { data, width: W, height: H };
  }

  it('keeps the eye as a solid black shape with its white shine on top, not a ring of line', () => {
    const r = traceCartoon(eye(), DEFAULT_TRACE);
    expect(r.lines).toHaveLength(1); // only the big outline circle
    const dark = r.fills.filter((f) => parseInt(f.color.slice(1, 3), 16) < 60);
    expect(dark).toHaveLength(1);
    const shine = r.fills.find((f) => parseInt(f.color.slice(1, 3), 16) > 200 && f.outer.every((a) => Math.hypot(a.x - 108, a.y - 102) < 10));
    expect(shine).toBeTruthy();
    expect(r.fills.indexOf(shine!)).toBeGreaterThan(r.fills.indexOf(dark[0]));
  });
});

/** A penguin-like picture: one thick black ring (head and body) around a white belly, a thin-lined orange beak and feet. */
function blackBody(): TraceImage {
  const W = 300;
  const H = 340;
  const data = new Uint8ClampedArray(W * H * 4);
  const oval = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      let c = [255, 255, 255];
      for (const cx of [100, 200]) {
        if (oval(x, y, cx, 305, 46, 22)) c = [10, 10, 10];
        if (oval(x, y, cx, 305, 40, 16)) c = [247, 147, 32];
      }
      if (oval(x, y, 150, 160, 108, 140) || oval(x, y, 45, 190, 30, 55) || oval(x, y, 255, 190, 30, 55)) c = [10, 10, 10];
      if (oval(x, y, 150, 185, 84, 90)) c = [255, 255, 255];
      if (oval(x, y, 150, 150, 40, 24)) c = [10, 10, 10];
      if (oval(x, y, 150, 150, 34, 18)) c = [247, 147, 32];
      data.set([...c, 255], (y * W + x) * 4);
    }
  return { data, width: W, height: H };
}

describe('a big black body', () => {
  it('is a solid black part with a thin outline, not one huge line', () => {
    const r = traceCartoon(blackBody(), { ...DEFAULT_TRACE, mode: 'cartoon' });
    for (const l of r.lines) expect(l.width).toBeLessThan(12);
    const body = r.fills.find((f) => colourName(f.color) === 'Black')!;
    expect(body).toBeTruthy();
    // The belly stays open and the outline follows both edges.
    expect(body.holes).toHaveLength(1);
    expect(r.lines.filter((l) => l.closed && Math.max(...l.anchors.map((a) => a.x)) - Math.min(...l.anchors.map((a) => a.x)) > 150)).toHaveLength(2);
    expect(r.fills.filter((f) => colourName(f.color) === 'Orange')).toHaveLength(3);
  });

  it('keeps the belly open in line art too', () => {
    const r = traceLineArt(blackBody(), { ...DEFAULT_TRACE, mode: 'shapes' });
    expect(r.fills.some((f) => f.holes.length === 1)).toBe(true);
    for (const l of r.lines) expect(l.width).toBeLessThan(12);
  });
});

describe('traceCartoon: dark hair with black strands', () => {
  // Dark grey hair (black outline, two black strands) over a blue and white striped shirt.
  const W = 320;
  const H = 320;
  const at = (hair: number[]) => (x: number, y: number) => {
    const inHair = x >= 40 && x < 280 && y >= 30 && y < 200;
    if (inHair) {
      const edge = x < 46 || x >= 274 || y < 36 || y >= 194;
      const strand = y >= 60 && y < 170 && ((x >= 117 && x < 123) || (x >= 197 && x < 203));
      return edge || strand ? [3, 3, 3] : hair;
    }
    if (y >= 210 && y < 300 && x >= 40 && x < 280) return Math.floor((x - 40) / 5) % 2 ? [250, 250, 250] : [3, 41, 111];
    return [255, 255, 255];
  };

  it('keeps the hair a dark colour, the strands lines and the stripes apart', () => {
    const r = traceCartoon(paint(W, H, at([30, 28, 31])), { ...DEFAULT_TRACE, mode: 'cartoon' });
    expect(r.mixedWidths).toBe(true);
    expect(r.fills.some((f) => f.color === '#1e1c1f')).toBe(true);
    for (const cx of [120, 200]) expect(r.lines.some((l) => l.anchors.every((a) => Math.abs(a.x - cx) < 4))).toBe(true);
    expect(r.fills.filter((f) => colourName(f.color) === 'Blue').length).toBeGreaterThanOrEqual(20);
  });

  it('leaves a picture with only one black alone', () => {
    const r = traceCartoon(paint(W, H, at([3, 3, 3])), { ...DEFAULT_TRACE, mode: 'cartoon' });
    expect(r.mixedWidths).toBeUndefined();
    expect(r.fills.every((f) => f.color !== '#1e1c1f')).toBe(true);
  });

  it('does not treat a dark frame around the page as a dark colour area', () => {
    const r = traceCartoon(
      paint(W, H, (x, y) => (x < 20 || y < 20 || x >= 300 || y >= 300 ? [32, 33, 38] : Math.abs(Math.hypot(x - 160, y - 160) - 70) < 4 ? [3, 3, 3] : [255, 255, 255])),
      { ...DEFAULT_TRACE, mode: 'cartoon' },
    );
    expect(r.mixedWidths).toBeUndefined();
  });
});
