/// <reference lib="webworker" />
/** Plans the painting off the main thread so the editor stays responsive. */
import { planPainting, type FaceTaps } from './plan';

export interface PlanRequest {
  id: number;
  image: { data: Uint8ClampedArray; width: number; height: number };
  taps: FaceTaps;
}

self.onmessage = (e: MessageEvent<PlanRequest>) => {
  const { id, image, taps } = e.data;
  try {
    const plan = planPainting(image, taps, (f) => self.postMessage({ id, progress: f }));
    const buffers = plan.parts.flatMap((p) => [p.px.buffer, p.at.buffer, p.rgb.buffer, p.cover.buffer, p.path.buffer, p.lean.buffer]) as ArrayBuffer[];
    self.postMessage({ id, plan }, { transfer: buffers });
  } catch (err) {
    self.postMessage({ id, error: (err as Error).message || 'The painting could not be planned.' });
  }
};
