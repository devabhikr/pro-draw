import { describe, expect, it } from 'vitest';
import type { AudioClip } from '@/types/document';
import { clipEnvelope, clipSegments, duckEnvelope, DUCK_LEVEL, envelopeAt, liveClip, softLimit, voiceSpans } from './audioMix';
import { joinSpans } from '@/app/audioCommands';
import { BUILTIN_SOUNDS } from '@/services/audio/builtinSounds';

const clip = (p: Partial<AudioClip>): AudioClip => ({ id: 'a', name: 'A', kind: 'effect', src: 'sfx:pop', length: 4, start: 0, duration: 4, trimStart: 0, volume: 1, fadeIn: 0, fadeOut: 0, loop: false, muted: false, ...p });

describe('audio clip timing', () => {
  it('plays once, cut by its own length and the video end', () => {
    expect(clipSegments(clip({ start: 2, duration: 3, length: 10 }), 20)).toEqual([{ when: 2, offset: 0, dur: 3 }]);
    expect(clipSegments(clip({ start: 2, duration: 10, length: 4 }), 20)).toEqual([{ when: 2, offset: 0, dur: 4 }]);
    expect(clipSegments(clip({ start: 8, duration: 4 }), 10)).toEqual([{ when: 8, offset: 0, dur: 2 }]);
    expect(clipSegments(clip({ start: 12 }), 10)).toEqual([]);
    expect(clipSegments(clip({ muted: true }), 10)).toEqual([]);
  });

  it('repeats a looping clip from its cut point until it ends', () => {
    const s = clipSegments(clip({ length: 4, trimStart: 1, duration: 8, loop: true }), 100);
    expect(s).toEqual([
      { when: 0, offset: 1, dur: 3 },
      { when: 3, offset: 1, dur: 3 },
      { when: 6, offset: 1, dur: 2 },
    ]);
  });

  it('fades in and out inside the clip', () => {
    const env = clipEnvelope(clip({ start: 1, duration: 4, volume: 0.5, fadeIn: 1, fadeOut: 2 }), 100);
    expect(envelopeAt(env, 1)).toBe(0);
    expect(envelopeAt(env, 1.5)).toBeCloseTo(0.25);
    expect(envelopeAt(env, 2.5)).toBeCloseTo(0.5);
    expect(envelopeAt(env, 4)).toBeCloseTo(0.25);
    expect(envelopeAt(env, 5)).toBe(0);
    // Fades never overlap on a short clip.
    const short = clipEnvelope(clip({ duration: 1, fadeIn: 3, fadeOut: 3 }), 100);
    expect(envelopeAt(short, 0.5)).toBeCloseTo(1);
  });

  it('makes music quieter while a voice talks', () => {
    const clips = [clip({ id: 'v1', kind: 'voice', start: 2, duration: 2 }), clip({ id: 'v2', kind: 'voice', start: 4.2, duration: 1 }), clip({ id: 'm', kind: 'music', duration: 30 })];
    expect(voiceSpans(clips, 100)).toEqual([[2, 5.2]]);
    const env = duckEnvelope(clips, 100);
    expect(envelopeAt(env, 1)).toBe(1);
    expect(envelopeAt(env, 3)).toBe(DUCK_LEVEL);
    expect(envelopeAt(env, 7)).toBe(1);
  });

  it('background music always lasts to the video end', () => {
    const music = clip({ kind: 'music', start: 2, duration: 5, loop: true, toEnd: true });
    expect(liveClip(music, 40).duration).toBe(38);
    expect(liveClip(music, 4).duration).toBe(2);
    expect(liveClip({ ...music, toEnd: false }, 40).duration).toBe(5);
    expect(liveClip({ ...music, loop: false }, 40).duration).toBe(5);
  });

  it('leaves a normal mix alone and rounds off a mix that is too loud', () => {
    expect(softLimit(0.5)).toBe(0.5);
    expect(softLimit(-0.8)).toBe(-0.8);
    let last = 0.8;
    for (let x = 0.85; x < 1.5; x += 0.05) {
      expect(softLimit(x)).toBeGreaterThan(last);
      last = softLimit(x);
    }
    expect(softLimit(4)).toBeLessThan(1);
    expect(softLimit(-4)).toBeGreaterThan(-1);
  });

  it('joins drawing spans that almost touch', () => {
    expect(
      joinSpans(
        [
          [0, 1],
          [1.1, 2],
          [3, 4],
        ],
        0.15,
      ),
    ).toEqual([
      [0, 2],
      [3, 4],
    ]);
  });
});

describe('built-in sounds', () => {
  it('are the stated length, never silent, never clip', () => {
    for (const s of BUILTIN_SOUNDS) {
      const [l, r] = s.make(8000);
      expect(Math.abs(l.length - s.length * 8000)).toBeLessThanOrEqual(1);
      expect(r.length).toBe(l.length);
      // One check per sound, not one per sample (millions of expect calls made CI time out).
      let peak = 0;
      let finite = true;
      for (const v of l) {
        if (!Number.isFinite(v)) finite = false;
        peak = Math.max(peak, Math.abs(v));
      }
      expect(finite, s.id).toBe(true);
      expect(peak).toBeGreaterThan(0.1);
      expect(peak).toBeLessThanOrEqual(1);
    }
  });
});
