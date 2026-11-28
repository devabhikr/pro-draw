import { describe, expect, it } from 'vitest';
import { contours, DEFAULT_TRACE, signedArea, trace, type TraceImage } from './trace';

/** Builds a black-on-white RGBA image from rows of '#' (ink) and '.' (paper). */
function img(rows: string[], scale = 1): TraceImage {
  const H = rows.length * scale;
  const W = rows[0].length * scale;
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const v = rows[Math.floor(y / scale)][Math.floor(x / scale)] === '#' ? 0 : 255;
      data.set([v, v, v, 255], (y * W + x) * 4);
    }
  return { data, width: W, height: H };
}

const maskOf = (rows: string[]) => Uint8Array.from(rows.join('').split('').map((c) => (c === '#' ? 1 : 0)));

describe('contours', () => {
  it('finds one clockwise outline for a solid block', () => {
    const rows = ['....', '.##.', '.##.', '....'];
    const loops = contours(maskOf(rows), 4, 4);
    expect(loops).toHaveLength(1);
    expect(signedArea(loops[0])).toBe(4);
  });

  it('finds an outer outline and a hole with opposite orientation', () => {
    const rows = ['#####', '#...#', '#...#', '#####'];
    const loops = contours(maskOf(rows), 5, 4);
    const areas = loops.map(signedArea).sort((a, b) => a - b);
    expect(areas).toEqual([-6, 20]);
  });

  it('keeps diagonally touching pixels as separate shapes', () => {
    const rows = ['#.', '.#'];
    expect(contours(maskOf(rows), 2, 2)).toHaveLength(2);
  });
});

describe('trace', () => {
  it('produces a compound shape with a hole and drops specks', () => {
    const rows = ['..........', '.######...', '.#....#...', '.#....#..#', '.######...', '..........'];
    const shapes = trace(img(rows, 8), { ...DEFAULT_TRACE, mode: 'shapes', centerline: false, noise: 100 });
    expect(shapes).toHaveLength(1);
    expect(shapes[0].holes).toHaveLength(1);
    expect(shapes[0].color).toBe('#000000');
    expect(shapes[0].outer.length).toBeGreaterThanOrEqual(4);
  });

  it('places anchors in document coordinates', () => {
    const shapes = trace(img(['....', '.##.', '.##.', '....'], 10), { ...DEFAULT_TRACE, mode: 'shapes', centerline: false, noise: 4 }, { scale: 2, offset: { x: 100, y: 50 } });
    expect(shapes).toHaveLength(1);
    const xs = shapes[0].outer.map((a) => a.x);
    const ys = shapes[0].outer.map((a) => a.y);
    expect(Math.min(...xs)).toBeGreaterThan(115);
    expect(Math.max(...xs)).toBeLessThan(165);
    expect(Math.min(...ys)).toBeGreaterThan(65);
  });

  it('traces each luminance band when levels > 1', () => {
    const rows = ['......', '.####.', '.####.', '......'];
    const im = img(rows, 6);
    // Make the block mid-grey so it is only ink in the lighter band.
    for (let i = 0; i < im.data.length; i += 4) if (im.data[i] === 0) im.data.set([150, 150, 150], i);
    const shapes = trace(im, { ...DEFAULT_TRACE, mode: 'shapes', centerline: false, levels: 3 });
    expect(new Set(shapes.map((s) => s.level)).size).toBe(1);
  });

  it('traces a thick line art stroke as ONE open single line (centerline)', () => {
    const W = 80;
    const H = 30;
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    for (let y = 12; y < 18; y++) for (let x = 10; x < 70; x++) data.set([0, 0, 0, 255], (y * W + x) * 4);
    const shapes = trace({ data, width: W, height: H }, { ...DEFAULT_TRACE, mode: 'shapes', centerline: true });
    expect(shapes).toHaveLength(1);
    const s = shapes[0];
    expect(s.line?.closed).toBe(false);
    expect(s.holes).toHaveLength(0);
    // Runs along the middle of the 6 px band, close to its full length.
    for (const a of s.outer) expect(Math.abs(a.y - 15)).toBeLessThan(1.5);
    const xs = s.outer.map((a) => a.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(45);
    expect(s.line!.width).toBeGreaterThan(3);
    expect(s.line!.width).toBeLessThan(9);
  });

  it('traces a ring drawn with a thick pen as one closed single line', () => {
    const W = 60;
    const H = 60;
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const r = Math.hypot(x + 0.5 - 30, y + 0.5 - 30);
        if (r > 17 && r < 22) data.set([0, 0, 0, 255], (y * W + x) * 4);
      }
    const shapes = trace({ data, width: W, height: H }, { ...DEFAULT_TRACE, mode: 'shapes', centerline: true });
    expect(shapes).toHaveLength(1);
    expect(shapes[0].line?.closed).toBe(true);
  });

  it('traces crossing lines (a +) as a few clean strokes, not scraps', () => {
    const W = 70;
    const H = 70;
    const data = new Uint8ClampedArray(W * H * 4).fill(255);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        if ((y >= 32 && y < 38 && x >= 8 && x < 62) || (x >= 32 && x < 38 && y >= 8 && y < 62)) data.set([0, 0, 0, 255], (y * W + x) * 4);
    const shapes = trace({ data, width: W, height: H }, { ...DEFAULT_TRACE, mode: 'shapes', centerline: true });
    expect(shapes.length).toBeGreaterThanOrEqual(2);
    expect(shapes.length).toBeLessThanOrEqual(4);
    expect(shapes.every((s) => s.line && !s.line.closed)).toBe(true);
  });

  it('keeps the double-line outline trace when centerline is off', () => {
    const rows = ['..........', '.########.', '..........'];
    const shapes = trace(img(rows, 6), { ...DEFAULT_TRACE, mode: 'shapes', centerline: false });
    expect(shapes).toHaveLength(1);
    expect(shapes[0].line).toBeUndefined();
  });

  it('separates touching regions of different colours in colours mode', () => {
    const W = 60;
    const H = 40;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const inBlue = x >= 5 && x < 30 && y >= 5 && y < 35;
        const inRed = x >= 30 && x < 55 && y >= 5 && y < 35;
        data.set(inBlue ? [40, 100, 230, 255] : inRed ? [220, 40, 40, 255] : [255, 255, 255, 255], (y * W + x) * 4);
      }
    const shapes = trace({ data, width: W, height: H }, { ...DEFAULT_TRACE, colors: 4, noise: 10 });
    expect(shapes).toHaveLength(2);
    expect(shapes.map((s) => s.color).sort()).toEqual(['#2864e6', '#dc2828']);
  });
});
