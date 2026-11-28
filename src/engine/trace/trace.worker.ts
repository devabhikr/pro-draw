/// <reference lib="webworker" />
/** Runs auto-tracing off the main thread so the editor stays responsive. */
import { trace, type Placement, type TraceOptions } from './trace';

export interface TraceRequest {
  id: number;
  image: { data: Uint8ClampedArray; width: number; height: number };
  options: TraceOptions;
  place: Placement;
}

self.onmessage = (e: MessageEvent<TraceRequest>) => {
  const { id, image, options, place } = e.data;
  try {
    const shapes = trace(image, options, place, (f) => self.postMessage({ id, progress: f }));
    self.postMessage({ id, shapes });
  } catch (err) {
    self.postMessage({ id, error: (err as Error).message || 'Tracing failed' });
  }
};
