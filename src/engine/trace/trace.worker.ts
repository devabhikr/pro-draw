/// <reference lib="webworker" />
/** Runs auto-tracing off the main thread so the editor stays responsive. */
import { trace, type Placement, type TraceOptions } from './trace';
import { traceCartoon, traceLineArt } from './cartoon';

export interface TraceRequest {
  id: number;
  image: { data: Uint8ClampedArray; width: number; height: number };
  options: TraceOptions;
  place: Placement;
}

self.onmessage = (e: MessageEvent<TraceRequest>) => {
  const { id, image, options, place } = e.data;
  try {
    const progress = (f: number) => self.postMessage({ id, progress: f });
    const result =
      options.mode === 'cartoon' ? traceCartoon(image, options, place, progress) : options.mode === 'shapes' && options.centerline !== false ? traceLineArt(image, options, place, progress) : { fills: trace(image, options, place, progress), lines: [] };
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: (err as Error).message || 'Tracing failed' });
  }
};
