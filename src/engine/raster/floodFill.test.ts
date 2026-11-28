import { describe, expect, it } from 'vitest';
import { floodFillMask } from './floodFill';

/** 10×10 transparent image with an opaque black ring (a closed outline) around 3..6. */
function ringImage(gapAt?: [number, number]) {
  const W = 10;
  const data = new Uint8ClampedArray(W * W * 4);
  for (let y = 2; y <= 7; y++)
    for (let x = 2; x <= 7; x++) {
      const edge = x === 2 || x === 7 || y === 2 || y === 7;
      if (!edge || (gapAt && gapAt[0] === x && gapAt[1] === y)) continue;
      data[(y * W + x) * 4 + 3] = 255;
    }
  return { data, width: W, height: W };
}

describe('flood fill', () => {
  it('fills only the inside of a closed outline', () => {
    const r = floodFillMask(ringImage(), 4, 4, 10, 0)!;
    expect(r.count).toBe(16); // 4×4 interior
    expect(r.touchesEdge).toBe(false);
  });
  it('expands under the outline edge by the requested amount', () => {
    const r = floodFillMask(ringImage(), 4, 4, 10, 1)!;
    expect(r.count).toBe(16 + 16); // grows one ring into the outline
  });
  it('leaks through a gap and reports touching the edge', () => {
    const r = floodFillMask(ringImage([7, 4]), 4, 4, 10, 0)!;
    expect(r.touchesEdge).toBe(true);
    expect(r.count).toBeGreaterThan(50);
  });
});
