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
import { LEARN_HOLD, learnName, recapLen, recapMarkup } from './learn';
import { dipTime, finishEnd, finishStart, holdTime, learnedColours, recapOf } from './fun';

const style = (color: string) => ({ fill: { kind: 'solid' as const, color }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } });

function doc(colours: string[], learn: boolean, finishFx = false): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  colours.forEach((c, i) => {
    d = addObject(d, createPathObject(buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style(c), 'Sq', false, { x: 100 + i * 150, y: 300 }));
  });
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, palette: true, pickDuration: 1, colourOnly: true } });
  return { ...d, theme: { ...DEFAULT_THEME, learn, finishFx }, timeline: { ...d.timeline, duration: 90 } };
}
const items = (d: ProjectDocument) => drawSchedule(d, d.layers[d.layerOrder[0]] as never).items;

describe('learn colours', () => {
  it('is off unless turned on', () => {
    const d = doc(['#ff0000', '#0000ff'], false);
    expect(items(d).every((i) => !i.hold)).toBe(true);
    expect(recapOf(d)).toBeNull();
  });

  it('holds each new colour once (not a colour seen before), after the dip', () => {
    const off = items(doc(['#ff0000', '#0000ff', '#ff0505'], false));
    const d = doc(['#ff0000', '#0000ff', '#ff0505'], true);
    const on = items(d);
    expect(on.map((i) => i.hold ?? 0)).toEqual([LEARN_HOLD, LEARN_HOLD, 0]);
    expect(on[0].fillStart - on[0].pickStart).toBeCloseTo(off[0].fillStart - off[0].pickStart + LEARN_HOLD, 5);
    // The dip happens at the same moment as without the hold; the hold comes after it.
    expect(dipTime(on[0])).toBeCloseTo(dipTime(off[0]), 5);
    expect(holdTime(on[0])).toBeGreaterThan(dipTime(on[0]));
    expect(learnedColours(d).map((c) => c.colour)).toEqual(['#ff0000', '#0000ff']);
    expect(learnName(d, '#ff0000')).toBe('Red');
    expect(audibleClips(d).filter((c) => c.src === 'sfx:ding')).toHaveLength(2);
  });

  it('shows the recap at the end, before the end show', () => {
    const d = doc(['#ff0000', '#0000ff'], true, true);
    const r = recapOf(d)!;
    expect(r.start).toBeGreaterThan(drawAnimTotal(d));
    expect(finishStart(d)).toBeCloseTo(r.start + recapLen(2), 5);
    expect(finishEnd(d)).toBeGreaterThan(finishStart(d)!);
    const m = recapMarkup(d, r.colours, 2);
    expect(m).toContain('We learned colours!');
    expect(m).toContain('Blue');
    expect(recapMarkup(d, r.colours, recapLen(2) + 0.1)).toBe('');
    const hi = { ...d, story: { on: true, lang: 'hi' as const, voice: 'x', volume: 1, lines: {} } };
    expect(learnName(hi, '#ff0000')).toBe('लाल');
  });

  it('story lines teach the colour name', () => {
    const d = doc(['#ff0000', '#0000ff'], true);
    const lines = [...templateLines(storySteps(d), 'Car', 'en').values()].join(' ');
    expect(lines).toMatch(/red/i);
    expect(lines).toMatch(/blue/i);
    expect(storySteps(d).every((s) => s.learn)).toBe(true);
  });
});
