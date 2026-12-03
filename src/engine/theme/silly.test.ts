import { describe, expect, it } from 'vitest';
import type { ProjectDocument } from '@/types/document';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawSchedule } from '../animation/drawAnim';
import { audibleClips } from '../audio/audioMix';
import { storySteps } from '../story/story';
import { templateLines } from '../story/templates';
import { DEFAULT_THEME } from './theme';
import { sillyLen, sillyPhase, SILLY_MAX } from './silly';
import { dipTime, sillyTimes } from './fun';

const style = (color: string) => ({ fill: { kind: 'solid' as const, color }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } });

function doc(on: boolean): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  const sizes = [300, 80, 250, 90, 200, 60];
  sizes.forEach((sz, i) => {
    d = addObject(d, createPathObject(buildShape('rectangle', sz, sz, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style(['#ff0000', '#0000ff', '#00aa00'][i % 3]), 'S', false, { x: 100 + i * 300, y: 300 }));
  });
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, palette: true, pickDuration: 1, colourOnly: true } });
  return { ...d, theme: { ...DEFAULT_THEME, silly: on }, timeline: { ...d.timeline, duration: 90 } };
}
const items = (d: ProjectDocument) => drawSchedule(d, d.layers[d.layerOrder[0]] as never).items;

describe('wrong-colour fun', () => {
  it('is off unless turned on', () => {
    expect(items(doc(false)).every((i) => !i.silly)).toBe(true);
  });

  it('gives the biggest parts a silly colour first', () => {
    const off = items(doc(false));
    const d = doc(true);
    const on = items(d);
    const s = on.filter((i) => i.silly);
    expect(s).toHaveLength(SILLY_MAX);
    expect(on.map((i) => !!i.silly)).toEqual([true, false, true, false, true, false]);
    for (const i of s) expect(i.sillyColour).not.toBe(d.objects[i.objectId].fill.kind === 'solid' ? (d.objects[i.objectId].fill as { color: string }).color : '');
    const fd = on[0].fillEnd - on[0].fillStart;
    expect(on[0].silly).toBeCloseTo(sillyLen(fd), 5);
    expect(on[0].fillStart - on[0].pickStart).toBeCloseTo(off[0].fillStart - off[0].pickStart + sillyLen(fd), 5);
    expect(dipTime(on[0])).toBeGreaterThan(on[0].pickStart + on[0].silly!);
    expect(sillyPhase(0.1, fd).phase).toBe('go');
    expect(sillyTimes(d)).toHaveLength(3);
    expect(audibleClips(d).filter((c) => c.src === 'sfx:whoosh')).toHaveLength(3);
  });

  it('story says the silly colour is wrong', () => {
    const d = doc(true);
    const lines = templateLines(storySteps(d), 'x', 'en');
    expect(lines.get(items(d)[0].objectId)).toMatch(/silly|No, no|wrong/);
    expect(lines.get(items(d)[0].objectId)).toMatch(/red/);
  });
});
