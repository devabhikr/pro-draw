import { describe, expect, it } from 'vitest';
import { inkMask, maxChordDistance, snapToInk, straighten } from './snapLine';

/** A white picture with dark ink drawn by `draw(x, y)` → true. */
function picture(W: number, H: number, draw: (x: number, y: number) => boolean) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const p = (y * W + x) * 4;
      const v = draw(x, y) ? 30 : 255;
      data[p] = data[p + 1] = data[p + 2] = v;
      data[p + 3] = 255;
    }
  return inkMask(data, W, H);
}

const wobbly = (fn: (t: number) => { x: number; y: number }, n = 80, amp = 5) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const p = fn(i / n);
    return { x: p.x + Math.sin(i * 1.9) * amp, y: p.y + Math.cos(i * 1.3) * amp };
  });

describe('smart hand tracing', () => {
  it('snaps a wobbly line onto the middle of the picture line', () => {
    // A 5 px thick horizontal line at y = 100 (rows 98..102).
    const ink = picture(400, 200, (_x, y) => y >= 98 && y <= 102);
    const hand = wobbly((t) => ({ x: 50 + t * 300, y: 108 }));
    const r = snapToInk(hand, ink, 20);
    expect(r.snapped).toBe(true);
    for (const p of r.points.slice(2, -2)) expect(Math.abs(p.y - 100)).toBeLessThan(1.5);
  });

  it('follows a curve (circle) drawn by hand', () => {
    const ink = picture(400, 400, (x, y) => Math.abs(Math.hypot(x - 200, y - 200) - 120) <= 2);
    const hand = wobbly((t) => ({ x: 200 + 112 * Math.cos(t * Math.PI), y: 200 + 112 * Math.sin(t * Math.PI) }), 120, 4);
    const r = snapToInk(hand, ink, 22);
    expect(r.snapped).toBe(true);
    for (const p of r.points.slice(3, -3)) expect(Math.abs(Math.hypot(p.x - 200, p.y - 200) - 120)).toBeLessThan(2);
  });

  it('leaves a line alone where the picture has no line', () => {
    const ink = picture(400, 200, (_x, y) => y >= 20 && y <= 22);
    const hand = wobbly((t) => ({ x: 50 + t * 300, y: 150 }));
    expect(snapToInk(hand, ink, 20).snapped).toBe(false);
  });

  it('makes an almost straight line exactly straight, but not a curve', () => {
    const hand = wobbly((t) => ({ x: 10 + t * 300, y: 50 + t * 100 }), 60, 2);
    const s = straighten(hand, 3)!;
    expect(s).not.toBeNull();
    expect(maxChordDistance(s)).toBeLessThan(1e-6);
    expect(s[0]).toEqual(hand[0]);
    const arc = Array.from({ length: 50 }, (_, i) => ({ x: 100 + 80 * Math.cos((i / 49) * Math.PI), y: 100 + 80 * Math.sin((i / 49) * Math.PI) }));
    expect(straighten(arc, 3)).toBeNull();
  });

  it('stays on a line where it runs into a solid black part (eye outline and pupil)', () => {
    // A 5 px ring of radius 120, and a solid pupil that touches it on the right.
    const ink = picture(400, 400, (x, y) => {
      const r = Math.hypot(x - 200, y - 200);
      return Math.abs(r - 120) <= 2 || Math.hypot(x - 260, y - 200) <= 62;
    });
    const hand = wobbly((t) => ({ x: 200 + 128 * Math.cos(t * 1.8 * Math.PI), y: 200 + 128 * Math.sin(t * 1.8 * Math.PI) }), 160, 4);
    const r = snapToInk(hand, ink, 22);
    expect(r.snapped).toBe(true);
    for (const p of r.points.slice(3, -3)) expect(Math.abs(Math.hypot(p.x - 200, p.y - 200) - 120)).toBeLessThan(2.5);
  });

  it('goes round the edge of a solid black spot, not into its middle', () => {
    const ink = picture(400, 400, (x, y) => Math.hypot(x - 200, y - 200) <= 80 || (y >= 20 && y <= 24));
    const hand = wobbly((t) => ({ x: 200 + 88 * Math.cos(t * 1.8 * Math.PI), y: 200 + 88 * Math.sin(t * 1.8 * Math.PI) }), 160, 4);
    const r = snapToInk(hand, ink, 22);
    expect(r.snapped).toBe(true);
    for (const p of r.points.slice(3, -3)) expect(Math.abs(Math.hypot(p.x - 200, p.y - 200) - 80)).toBeLessThan(5);
  });
});
