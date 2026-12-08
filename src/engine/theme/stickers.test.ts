import { describe, expect, it } from 'vitest';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { documentToSvg } from '../rendering/paint';
import { STICKERS, eyeOpen, lookAt, popIn, stickerBody, stickersEnd, talkOpen } from './stickers';

function docWithSticker(appear: 'done' | 'start' | number = 'start') {
  let d = createDocument();
  const geom = buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never);
  const o = createPathObject(geom, d.layerOrder[0], { fill: { kind: 'none' }, stroke: { paint: { kind: 'none' }, width: 0, cap: 'round', join: 'round', dash: null } }, 'Eyes', false, { x: 500, y: 300, scaleX: 2, scaleY: 2 });
  d = addObject(d, { ...o, sticker: { kind: 'eyes', variant: 'round', appear } });
  return { d, id: o.id };
}

describe('moving stickers', () => {
  it('eyes blink now and then, and look around', () => {
    const open = Array.from({ length: 400 }, (_, i) => eyeOpen(i * 0.025));
    expect(Math.min(...open)).toBeLessThan(0.1);
    expect(open.filter((v) => v === 1).length).toBeGreaterThan(300);
    const xs = Array.from({ length: 100 }, (_, i) => lookAt(i * 0.1).x);
    expect(Math.max(...xs)).toBeGreaterThan(0.5);
    expect(Math.min(...xs)).toBeLessThan(-0.5);
  });

  it('a talking mouth opens and closes', () => {
    const v = Array.from({ length: 60 }, (_, i) => talkOpen(i * 0.05));
    expect(Math.max(...v)).toBeGreaterThan(0.7);
    expect(Math.min(...v)).toBeLessThan(0.3);
  });

  it('every sticker draws something, and pops in', () => {
    for (const s of STICKERS) expect(stickerBody({ kind: s.kind, variant: s.variant }, 1.3).length, s.name).toBeGreaterThan(20);
    expect(popIn(-1)).toBe(0);
    expect(popIn(0.2)).toBeGreaterThan(1);
    expect(popIn(1)).toBe(1);
  });

  it('shows in the video at its time, and moves', () => {
    const { d } = docWithSticker(2);
    expect(documentToSvg(d, { time: 1 })).not.toContain('data-sticker');
    const a = documentToSvg(d, { time: 3 });
    const b = documentToSvg(d, { time: 3.7 });
    expect(a).toContain('data-sticker="eyes"');
    expect(a).not.toEqual(b);
    // Still while editing (no time): always shown.
    expect(documentToSvg(d)).toContain('data-sticker="eyes"');
    expect(stickersEnd(d)).toBeGreaterThan(5);
  });
});
