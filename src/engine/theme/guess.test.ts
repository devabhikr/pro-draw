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
import { guessLen, WRONG_LEN } from './guess';
import { dipTime, guessSoundTimes } from './fun';

const style = (color: string) => ({ fill: { kind: 'solid' as const, color }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } });

function doc(colours: string[], guess: boolean, colourOnly = true): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  colours.forEach((c, i) => {
    d = addObject(d, createPathObject(buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style(c), 'Sq', false, { x: 100 + i * 150, y: 300 }));
  });
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, palette: true, pickDuration: 1, colourOnly } });
  return { ...d, theme: { ...DEFAULT_THEME, guess, guessWait: 3 }, timeline: { ...d.timeline, duration: 90 } };
}
const items = (d: ProjectDocument) => drawSchedule(d, d.layers[d.layerOrder[0]] as never).items;

describe('guess the colour game', () => {
  it('is off unless turned on', () => {
    const d = doc(['#ff0000', '#0000ff'], false);
    expect(items(d).every((i) => !i.guess)).toBe(true);
    expect(guessSoundTimes(d).tick).toEqual([]);
  });

  it('asks before each new colour (not the same colour again), and the step waits for it', () => {
    const off = items(doc(['#ff0000', '#ff0000', '#0000ff'], false));
    const d = doc(['#ff0000', '#ff0000', '#0000ff'], true);
    const on = items(d);
    expect(on.map((i) => i.guess ?? 0)).toEqual([guessLen(d), 0, guessLen(d)]);
    expect(on[0].fillStart - on[0].pickStart).toBeCloseTo(off[0].fillStart - off[0].pickStart + 3 + WRONG_LEN, 5);
    const s = guessSoundTimes(d);
    expect(s.tick).toHaveLength(6);
    expect(s.wrong).toHaveLength(2);
    expect(s.right[0]).toBeCloseTo(dipTime(on[0]), 5);
    expect(s.right[0]).toBeGreaterThan(s.wrong[0]);
    const srcs = audibleClips(d).map((c) => c.src);
    expect(srcs.filter((x) => x === 'sfx:wrong')).toHaveLength(2);
    expect(srcs.filter((x) => x === 'sfx:yes')).toHaveLength(2);
  });

  it('needs two colours to have a wrong one', () => {
    const d = doc(['#ff0000', '#ff0000'], true);
    expect(items(d).every((i) => !i.guess)).toBe(true);
  });

  it('story lines ask instead of telling the colour', () => {
    const d = doc(['#ff0000', '#0000ff'], true);
    const steps = storySteps(d);
    expect(steps.every((s) => s.guess)).toBe(true);
    const lines = [...templateLines(steps, 'Car', 'en').values()].join(' ');
    expect(lines).not.toMatch(/red|blue/);
    expect(lines).toMatch(/\?/);
  });
});
