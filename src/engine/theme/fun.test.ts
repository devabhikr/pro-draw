import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import type { ProjectDocument } from '@/types/document';
import { documentToSvg } from '../rendering/paint';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawAnimTotal, drawSchedule } from '../animation/drawAnim';
import { audibleClips } from '../audio/audioMix';
import { BOUNCE_LEN, bounceScale, rainbowMarkup, rainbowStart, RAINBOW_LEN, CHEER_LEN, CHEER_SRC, cheerAt, DIP_AT, drawSfxTimes, finishEnd, finishMarkup, finishScale, finishStart, FINISH_LEN, funClips, glitterFx, glitterTimes, pickFx, pickTimes } from './fun';
import { DEFAULT_THEME } from './theme';

const style = { fill: { kind: 'solid' as const, color: '#ff0000' }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } };

function doc(fun: { pickFx?: boolean; finishFx?: boolean; finishText?: string }): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  for (const x of [100, 400]) d = addObject(d, createPathObject(buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style, 'Sq', false, { x, y: 300 }));
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, palette: true, pickDuration: 1 } });
  return { ...d, theme: { ...DEFAULT_THEME, ...fun }, timeline: { ...d.timeline, duration: 60 } };
}

describe('fun animations', () => {
  it('are off unless turned on', () => {
    const d = doc({});
    expect(finishStart(d)).toBeNull();
    expect(pickTimes(d)).toEqual([]);
    expect(funClips(d)).toEqual([]);
    expect(finishMarkup(d, 100)).toBe('');
  });

  it('pops once per colour pick, at the dip', () => {
    const d = doc({ pickFx: true });
    const l = d.layers[d.layerOrder[0]] as never;
    const items = drawSchedule(d, l).items;
    const times = pickTimes(d);
    expect(times).toHaveLength(2);
    expect(times[0]).toBeCloseTo(items[0].pickStart + (items[0].fillStart - items[0].pickStart) * DIP_AT, 5);
    expect(audibleClips(d).filter((c) => c.src === 'sfx:pop')).toHaveLength(2);
    expect(pickFx(0.1)!.wiggle).not.toBe(0);
    expect(pickFx(2)).toBeNull();
  });

  it('shows the end show after the picture is done, with ta-da and clapping', () => {
    const d = doc({ finishFx: true, finishText: 'Super <3' });
    const s = finishStart(d)!;
    expect(s).toBeGreaterThan(drawAnimTotal(d));
    expect(finishMarkup(d, s - 0.1)).toBe('');
    const m = finishMarkup(d, s + 1.5);
    expect(m).toContain('fun-finish');
    expect(m).toContain('&lt;');
    expect(finishScale(d, s + 0.2)).not.toBe(1);
    expect(finishScale(d, s + FINISH_LEN)).toBe(1);
    expect(funClips(d).map((c) => c.src)).toEqual(['sfx:tada', 'sfx:clap']);
  });
});

describe('glitter', () => {
  const glitterDoc = (off?: boolean) => {
    const d = doc({});
    const id = d.layers[d.layerOrder[0]].objectIds[0];
    const o = d.objects[id];
    return { d: { ...d, theme: { ...d.theme!, glitterFx: off ? false : undefined }, objects: { ...d.objects, [id]: { ...o, fill: { kind: 'texture' as const, texture: 'glitter' as const, color: '#ff66cc', scale: 1, strength: 1 } } } }, id };
  };

  it('sparkles, shines once and pops stars after the shape is coloured', () => {
    const { d, id } = glitterDoc();
    const done = glitterTimes(d);
    expect(done).toHaveLength(1);
    expect(audibleClips(d).filter((c) => c.src === 'sfx:sparkle')).toHaveLength(1);
    const o = d.objects[id];
    expect(glitterFx(o, done[0], done[0] - 0.1)).toEqual({ inside: '', outside: '' });
    const early = glitterFx(o, done[0], done[0] + 0.3);
    expect(early.inside).toContain('clip-path');
    expect(early.inside).toContain('linearGradient');
    expect(early.outside).toContain('glitter-pop');
    const later = glitterFx(o, done[0], done[0] + 5);
    expect(later.inside).not.toContain('linearGradient');
    expect(later.outside).toBe('');
  });

  it('can be turned off', () => {
    const { d } = glitterDoc(true);
    expect(glitterTimes(d)).toEqual([]);
  });
});

const inked = (d: ProjectDocument): ProjectDocument => ({
  ...d,
  objects: Object.fromEntries(Object.entries(d.objects).map(([k, o]) => [k, { ...o, stroke: { ...o.stroke, paint: { kind: 'solid', color: '#000000' }, width: 4 } }])) as ProjectDocument['objects'],
});

describe('sound effects', () => {
  it('are off unless turned on', () => {
    expect(funClips(doc({}))).toEqual([]);
  });

  it('scratch while lines draw, pop as each part is coloured, cheer at the end', () => {
    const d = inked(doc({ scratchSfx: true, fillPopSfx: true, cheerSfx: true } as never));
    const l = d.layers[d.layerOrder[0]] as never;
    const items = drawSchedule(d, l).items;
    const clips = audibleClips(d);
    expect(clips.filter((c) => c.src === 'sfx:pencil').length).toBeGreaterThan(0);
    const pops = clips.filter((c) => c.src === 'sfx:bubble');
    expect(pops).toHaveLength(2);
    expect(pops[1].start).toBeCloseTo(items[1].fillEnd - 0.05, 5);
    const cheer = clips.filter((c) => c.src === CHEER_SRC);
    expect(cheer).toHaveLength(1);
    expect(cheerAt(d)).toBeGreaterThan(drawAnimTotal(d));
    expect(finishEnd(d)).toBeGreaterThanOrEqual(cheerAt(d)! + CHEER_LEN);
    expect(existsSync(`public/${CHEER_SRC}`)).toBe(true);
  });

  it('does not play a second scratch when the Sound panel drawing sounds are there', () => {
    const d = inked(doc({ scratchSfx: true } as never));
    expect(drawSfxTimes(d).scratch.length).toBeGreaterThan(0);
    const withOwn = { ...d, audio: { duck: true, clips: [{ id: 'x', name: 'p', kind: 'effect', src: 'sfx:pencil', length: 2, start: 0, duration: 1, trimStart: 0, volume: 1, fadeIn: 0, fadeOut: 0, loop: true, muted: false, auto: true }] } } as ProjectDocument;
    expect(drawSfxTimes(withOwn).scratch).toEqual([]);
  });
});

describe('rainbow sweep and bounce', () => {
  it('are off unless turned on', () => {
    const d = doc({});
    expect(rainbowStart(d)).toBeNull();
    expect(rainbowMarkup(d, 100)).toBe('');
  });

  it('the rainbow crosses the picture after it is done, and the video waits for it', () => {
    const d = doc({ rainbowFx: true } as never);
    const s = rainbowStart(d)!;
    expect(s).toBeGreaterThan(drawAnimTotal(d));
    expect(rainbowMarkup(d, s - 0.1)).toBe('');
    expect(rainbowMarkup(d, s + RAINBOW_LEN / 2)).toContain('fun-rainbow');
    expect(rainbowMarkup(d, s + RAINBOW_LEN + 0.1)).toBe('');
    expect(finishEnd(d)).toBeGreaterThanOrEqual(s + RAINBOW_LEN);
  });

  it('a part bounces just after it is coloured, then stays still', () => {
    expect(bounceScale(-0.1)).toBe(1);
    expect(bounceScale(0.1)).toBeGreaterThan(1.05);
    expect(bounceScale(BOUNCE_LEN)).toBe(1);
    const d = doc({ bounceFx: true } as never);
    const l = d.layers[d.layerOrder[0]] as never;
    const it = drawSchedule(d, l).items[0];
    expect(documentToSvg(d, { time: it.fillEnd + 0.1 })).toMatch(/scale\(1\.\d+\)/);
    expect(documentToSvg(d, { time: it.fillEnd + BOUNCE_LEN + 0.1 })).not.toMatch(/scale\(1\.\d+\) translate/);
  });
});
