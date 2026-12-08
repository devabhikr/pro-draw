import { describe, expect, it } from 'vitest';
import type { Anchor } from '@/types/document';
import { nearlyClosed } from './geometry';

const pts = (xy: number[][]): Anchor[] => xy.map(([x, y], i) => ({ id: `a${i}`, x, y, hin: null, hout: null, type: 'corner' }) as Anchor);

describe('nearlyClosed (tap to colour a hand-drawn outline)', () => {
  it('an outline whose ends meet or overlap has an inside', () => {
    // Mountain: up, down, back along the bottom, ending just past the start.
    expect(nearlyClosed({ anchors: pts([[0, 200], [180, 0], [360, 200], [8, 204]]), closed: false })).toBe(true);
  });
  it('an open bowl, a straight line and a closed shape are left alone', () => {
    expect(nearlyClosed({ anchors: pts([[0, 0], [0, 200], [200, 200], [200, 0]]), closed: false })).toBe(false);
    expect(nearlyClosed({ anchors: pts([[0, 0], [100, 2], [200, 0], [4, 1]]), closed: false })).toBe(false);
    expect(nearlyClosed({ anchors: pts([[0, 0], [100, 100], [0, 100]]), closed: true })).toBe(false);
  });
});
