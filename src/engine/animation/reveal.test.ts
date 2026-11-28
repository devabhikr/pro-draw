import { describe, expect, it } from 'vitest';
import type { RevealData, RevealStroke } from '@/types/document';
import { DEFAULT_REVEAL, DEFAULT_REVEAL_BRUSH, revealSchedule, revealTotal, strokeDuration } from './reveal';

const stroke = (durMs: number, pauseBefore = 0): RevealStroke => ({
  id: `s${durMs}`,
  brush: DEFAULT_REVEAL_BRUSH,
  usePressure: false,
  points: [0, 0, 1, 0, 10, 10, 1, durMs],
  pauseBefore,
});

describe('reveal schedule', () => {
  it('places strokes after the lead-in, in order, with capped pauses', () => {
    const r: RevealData = { ...DEFAULT_REVEAL, leadIn: 0.5, maxGap: 0.4, speed: 1, strokes: [stroke(1000), stroke(500, 3), stroke(250, 0.1)] };
    const { strokes, total } = revealSchedule(r);
    expect(strokes.map((s) => [s.start, s.end])).toEqual([
      [0.5, 1.5],
      [1.9, 2.4],
      [2.5, 2.75],
    ]);
    expect(total).toBeCloseTo(2.75);
  });

  it('scales stroke durations and pauses by speed', () => {
    const r: RevealData = { ...DEFAULT_REVEAL, leadIn: 0, maxGap: 1, speed: 2, strokes: [stroke(1000), stroke(1000, 1)] };
    const { strokes, total } = revealSchedule(r);
    expect(strokes[0]).toMatchObject({ start: 0, end: 0.5 });
    expect(strokes[1].start).toBeCloseTo(1);
    expect(total).toBeCloseTo(1.5);
  });

  it('gives single-point dabs a minimum duration and handles empty reveals', () => {
    const dab: RevealStroke = { ...stroke(0), points: [5, 5, 1, 0] };
    expect(strokeDuration(dab)).toBe(0);
    const { strokes } = revealSchedule({ ...DEFAULT_REVEAL, leadIn: 0, strokes: [dab] });
    expect(strokes[0].end).toBeGreaterThan(0);
    expect(revealSchedule(DEFAULT_REVEAL).total).toBe(0);
    expect(revealTotal({})).toBe(0);
  });
});
