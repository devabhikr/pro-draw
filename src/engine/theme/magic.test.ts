import { describe, expect, it } from 'vitest';
import type { ProjectDocument } from '@/types/document';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawAnimTotal } from '../animation/drawAnim';
import { finishEnd, funClips, magicDoneSpots, magicPickTimes, magicStart } from './fun';
import { DONE_LEN, MAGIC_FINISH_LEN, magicDoneMarkup, magicFinishMarkup, magicPickMarkup, PICK_LEN, vivid } from './magic';
import { DEFAULT_THEME } from './theme';

const style = { fill: { kind: 'solid' as const, color: '#ff0000' }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } };

function doc(theme: Record<string, unknown>): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  for (const x of [100, 400]) d = addObject(d, createPathObject(buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style, 'Sq', false, { x, y: 300 }));
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, palette: true, pickDuration: 1 } });
  return { ...d, theme: { ...DEFAULT_THEME, ...theme }, timeline: { ...d.timeline, duration: 60 } };
}

describe('magic effects', () => {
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

  it('draws smooth sparkles, stars, fireworks and confetti, the same at the same time', () => {
    const p = magicPickMarkup({ x: 100, y: 100 }, 30, '#cfe0f5', 0.3);
    expect(p).toContain('magic-pick');
    expect(magicPickMarkup({ x: 100, y: 100 }, 30, '#ff0000', PICK_LEN + 0.1)).toBe('');
    expect(magicDoneMarkup(200, 200, 150, 0.2)).toContain('magic-done');
    expect(magicDoneMarkup(200, 200, 150, DONE_LEN)).toBe('');
    const end = magicFinishMarkup(1920, 1080, 1.5);
    expect(end).toContain('<line');
    expect(end).toContain('<rect');
    expect(magicFinishMarkup(1920, 1080, MAGIC_FINISH_LEN + 0.1)).toBe('');
    const strip = (m: string) => m.replace(/m[gt]\d+/g, 'id');
    expect(strip(magicFinishMarkup(1920, 1080, 2.2))).toBe(strip(magicFinishMarkup(1920, 1080, 2.2)));
  });

  it('pale colours get deeper so they show on white paper', () => {
    expect(vivid('#ff0000')).toBe('#ff0000');
    expect(vivid('#ffffff')).toBe('#ffb81f');
    const v = vivid('#cfe0f5');
    expect(v).not.toBe('#cfe0f5');
    expect(parseInt(v.slice(5, 7), 16)).toBeGreaterThan(parseInt(v.slice(1, 3), 16));
  });
});
