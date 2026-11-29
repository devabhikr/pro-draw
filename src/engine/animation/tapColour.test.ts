import { describe, expect, it } from 'vitest';
import type { PathObject } from '@/types/document';
import { finishOf, finishPaint } from '@/stores/toolStore';
import { DEFAULT_DRAW_ANIM, fillDuration } from './drawAnim';

const white = { fill: { kind: 'solid', color: '#ffffff' } } as unknown as PathObject;
const anim = { ...DEFAULT_DRAW_ANIM, fillDuration: 1.5, overrides: {} };

describe('tap to colour', () => {
  it('builds paints for each finish and reads the finish back', () => {
    expect(finishPaint('#e53935', 'plain')).toEqual({ kind: 'solid', color: '#e53935' });
    expect(finishPaint('#e53935', 'crayon')).toMatchObject({ kind: 'texture', texture: 'crayon', color: '#e53935' });
    expect(finishPaint('#e53935', 'stars')).toMatchObject({ kind: 'pattern', pattern: 'stars', color: '#e53935', background: '#ffffff' });
    for (const f of ['plain', 'chalk', 'watercolor', 'dots'] as const) expect(finishOf(finishPaint('#123456', f))).toBe(f);
  });

  it('a white traced shape skips colouring, but animates once the user colours it', () => {
    expect(fillDuration(white, anim, '#ffffff')).toBe(0);
    for (const f of ['plain', 'crayon', 'hearts'] as const) {
      expect(fillDuration({ ...white, fill: finishPaint('#e53935', f) }, anim, '#ffffff')).toBe(1.5);
    }
    // Even white chalk animates: only plain white matches the background.
    expect(fillDuration({ ...white, fill: finishPaint('#ffffff', 'chalk') }, anim, '#ffffff')).toBe(1.5);
  });
});
