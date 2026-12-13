import { describe, expect, it } from 'vitest';
import { colourPenOf, PEN_LEN, REAL_PENS, realHandMarkup, shade, DEFAULT_REAL_HAND } from './realHand';

describe('real hand', () => {
  it('draws every pen in the colour being used', () => {
    for (const [pen] of REAL_PENS) {
      const m = realHandMarkup(DEFAULT_REAL_HAND, { x: 100, y: 100 }, 50, pen, '#e63946', 0);
      expect(m).toContain(`data-real-hand="${pen}"`);
      expect(m).toContain('#e63946');
      expect(PEN_LEN[pen]).toBeGreaterThan(100);
    }
  });
  it('is the same for the same frame', () => {
    const a = realHandMarkup(DEFAULT_REAL_HAND, { x: 10, y: 20 }, 50, 'marker', '#00ff00', 1.2);
    expect(realHandMarkup(DEFAULT_REAL_HAND, { x: 10, y: 20 }, 50, 'marker', '#00ff00', 1.2)).toBe(a);
  });
  it('puts your picture on top of the pen', () => {
    const m = realHandMarkup({ ...DEFAULT_REAL_HAND, topper: 'data:image/png;base64,AAAA', topperAspect: 1 }, { x: 0, y: 0 }, 50, 'pencil', '#000000', 0, true);
    expect(m).toContain('href="data:image/png;base64,AAAA"');
    // lines with a pencil: a normal yellow pencil
    expect(m).toContain('#f6b42c');
  });
  it('picks the colouring pen from "Colour with"', () => {
    expect(colourPenOf({ theme: { board: 'none', frame: 'none', colourBox: 'dishes', boxPlace: 'bottom', brush: 'crayon' } }, DEFAULT_REAL_HAND)).toBe('crayon');
    expect(colourPenOf({ theme: undefined }, { ...DEFAULT_REAL_HAND, colourPen: 'gel' })).toBe('gel');
  });
  it('shades colours', () => {
    expect(shade('#808080', 0)).toBe('#808080');
    expect(shade('#000000', 1)).toBe('#ffffff');
  });
});
