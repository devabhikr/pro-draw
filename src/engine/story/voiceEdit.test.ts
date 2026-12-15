import { describe, expect, it } from 'vitest';
import { copyPart, cutPart, moveMark, pastePart, talkSpan, trimEnds, wavePeaks, type EditedVoice } from './voiceEdit';

const rate = 100;
/** 10 s: quiet 0-2 s, talk 2-8 s, quiet 8-10 s; sample value = its time (to see where bits went). */
function voice(): EditedVoice {
  const pcm = new Float32Array(1000);
  for (let i = 200; i < 800; i++) pcm[i] = 0.2 + (i % 7) * 0.01;
  return { pcm, rate, marks: [{ start: 2, text: 'one' }, { start: 4, text: 'two' }, { start: 6, text: 'three', step: 5 }] };
}

describe('voice editor', () => {
  it('cut removes the part and moves later marks back', () => {
    const v = cutPart(voice(), 3, 5);
    expect(v.pcm.length).toBe(800);
    expect(v.marks.map((m) => m.start)).toEqual([2, 3, 4]);
    expect(v.marks[2].step).toBe(5);
  });
  it('cut works either way round and does nothing for an empty part', () => {
    expect(cutPart(voice(), 5, 3).pcm.length).toBe(800);
    const v = voice();
    expect(cutPart(v, 4, 4)).toBe(v);
  });
  it('copy then paste puts the part in and moves later marks on', () => {
    const v = voice();
    const clip = copyPart(v, 2, 3);
    expect(clip.length).toBe(100);
    const p = pastePart(v, 5, clip);
    expect(p.pcm.length).toBe(1100);
    expect(Array.from(p.pcm.slice(500, 600))).toEqual(Array.from(clip));
    expect(p.marks.map((m) => m.start)).toEqual([2, 4, 7]);
  });
  it('trims the quiet ends', () => {
    const v = voice();
    const [a, b] = talkSpan(v);
    expect(a).toBeCloseTo(1.94, 1);
    expect(b).toBeCloseTo(8.06, 1);
    const t = trimEnds(v);
    expect(t.pcm.length / rate).toBeCloseTo(6.12, 1);
    expect(t.marks[0].start).toBeCloseTo(0.06, 1);
  });
  it('a mark stays between its neighbours', () => {
    const v = voice();
    expect(moveMark(v, 1, 4.5).marks[1].start).toBe(4.5);
    expect(moveMark(v, 1, 1).marks[1].start).toBeCloseTo(2.1);
    expect(moveMark(v, 1, 9).marks[1].start).toBeCloseTo(5.9);
    expect(moveMark(v, 2, 50).marks[2].start).toBeCloseTo(9.9);
  });
  it('wave peaks show talk and quiet', () => {
    const p = wavePeaks(voice(), 0, 10, 10);
    expect(p[1]).toBe(0);
    expect(p[5 * 2 + 1]).toBeGreaterThan(0.2);
  });
});
