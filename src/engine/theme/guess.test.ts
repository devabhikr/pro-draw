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
import { guessCardMarkup } from './guessCard';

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

  it('says the game out loud: what colour, oops, praise and the colour name', () => {
    const d = doc(['#ff0000', '#ff0000', '#0000ff'], true);
    const voice = audibleClips(d).filter((c) => c.src.startsWith('sounds/voice/') || c.src.startsWith('colour-names/'));
    const srcs = voice.map((c) => c.src);
    expect(srcs.filter((x) => x === 'sounds/voice/en/what-colour.mp3')).toHaveLength(2);
    expect(srcs.filter((x) => x === 'sounds/voice/en/oops.mp3')).toHaveLength(2);
    expect(srcs).toContain('sounds/voice/en/great-job.mp3');
    expect(srcs).toContain('colour-names/en/red.mp3');
    // "What colour?" comes first, then "Oops!", then the praise.
    const at = (src: string) => voice.find((c) => c.src === src)!.start;
    expect(at('sounds/voice/en/what-colour.mp3')).toBeLessThan(at('sounds/voice/en/oops.mp3'));
    expect(at('sounds/voice/en/oops.mp3')).toBeLessThan(at('sounds/voice/en/great-job.mp3'));
    // Hindi story: Hindi clips.
    const hi = { ...d, story: { ...(d.story ?? {}), lang: 'hi' } } as ProjectDocument;
    expect(audibleClips(hi).map((c) => c.src)).toContain('sounds/voice/hi/what-colour.mp3');
    // Voice can be turned off; the sounds stay.
    const off = { ...d, theme: { ...d.theme, guessVoice: false } } as ProjectDocument;
    const offSrcs = audibleClips(off).map((c) => c.src);
    expect(offSrcs.some((x) => x.startsWith('sounds/voice/'))).toBe(false);
    expect(offSrcs).toContain('sfx:yes');
  });

  it('asks only the shapes you pick, or skips a shape you turn off', () => {
    const base = doc(['#ff0000', '#00ff00', '#0000ff'], true);
    const lid = base.layerOrder[0];
    const ids = items(base).map((i) => i.objectId);
    const withOv = (d: ProjectDocument, ov: Record<string, { guess: boolean }>) =>
      ({ ...d, layers: { ...d.layers, [lid]: { ...d.layers[lid], drawAnim: { ...d.layers[lid].drawAnim!, overrides: ov } } } }) as ProjectDocument;
    // Every new colour, but the green one turned off.
    const skip = withOv(base, { [ids[1]]: { guess: false } });
    expect(items(skip).map((i) => !!i.guess)).toEqual([true, false, true]);
    // Only picked: just the blue one.
    const picked = withOv({ ...base, theme: { ...base.theme, guessPick: 'picked' } } as ProjectDocument, { [ids[2]]: { guess: true } });
    expect(items(picked).map((i) => !!i.guess)).toEqual([false, false, true]);
    expect(guessSoundTimes(picked).wrong).toHaveLength(1);
  });

  it('shows a small finished copy in a corner while colouring, with the asked shape blinking', () => {
    const d = doc(['#ff0000', '#0000ff'], true);
    const it0 = items(d)[0];
    const at = guessCardMarkup(d, it0.pickStart + 1);
    expect(at).toContain('guess-card');
    expect(at).toContain('#ffb703');
    expect(at).toContain('#ff0000');
    expect(guessCardMarkup(d, 0)).toBe('');
    expect(guessCardMarkup({ ...d, theme: { ...d.theme, guessCard: false } } as ProjectDocument, it0.pickStart + 1)).toBe('');
    expect(guessCardMarkup(doc(['#ff0000', '#0000ff'], false), it0.pickStart + 1)).toBe('');
  });
});
