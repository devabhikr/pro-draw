import { describe, expect, it } from 'vitest';
import type { ProjectDocument } from '@/types/document';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawAnimTotal } from '../animation/drawAnim';
import { finishEnd, funClips, magicDoneSpots, magicPickTimes, magicStart } from './fun';
import { bakeFrames, MAGIC_FINISH_LEN, magicLength, paperPixels, rampOf } from './magic';
import { DEFAULT_THEME } from './theme';

const style = { fill: { kind: 'solid' as const, color: '#ff0000' }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } };

function doc(theme: Record<string, unknown>): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  for (const x of [100, 400]) d = addObject(d, createPathObject(buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style, 'Sq', false, { x, y: 300 }));
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, palette: true, pickDuration: 1 } });
  return { ...d, theme: { ...DEFAULT_THEME, ...theme }, timeline: { ...d.timeline, duration: 60 } };
}

describe('magic effects (pixelfx)', () => {
  it('are off unless turned on', () => {
    const d = doc({});
    expect(magicStart(d)).toBeNull();
    expect(magicDoneSpots(d)).toEqual([]);
    expect(funClips(d)).toEqual([]);
  });

  it('sparkle on each colour pick and burst on each coloured part', () => {
    const d = doc({ magicPick: true, magicDone: true });
    expect(magicPickTimes(d)).toHaveLength(2);
    expect(funClips(d).filter((c) => c.src === 'sfx:sparkle')).toHaveLength(2);
    const spots = magicDoneSpots(d);
    expect(spots).toHaveLength(2);
    expect(spots[0].at).toBeLessThan(spots[1].at);
  });

  it('end show comes after the picture and makes the video long enough', () => {
    const d = doc({ magicFinish: true });
    const s = magicStart(d)!;
    expect(s).toBeGreaterThan(drawAnimTotal(d));
    expect(finishEnd(d)).toBeCloseTo(s + MAGIC_FINISH_LEN, 5);
    expect(funClips(d).filter((c) => c.src === 'sfx:pop')).toHaveLength(3);
  });

  it('ramps go dark to light around the colour', () => {
    const r = rampOf('#ff0000');
    expect(r).toHaveLength(8);
    expect(r[0] < r[4]).toBe(true);
    expect(r.at(-1)).not.toBe('#ff0000');
  });

  it('white bits take the colour and get a dark edge on paper', () => {
    const f = { w: 3, h: 1, color: new Uint32Array([0, 0xffffffff, 0]), light: new Uint32Array(3) };
    const px = paperPixels(f, '#0000ff');
    expect([px[4], px[5], px[6], px[7]]).toEqual([89, 89, 255, 255]);
    expect(px[3]).toBe(200);
    expect(px[2]).toBeLessThan(100);
  });

  it('plays the effects the same way every time', () => {
    for (const kind of ['burst', 'confetti', 'firework'] as const) {
      const a = bakeFrames(kind, {}, '#ffc83d');
      const b = bakeFrames(kind, {}, '#ffc83d');
      expect(a.frames.length).toBe(Math.round(magicLength(kind) * 15) + 1);
      const mid = Math.floor(a.frames.length / 3);
      expect(a.frames[mid].some((v, i) => i % 4 === 3 && v > 0)).toBe(true);
      expect(Buffer.from(a.frames[mid]).equals(Buffer.from(b.frames[mid]))).toBe(true);
    }
  });
});
