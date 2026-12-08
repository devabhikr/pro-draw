import { describe, expect, it } from 'vitest';
import type { ProjectDocument } from '@/types/document';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawAnimTotal, drawSchedule } from '../animation/drawAnim';
import { audibleClips } from '../audio/audioMix';
import { storySteps } from '../story/story';
import { templateLines } from '../story/templates';
import { DEFAULT_THEME } from './theme';
import { COUNT_PAUSE, countRecapLen, countRecapMarkup, numberWord } from './count';
import { countGroups, countRecapOf, finishStart, recapOf } from './fun';
import { recapLen, recapPer } from './learn';

const style = (color: string) => ({ fill: { kind: 'solid' as const, color }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } });

function doc(colours: string[], theme: Record<string, boolean>): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  colours.forEach((c, i) => {
    d = addObject(d, createPathObject(buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style(c), 'Sq', false, { x: 100 + i * 150, y: 300 }));
  });
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, palette: true, pickDuration: 1, colourOnly: true } });
  return { ...d, theme: { ...DEFAULT_THEME, ...theme }, timeline: { ...d.timeline, duration: 90 } };
}
const items = (d: ProjectDocument) => drawSchedule(d, d.layers[d.layerOrder[0]] as never).items;
const C = ['#ff0000', '#0000ff', '#ff0505', '#00aa00', '#ff0000'];

describe('counting', () => {
  it('is off unless turned on', () => {
    const d = doc(C, {});
    expect(items(d).every((i) => !i.count)).toBe(true);
    expect(countGroups(d)).toEqual([]);
  });

  it('numbers shapes of a colour with 2 or more shapes, with a pause after each', () => {
    const off = items(doc(C, {}));
    const d = doc(C, { count: true });
    const on = items(d);
    expect(on.map((i) => i.count ?? 0)).toEqual([1, 0, 2, 0, 3]);
    expect(on[0].countOf).toBe(3);
    expect(on[1].pickStart - on[0].fillEnd).toBeCloseTo(off[1].pickStart - off[0].fillEnd + COUNT_PAUSE, 5);
    const g = countGroups(d);
    expect(g.map((x) => [x.colour, x.n])).toEqual([['#ff0000', 3]]);
    expect(audibleClips(d).filter((c) => c.src === 'sfx:pop')).toHaveLength(3);
  });

  it('shows the count card after the learned colours card, then the end show', () => {
    const d = doc(C, { count: true, learn: true, finishFx: true });
    const r = recapOf(d)!;
    const c = countRecapOf(d)!;
    expect(r.start).toBeGreaterThan(drawAnimTotal(d));
    expect(c.start).toBeCloseTo(r.start + recapLen(r.colours.length, recapPer(d)), 5);
    expect(finishStart(d)).toBeCloseTo(c.start + countRecapLen(1), 5);
    const m = countRecapMarkup(d, c.groups, 1);
    expect(m).toContain("Let's count!");
    expect(m).toContain('>3<');
  });

  it('story lines count out loud', () => {
    expect(numberWord(3, 'en')).toBe('three');
    expect(numberWord(3, 'hi')).toBe('तीन');
    const d = doc(C, { count: true });
    const lines = templateLines(storySteps(d), 'Car', 'en');
    const ids = items(d).map((i) => i.objectId);
    expect(lines.get(ids[0])).toMatch(/count.*One!/i);
    expect(lines.get(ids[2])).toBe('Two!');
    expect(lines.get(ids[4])).toMatch(/^Three! (There are three|We counted three)/);
  });
});
