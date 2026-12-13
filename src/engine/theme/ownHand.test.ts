import { describe, expect, it } from 'vitest';
import type { ProjectDocument } from '@/types/document';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawSchedule, drawToolsMarkup } from '../animation/drawAnim';
import { objectMarkup } from '../rendering/paint';
import { DEFAULT_THEME } from './theme';
import { ownHandFrame, ownHandMarkup } from './ownHand';
import { followTip, guessTip } from '@/services/ownHand';

const hand = { on: true, frames: ['data:a', 'data:b', 'data:c'], aspect: 1, tips: [{ x: 0.1, y: 0.8 }, { x: 0.12, y: 0.8 }, { x: 0.1, y: 0.78 }], size: 0.5, fps: 2 };
const style = { fill: { kind: 'solid' as const, color: '#ff0000' }, stroke: { paint: { kind: 'solid' as const, color: '#111111' }, width: 4, cap: 'round' as const, join: 'round' as const, dash: null } };

function doc(on: boolean) {
  let d = createDocument();
  const lid = d.layerOrder[0];
  d = addObject(d, createPathObject(buildShape('rectangle', 300, 200, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style, 'Sq', false, { x: 500, y: 400 }));
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, palette: false, hand: true } });
  return { ...d, theme: { ...DEFAULT_THEME, ownHand: { ...hand, on } } };
}

const img = (w: number, h: number, dots: [number, number][]) => {
  const data = new Uint8ClampedArray(w * h * 4);
  for (const [x, y] of dots) data.set([20, 20, 20, 255], (y * w + x) * 4);
  return { width: w, height: h, data } as unknown as ImageData;
};

describe('own hand', () => {
  it('takes turns slowly between the pictures', () => {
    expect([0, 0.4, 0.6, 1.1, 1.6].map((t) => ownHandFrame(hand, t))).toEqual([0, 0, 1, 2, 0]);
    expect(ownHandFrame({ ...hand, fps: 0 }, 5)).toBe(0);
  });

  it('puts the pen tip on the drawing point', () => {
    const d = doc(true);
    const m = ownHandMarkup(d, { x: 600, y: 300 }, 0);
    const H = 0.5 * d.canvas.height;
    expect(m).toContain(`x="${(600 - 0.1 * H).toFixed(1)}"`);
    expect(m).toContain(`y="${(300 - 0.8 * H).toFixed(1)}"`);
  });

  it('replaces the cartoon tools while drawing, only when on', () => {
    for (const on of [true, false]) {
      const d = doc(on);
      const it0 = drawSchedule(d, d.layers[d.layerOrder[0]] as never).items[0];
      const tools = drawToolsMarkup(d, (it0.drawStart + it0.drawEnd) / 2, objectMarkup, () => true);
      expect(tools.includes('data-own-hand'), String(on)).toBe(on);
    }
  });

  it('guesses the tip and follows it in the next picture', () => {
    const a = img(100, 100, [[10, 80], [11, 79], [12, 78], [40, 40]]);
    const tip = guessTip(a);
    expect(Math.floor(tip.x * 100)).toBe(10);
    expect(Math.floor(tip.y * 100)).toBe(80);
    const b = img(100, 100, [[14, 76], [15, 75], [16, 74], [44, 36]]);
    const t2 = followTip(a, b, tip);
    expect(Math.abs(t2.x * 100 - 14.5)).toBeLessThanOrEqual(1);
    expect(Math.abs(t2.y * 100 - 76.5)).toBeLessThanOrEqual(1);
  });
});

describe('two own hands', () => {
  it('the colour hand colours, the line hand draws; with no colour hand the line hand does both', () => {
    const d = doc(true);
    const colour = { ...hand, frames: ['data:colour'], tips: [{ x: 0.2, y: 0.9 }] };
    const both = { ...d, theme: { ...d.theme, ownColourHand: colour } };
    const it0 = drawSchedule(both, both.layers[both.layerOrder[0]] as never).items[0];
    const at = (x: ProjectDocument, t: number) => drawToolsMarkup(x, t, objectMarkup, () => true);
    expect(at(both, (it0.drawStart + it0.drawEnd) / 2)).toContain('data-own-hand="line-');
    expect(at(both, (it0.fillStart + it0.fillEnd) / 2)).toContain('href="data:colour"');
    expect(at(d, (it0.fillStart + it0.fillEnd) / 2)).toContain('data-own-hand="colour-');
    expect(at(d, (it0.fillStart + it0.fillEnd) / 2)).not.toContain('data:colour');
  });
});

describe('green pen', () => {
  it('tints the green part of the pen with the colour being used', () => {
    const d = doc(true);
    const colour = { ...hand, frames: ['data:hand'], pens: ['data:pen'], tips: [{ x: 0.2, y: 0.9 }] };
    const x = { ...d, theme: { ...d.theme, ownColourHand: colour } };
    const m = ownHandMarkup(x, { x: 10, y: 10 }, 0, 'colour', '#ff0000');
    expect(m).toContain('href="data:pen"');
    expect(m).toContain('values="1.000 0 0 0 0 0 0.000 0 0 0 0 0 0.000 0 0 0 0 0 1 0"');
    expect(m).toContain('data-own-pen="ff0000"');
    // no green pen: just the picture
    expect(ownHandMarkup(d, { x: 10, y: 10 }, 0, 'colour', '#ff0000')).not.toContain('filter');
  });
});
