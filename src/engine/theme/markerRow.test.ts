import { describe, expect, it } from 'vitest';
import { colourBoxFor, DEFAULT_THEME } from './theme';
import { brushMarkup } from '../animation/drawAnim';
import { nameMarkup } from './learn';

const canvas = { width: 1920, height: 1080, background: '#ffffff', transparent: false };
const colours = ['#e02020', '#20a040', '#2050d0'];

describe('marker row and round brush tip', () => {
  it('puts a row of markers along the top, tips towards the picture', () => {
    const box = colourBoxFor({ theme: { ...DEFAULT_THEME, colourBox: 'markers', boxPlace: 'top' }, canvas }, colours);
    const ys = colours.map((c) => box.pos.get(c)!.y);
    const xs = colours.map((c) => box.pos.get(c)!.x);
    for (const y of ys) expect(y).toBeLessThan(200);
    expect(new Set(ys.map((y) => Math.round(y))).size).toBe(1);
    expect(Math.min(...xs)).toBeGreaterThan(600);
    expect(Math.max(...xs)).toBeLessThan(1320);
    const m = box.markup('#20a040');
    expect(m).toContain('rotate(180)');
    expect(m).toContain('#20a040');
    // The colour name shows under the marker, not off the top.
    const doc = { theme: { ...DEFAULT_THEME, boxPlace: 'top' as const, learn: true }, canvas, story: undefined } as never;
    const nm = nameMarkup(doc, box.pos.get('#20a040')!, 40, 0.5, 2, '#20a040');
    const y = Number(/translate\([\d.]+ ([\d.]+)\)/.exec(nm)![1]);
    expect(y).toBeGreaterThan(box.pos.get('#20a040')!.y);
  });

  it('round brush tip: a ring as wide as the paint, no hand', () => {
    const m = brushMarkup({ hand: true }, { x: 100, y: 100 }, 100, '#ff0000', 40, 'circle');
    expect(m).toContain('<circle');
    expect(m).toContain('r="20.00"');
    expect(m).not.toContain('#f1c29c');
  });
});
