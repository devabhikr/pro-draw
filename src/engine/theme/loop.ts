/**
 * Loop ending: when everything is over, the picture holds a moment, then fades
 * back to exactly how the video starts. The last frame is the first frame, so
 * the video can play round and round without a jump (good for Shorts).
 */
import type { ProjectDocument } from '@/types/document';
import { drawAnimTotal } from '../animation/drawAnim';
import { finishEnd } from './fun';
import { nameTraceEnd } from './nameTrace';
import { stickersEnd } from './stickers';
import { themeOf } from './theme';

/** Seconds the finished picture stays before the fade back. */
export const LOOP_HOLD = 1;
/** Seconds of the fade back to the start. */
export const LOOP_FADE = 1.2;

/** When the fade back starts, or null when the loop ending is off. */
export function loopStart(doc: ProjectDocument): number | null {
  if (!themeOf(doc).loop) return null;
  const total = drawAnimTotal(doc);
  if (total <= 0) return null;
  return Math.max(total, finishEnd(doc), nameTraceEnd(doc), stickersEnd(doc)) + LOOP_HOLD;
}

/** End of the loop ending (0 when off): the video should stop right here. */
export const loopEnd = (doc: ProjectDocument) => {
  const s = loopStart(doc);
  return s === null ? 0 : s + LOOP_FADE;
};

/** How far the start picture has faded in over the end (0 = not at all, 1 = fully). */
export function loopMix(doc: ProjectDocument, t: number): number {
  const s = loopStart(doc);
  if (s === null || t <= s) return 0;
  const k = Math.min(1, (t - s) / LOOP_FADE);
  return k * k * (3 - 2 * k);
}
