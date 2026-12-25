/**
 * "Wrong-colour fun" video: a few big parts are first coloured a silly
 * colour (a purple sun!). Then a red cross and "Oops!" pop up, the silly paint
 * is wiped away, and the part is coloured the right colour.
 * Everything is worked out from the time, so play, scrub and video export match.
 */
import type { ProjectDocument } from '@/types/document';

/** Seconds to go to the silly colour and to the part. */
export const SILLY_GO = 0.8;
/** Seconds of "Oops!". */
export const SILLY_OOPS = 1.3;
/** Seconds the silly paint takes to wipe away. */
export const SILLY_WIPE = 0.7;
/** At most this many parts get a silly colour. */
export const SILLY_MAX = 3;

export const sillyOn = (doc: Pick<ProjectDocument, 'theme'>) => !!doc.theme?.silly;

/** Seconds of silly painting for a part that takes `fill` seconds to colour. */
export const sillyPaint = (fill: number) => Math.max(0.6, Math.min(1.6, fill * 0.6));
/** All the silly time before the real colour is picked. */
export const sillyLen = (fill: number, oops = SILLY_OOPS) => SILLY_GO + sillyPaint(fill) + oops + SILLY_WIPE;

/** Where we are in the silly part, `k` seconds in. `p`: seconds of painting, `oops`: seconds before the wipe. */
export function sillyPhase(k: number, p: number, oops = SILLY_OOPS): { phase: 'go' | 'paint' | 'oops' | 'wipe'; f: number } {
  if (k < SILLY_GO) return { phase: 'go', f: k / SILLY_GO };
  if (k < SILLY_GO + p) return { phase: 'paint', f: (k - SILLY_GO) / p };
  if (k < SILLY_GO + p + oops) return { phase: 'oops', f: (k - SILLY_GO - p) / oops };
  return { phase: 'wipe', f: Math.min(1, (k - SILLY_GO - p - oops) / SILLY_WIPE) };
}
