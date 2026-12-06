import { describe, expect, it } from 'vitest';
import { BLACK_KEY, keyMap, keyOf, NO_KEY, traceByOutlineColour } from './outlineKey';
import { DEFAULT_TRACE, type TraceImage } from './trace';

function paint(W: number, H: number, at: (x: number, y: number) => number[]): TraceImage {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([...at(x, y), 255], (y * W + x) * 4);
  return { data, width: W, height: H };
}

const RED = 0;
const ORANGE = 1;
const GREEN = 3;
const BLUE = 5;

describe('keyOf', () => {
  it('reads bright outline colours, black, and ignores paper and soft colours', () => {
    expect(keyOf(255, 0, 0)).toBe(RED);
    expect(keyOf(240, 120, 10)).toBe(ORANGE);
    expect(keyOf(20, 170, 30)).toBe(GREEN);
    expect(keyOf(10, 40, 250)).toBe(BLUE);
    expect(keyOf(20, 20, 25)).toBe(BLACK_KEY);
    expect(keyOf(255, 255, 255)).toBe(NO_KEY);
    expect(keyOf(255, 200, 210)).toBe(NO_KEY); // pastel pink fill
    expect(keyOf(200, 230, 255)).toBe(NO_KEY); // pastel blue fill
  });
});

/**
 * A snowman-like picture: body = blue ring with pastel yellow inside, head = red
 * ring with pastel pink inside (on top of the body), hat = orange box, a black
 * smile in the head, and a bright green solid ball (a colour area, not an outline).
 */
function picture(): TraceImage {
  return paint(240, 300, (x, y) => {
    const body = Math.hypot(x - 120, y - 200);
    const head = Math.hypot(x - 120, y - 100);
    let c = [255, 255, 255];
    if (body < 70) c = [255, 240, 180];
    if (body >= 70 && body < 76) c = [10, 40, 250];
    if (head < 45) c = [255, 205, 215];
    if (head >= 45 && head < 51) c = [250, 0, 0];
    if (y >= 105 && y < 110 && x >= 100 && x < 140) c = [15, 15, 15];
    const inHat = x >= 90 && x < 150 && y >= 20 && y < 55;
    const hatEdge = inHat && (x < 96 || x >= 144 || y < 26 || y >= 49);
    if (inHat) c = hatEdge ? [245, 125, 0] : [220, 220, 250];
    if (Math.hypot(x - 200, y - 270) < 22) c = [0, 200, 0];
    return c;
  });
}

describe('traceByOutlineColour', () => {
  const img = picture();
  const r = traceByOutlineColour(img, { ...DEFAULT_TRACE, mode: 'cartoon' });

  it('does not take a big solid bright area for an outline', () => {
    const key = keyMap(img);
    expect(key[270 * 240 + 200]).toBe(NO_KEY);
    expect(key[200 * 240 + 120 - 73]).toBe(BLUE);
  });

  it('gives every line the part of its outline colour, all drawn black', () => {
    expect(r.lineKeys).toContain(RED);
    expect(r.lineKeys).toContain(ORANGE);
    expect(r.lineKeys).toContain(BLUE);
    expect(r.lineKeys).toContain(BLACK_KEY);
    for (const l of r.lines) expect(l.color).toBe('#1d1d24');
    // The smile is the black detail line.
    const smile = r.lines[r.lineKeys.indexOf(BLACK_KEY)];
    for (const a of smile.anchors) expect(Math.abs(a.y - 107)).toBeLessThan(4);
  });

  it('gives each colour area the part of the outline around it', () => {
    const at = (x: number, y: number) => r.fills.findIndex((f) => {
      const xs = f.outer.map((a) => a.x);
      const ys = f.outer.map((a) => a.y);
      return Math.min(...xs) < x && Math.max(...xs) > x && Math.min(...ys) < y && Math.max(...ys) > y && f.color !== '#ffffff';
    });
    const pink = r.fills.findIndex((f) => f.color.toLowerCase().startsWith('#ff') && Math.abs(Math.min(...f.outer.map((a) => a.y)) - 52) < 8);
    expect(pink).toBeGreaterThanOrEqual(0);
    expect(r.fillKeys[pink]).toBe(RED);
    const yellow = r.fills.findIndex((f) => f.color === '#fff0b4');
    expect(yellow).toBeGreaterThanOrEqual(0);
    expect(r.fillKeys[yellow]).toBe(BLUE);
    expect(r.fillKeys[at(120, 37)]).toBe(ORANGE);
    // The solid green ball has no outline colour around it: a detail, coloured last.
    expect(r.fillKeys[r.fills.findIndex((f) => f.color === '#00c800')]).toBe(BLACK_KEY);
    expect(r.parts.map((p) => p.key)).toEqual([...new Set([...r.lineKeys, ...r.fillKeys])].sort((a, b) => a - b));
  });
});

describe('traceByOutlineColour: thick AI-style lines', () => {
  // A red head ring with a green ear sitting on top of it (the ear's outline covers the ring),
  // a black round eye and a short thick black whisker.
  const img = paint(400, 400, (x, y) => {
    const d = Math.hypot(x - 200, y - 220);
    let c = [255, 255, 255];
    if (d < 140) c = [255, 235, 215];
    if (d >= 140 && d < 160) c = [250, 0, 0];
    // The ear's base line runs along the head line and covers it.
    const ang = (Math.atan2(y - 220, x - 200) * 180) / Math.PI;
    if (d >= 136 && d < 164 && ang > -128 && ang < -98) c = [0, 190, 0];
    // The rest of the ear: a green line going up from both ends of the base.
    if (x >= 104 && x < 128 && y >= 30 && y < 100) c = [0, 190, 0];
    if (Math.hypot(x - 230, y - 220) < 22) c = [15, 15, 15];
    if (x >= 250 && x < 310 && y >= 280 && y < 296) c = [15, 15, 15];
    return c;
  });
  const r = traceByOutlineColour(img, { ...DEFAULT_TRACE, mode: 'cartoon' });

  it('closes the head line where the ear lies on top of it', () => {
    const red = r.lines.filter((_, i) => r.lineKeys[i] === RED);
    expect(red).toHaveLength(1);
    expect(red[0].closed).toBe(true);
  });

  it('makes the round eye a filled shape and keeps the short whisker as a line', () => {
    const eye = r.fills.findIndex((f, i) => r.fillKeys[i] === BLACK_KEY && f.outer.every((a) => Math.hypot(a.x - 230, a.y - 220) < 28));
    expect(eye).toBeGreaterThanOrEqual(0);
    const whisker = r.lines.find((l, i) => r.lineKeys[i] === BLACK_KEY && l.anchors.every((a) => a.y > 275 && a.y < 300));
    expect(whisker).toBeTruthy();
    const xs = whisker!.anchors.map((a) => a.x);
    // Reaches (nearly) both ends of the stroke, not cut short.
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(35);
  });
});
