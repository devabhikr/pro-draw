import { describe, expect, it } from 'vitest';
import { regionAt, regionToShape, resample, strokeToGeometry } from './handSteps';
import type { Vec2 } from '@/types/document';

const line = (a: Vec2, b: Vec2, n = 20): Vec2[] => Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / n, y: a.y + ((b.y - a.y) * i) / n }));
const square = (x: number, y: number, s: number, gap = 0): Vec2[] => [
  ...line({ x, y }, { x: x + s, y }),
  ...line({ x: x + s, y }, { x: x + s, y: y + s }).slice(1),
  ...line({ x: x + s, y: y + s }, { x, y: y + s }).slice(1),
  ...line({ x, y: y + s }, { x: x + gap, y: y + gap }).slice(1),
];

describe('hand-drawn steps', () => {
  it('resamples at an even spacing and keeps the ends', () => {
    const r = resample([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }], 2);
    expect(r[0]).toEqual({ x: 0, y: 0 });
    expect(r[r.length - 1]).toEqual({ x: 10, y: 10 });
    expect(r.length).toBe(11);
  });

  it('closes a square drawn in one go that ends near its start', () => {
    const g = strokeToGeometry(square(100, 100, 200, 8), { closeDistance: 20, snapDistance: 14, snapPoints: [] });
    expect(g?.closed).toBe(true);
    expect(g!.anchors.length).toBeGreaterThanOrEqual(4);
  });

  it('keeps an open line open, and joins its ends onto earlier lines', () => {
    // A roof from near the square's top-left corner to near its top-right corner.
    const roof = [...line({ x: 103, y: 96 }, { x: 200, y: 20 }), ...line({ x: 200, y: 20 }, { x: 297, y: 104 }).slice(1)];
    const g = strokeToGeometry(roof, { closeDistance: 20, snapDistance: 14, snapPoints: [{ x: 100, y: 100 }, { x: 300, y: 100 }] });
    expect(g?.closed).toBe(false);
    const a = g!.anchors;
    expect(a[0].x).toBeCloseTo(100);
    expect(a[0].y).toBeCloseTo(100);
    expect(a[a.length - 1].x).toBeCloseTo(300);
    expect(a[a.length - 1].y).toBeCloseTo(100);
  });

  it('ignores a tap', () => {
    expect(strokeToGeometry([{ x: 5, y: 5 }, { x: 6, y: 5 }], { closeDistance: 20, snapDistance: 14, snapPoints: [] })).toBeNull();
  });

  it('finds the part inside the lines, with a hole for a part inside it, and never crosses a line', () => {
    const W = 60;
    const H = 60;
    const walls = new Uint8Array(W * H);
    const rect = (x0: number, y0: number, x1: number, y1: number, t: number) => {
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) if (x < x0 + t || x > x1 - t || y < y0 + t || y > y1 - t) walls[y * W + x] = 1;
    };
    rect(5, 5, 54, 54, 2); // house wall
    rect(20, 20, 34, 34, 2); // window
    const r = regionAt(walls, W, H, 10, 10, 1)!;
    expect(r.touchesEdge).toBe(false);
    // Inside the window and outside the house are not part of the wall area.
    expect(r.mask[27 * W + 27]).toBe(0);
    expect(r.mask[2 * W + 2]).toBe(0);
    // It reaches under the lines next to it, but not past them.
    expect(r.mask[6 * W + 10]).toBe(1);
    expect(r.mask[5 * W + 10]).toBe(0);
    const shape = regionToShape(r.mask, W, H, 2)!;
    expect(shape.outer.length).toBeGreaterThanOrEqual(2);
    expect(shape.holes.length).toBe(1);
    // Document scale: 2 doc px per working pixel.
    const xs = shape.outer.map((a) => a.x);
    expect(Math.min(...xs)).toBeGreaterThan(10);
    expect(Math.max(...xs)).toBeLessThan(110);
  });

  it('says nothing is there when tapping on a line', () => {
    const walls = new Uint8Array(100).fill(1);
    expect(regionAt(walls, 10, 10, 5, 5, 1)).toBeNull();
  });
});
