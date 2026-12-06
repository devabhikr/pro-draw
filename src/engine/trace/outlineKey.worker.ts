/// <reference lib="webworker" />
/** Runs "trace by outline colour" off the main thread (its own worker, so the normal trace is untouched). */
import type { Placement, TraceOptions } from './trace';
import { traceByOutlineColour } from './outlineKey';

export interface OutlineKeyRequest {
  image: { data: Uint8ClampedArray; width: number; height: number };
  options: TraceOptions;
  place: Placement;
}

self.onmessage = (e: MessageEvent<OutlineKeyRequest>) => {
  const { image, options, place } = e.data;
  try {
    const result = traceByOutlineColour(image, options, place, (f) => self.postMessage({ progress: f }));
    self.postMessage({ result });
  } catch (err) {
    self.postMessage({ error: (err as Error).message || 'Tracing failed' });
  }
};
