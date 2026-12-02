/** Animation settings of the two Steps layers (hand + marker lines, then brush colours). */
import type { DrawAnimation, Id } from '@/types/document';

/** Speed 1×: marker in px/s and brush in px/s. */
export const BASE_DRAW = 380;
export const BASE_FILL = 700;

/** The lines layer at a speed (1 = normal). */
export function linesAnim(speed: number): Partial<DrawAnimation> {
  return { palette: false, pencil: true, pen: 'marker', hand: true, keepLines: true, drawSpeed: BASE_DRAW * speed, minDraw: 0.3 / speed, maxDraw: 60, gap: 0.35 / speed, partPause: 0, startAt: 0.5, sequence: 'outlines-first' };
}

/** The colours layer at a speed, starting when the lines layer is done. */
export function coloursAnim(speed: number, lines: Id): Partial<DrawAnimation> {
  return { colourOnly: true, hand: true, pencil: false, keepLines: false, palette: true, fillStyle: 'brush', fillSpeed: BASE_FILL * speed, pickDuration: 0.9 / speed, fillDuration: 0.9 / speed, gap: 0.2 / speed, partPause: 0, startAfter: lines, startAt: 0.4, sequence: 'outlines-first' };
}
