import { describe, expect, it } from 'vitest';
import type { ProjectDocument, StorySettings } from '@/types/document';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawSchedule } from '../animation/drawAnim';
import { audibleClips } from '../audio/audioMix';
import { DEFAULT_STORY, storyClips, storySteps, VOICE_FAST, VOICE_PAD, VOICE_SLOW, voiceKey } from './story';
import { colourName, templateLines } from './templates';
import { firstSound, trimQuiet, wavBlob } from '@/services/story/piper';

const style = (color: string) => ({ fill: { kind: 'solid' as const, color }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } });

function doc(story?: Partial<StorySettings>, colourOnly = false): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  [100, 400, 700].forEach((x, i) => {
    d = addObject(d, createPathObject(buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style(['#ff0000', '#ff1010', '#2050d0'][i]), 'Sq', false, { x, y: 300 }));
  });
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, palette: true, colourOnly } });
  return { ...d, story: story ? { ...DEFAULT_STORY, ...story } : undefined, timeline: { ...d.timeline, duration: 60 } };
}

const withStory = (d: ProjectDocument, s: Partial<StorySettings>): ProjectDocument => ({ ...d, story: { ...DEFAULT_STORY, ...s } });
const items = (d: ProjectDocument) => drawSchedule(d, d.layers[d.layerOrder[0]] as never).items;

describe('story voice', () => {
  it('lists a draw step per shape, or a colour step when only colouring', () => {
    expect(storySteps(doc()).map((s) => s.phase)).toEqual(['draw', 'draw', 'draw']);
    const c = storySteps(doc(undefined, true));
    expect(c.map((s) => s.phase)).toEqual(['colour', 'colour', 'colour']);
    expect(c[2].colour).toBe('#2050d0');
  });

  const said = (id: string, text: string, length: number) => ({ [id]: { text, audio: { src: `data:${text}`, length, from: 'voice' as const, key: voiceKey(DEFAULT_STORY.voice, text) } } });

  it('starts the voice with its step, and the shape fits the voice (a bit slower, not a long wait)', () => {
    const plain = doc({});
    const ids = storySteps(plain).map((s) => s.id);
    const before = items(plain);
    const usual = before[0].drawEnd - before[0].drawStart;
    const d = withStory(plain, { lines: said(ids[0], 'Hello there', 5) });
    const after = items(d);
    // Long voice: the line draws at most 1.5x slower, and starts right away.
    expect(after[0].drawStart).toBeCloseTo(before[0].drawStart, 5);
    expect(after[0].drawEnd - after[0].drawStart).toBeCloseTo(usual * VOICE_SLOW, 5);
    // The next step has no voice, so it does not wait: the voice talks on over it.
    expect(after[1].drawStart).toBeLessThan(after[0].drawStart + 5);
    const clips = storyClips(d);
    expect(clips).toHaveLength(1);
    expect(clips[0].start).toBeCloseTo(after[0].drawStart, 5);
    expect(audibleClips(d).some((c) => c.id === clips[0].id)).toBe(true);
    // The picture lasts until the voice is done.
    expect(drawSchedule(d, d.layers[d.layerOrder[0]] as never).total).toBeGreaterThanOrEqual(after[0].drawStart + 5 + VOICE_PAD - 1e-6);
  });

  it('a step with its own voice waits for the voice before it to end', () => {
    const plain = doc({});
    const ids = storySteps(plain).map((s) => s.id);
    const d = withStory(plain, { lines: { ...said(ids[0], 'A long hello to all my friends', 5), ...said(ids[1], 'Next', 0.5) } });
    const it = items(d);
    expect(it[1].drawStart).toBeGreaterThanOrEqual(it[0].drawStart + 5 + VOICE_PAD - 1e-6);
  });

  it('a short voice makes the shape quicker, so they end together', () => {
    const plain = doc({}, true);
    const ids = storySteps(plain).map((s) => s.id);
    const before = items(plain);
    const usual = before[0].fillEnd - before[0].fillStart;
    const d = withStory(plain, { lines: said(ids[0], 'Red', 0.9 + 0.1) });
    const it = items(d)[0];
    const pk = it.fillStart - it.pickStart;
    const fd = it.fillEnd - it.fillStart;
    expect(fd).toBeLessThanOrEqual(usual + 1e-6);
    expect(fd).toBeGreaterThanOrEqual(usual / VOICE_FAST - 1e-6);
    expect(fd).toBeCloseTo(Math.min(usual * VOICE_SLOW, Math.max(usual / VOICE_FAST, Math.max(0.2, 1 + VOICE_PAD - pk))), 5);
  });

  it('ignores a made voice whose text changed, but keeps own recordings', () => {
    const base = doc({});
    const ids = storySteps(base).map((s) => s.id);
    const d = withStory(base, { lines: { [ids[0]]: { text: 'new text', audio: { src: 'data:x', length: 5, from: 'voice', key: voiceKey(DEFAULT_STORY.voice, 'old text') } }, [ids[1]]: { text: '', audio: { src: 'data:y', length: 2, from: 'mic' } } } });
    expect(storyClips(d).map((c) => c.id)).toEqual([`story-${ids[1]}`]);
    expect(storyClips({ ...d, story: { ...d.story!, on: false } })).toEqual([]);
  });

  it('fills fun lines with colour names, in English and Hindi', () => {
    expect(colourName('#ff1010', 'en')).toBe('red');
    expect(colourName('#2050d0', 'hi')).toBe('नीला');
    const steps = storySteps(doc(undefined, true));
    const en = templateLines(steps, 'Car', 'en');
    expect(en.size).toBe(3);
    expect([...en.values()].join(' ')).toMatch(/red/);
    expect([...en.values()].join(' ')).toMatch(/blue/);
    const hi = templateLines(steps, 'Car', 'hi');
    expect([...hi.values()].join(' ')).toMatch(/लाल/);
    expect(templateLines(steps, 'Car', 'en')).toEqual(en);
  });

  it('writes a WAV file', async () => {
    const b = wavBlob(new Float32Array([0, 0.5, -0.5, 1]), 22050);
    expect(b.size).toBe(44 + 8);
    const v = new DataView(await b.arrayBuffer());
    expect(v.getUint32(24, true)).toBe(22050);
    expect(v.getInt16(46, true)).toBe(Math.trunc(0.5 * 0x7fff));
  });
});

describe('voices', () => {
  it('says a sentence again a little faster when the voice gave no sound', async () => {
    const speeds: number[] = [];
    const broken = trimQuiet(new Float32Array([NaN, NaN, 0]), 24000);
    const pcm = await firstSound(async (k) => (speeds.push(k), speeds.length < 3 ? broken : new Float32Array([0.5])));
    expect(speeds.length).toBe(3);
    expect(Math.max(...speeds)).toBeLessThan(1.15);
    expect(pcm).toHaveLength(1);
    expect(await firstSound(async () => broken)).toBeNull();
  });
});
