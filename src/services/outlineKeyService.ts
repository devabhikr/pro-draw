/**
 * "Trace by outline colour": runs the trace in its own worker and adds the
 * result as the usual Lines + Colours layers, with the drawing order set by
 * the outline colours (red part first, then orange, …, black details last).
 */
import type { Id, ProjectDocument } from '@/types/document';
import { updateLayer, updateObject } from '@/engine/document/mutations';
import { orderByPreset } from '@/engine/animation/drawAnim';
import { keyName, type OutlineKeyResult } from '@/engine/trace/outlineKey';
import type { TraceOptions } from '@/engine/trace/trace';
import { addCartoonTrace, type CartoonLayers, type TraceSource } from './traceService';
import { withCartoonAnim } from '@/app/commands';

let worker: Worker | null = null;
let pending: { resolve: (v: OutlineKeyResult | null) => void } | null = null;

/** Traces in a worker. A new call cancels the running one (its promise gives null). */
export function runOutlineKeyTrace(src: TraceSource, options: TraceOptions, onProgress?: (f: number) => void): Promise<OutlineKeyResult | null> {
  if (pending) {
    worker?.terminate();
    worker = null;
    pending.resolve(null);
    pending = null;
  }
  const w = (worker ??= new Worker(new URL('../engine/trace/outlineKey.worker.ts', import.meta.url), { type: 'module' }));
  return new Promise((resolve, reject) => {
    const job = { resolve };
    pending = job;
    const done = () => {
      if (pending === job) pending = null;
      w.onmessage = null;
      w.onerror = null;
    };
    w.onmessage = (e: MessageEvent<{ progress?: number; result?: OutlineKeyResult; error?: string }>) => {
      const m = e.data;
      if (m.result) {
        done();
        resolve(m.result);
      } else if (m.error) {
        done();
        reject(new Error(m.error));
      } else if (m.progress !== undefined) onProgress?.(m.progress);
    };
    w.onerror = (e) => {
      done();
      worker?.terminate();
      worker = null;
      reject(new Error(e.message || 'The tracing worker failed.'));
    };
    const copy = new Uint8ClampedArray(src.image.data);
    w.postMessage({ image: { data: copy, width: src.image.width, height: src.image.height }, options, place: src.place }, [copy.buffer]);
  });
}

/** Ids of one layer in part order (each part's own shapes in Smart order), and named after their part. */
function orderByParts(d: ProjectDocument, layerId: Id, keys: number[], kind: string): { doc: ProjectDocument; order: Id[] } {
  const ids = d.layers[layerId]?.objectIds ?? [];
  let x = d;
  const order: Id[] = [];
  const used = [...new Set(keys)].sort((a, b) => a - b);
  for (const k of used) {
    const group = ids.filter((_, i) => keys[i] === k);
    const sorted = orderByPreset(x, group, 'smart');
    sorted.forEach((id, n) => {
      x = updateObject(x, id, (o) => ({ ...o, name: `${keyName(k).replace(' (details)', '')} part ${kind} ${n + 1}` }));
    });
    order.push(...sorted);
  }
  return { doc: x, order };
}

/** Adds the traced picture (one undo step). With `animate`, lines draw part by part, then colours part by part. */
export function addOutlineKeyTrace(sourceId: Id, result: OutlineKeyResult, hideSource: boolean, animate: boolean, lineWidth = 0): CartoonLayers {
  return addCartoonTrace(
    sourceId,
    result,
    hideSource,
    (d, ids) => {
      let x = animate ? withCartoonAnim(d, ids.lines, ids.colours) : d;
      for (const [layerId, keys, kind] of [
        [ids.lines, result.lineKeys, 'line'],
        [ids.colours, result.fillKeys, 'colour'],
      ] as const) {
        if (!layerId) continue;
        const r = orderByParts(x, layerId, keys, kind);
        x = r.doc;
        const l = x.layers[layerId];
        if (animate && l?.drawAnim) x = updateLayer(x, layerId, { drawAnim: { ...l.drawAnim, order: r.order, orderPreset: 'custom' } });
      }
      return x;
    },
    lineWidth,
  );
}
