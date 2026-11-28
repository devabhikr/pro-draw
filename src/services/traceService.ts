/**
 * Main-thread side of image tracing: prepares the source pixels (cropped to the
 * visible content and downscaled to a working size), runs the trace in a Web
 * Worker, and turns the result into editable path objects on a new vector layer.
 */
import type { Id, PathObject, ProjectDocument } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { addLayer, addObject } from '@/engine/document/mutations';
import { peekSurface } from '@/engine/raster/surfaces';
import type { Placement, TracedShape, TraceOptions } from '@/engine/trace/trace';
import { createLayer, createPathObject } from './projectService';

export interface TraceSource {
  image: ImageData;
  place: Placement;
}

/** Pixels of a raster/reference layer, cropped to non-transparent content and scaled to at most maxDim. */
export function traceSource(layerId: Id, maxDim = 1200): TraceSource | null {
  const surface = peekSurface(layerId);
  if (!surface) return null;
  const { width: W, height: H } = surface;
  const full = surface.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (full[(y * W + x) * 4 + 3] > 8) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  // One pixel of margin so shapes touching the crop edge still close cleanly.
  x0 = Math.max(0, x0 - 1);
  y0 = Math.max(0, y0 - 1);
  x1 = Math.min(W - 1, x1 + 1);
  y1 = Math.min(H - 1, y1 + 1);
  const cw = x1 - x0 + 1;
  const ch = y1 - y0 + 1;
  const f = Math.min(1, maxDim / Math.max(cw, ch));
  const tw = Math.max(1, Math.round(cw * f));
  const th = Math.max(1, Math.round(ch * f));
  const c = document.createElement('canvas');
  c.width = tw;
  c.height = th;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(surface, x0, y0, cw, ch, 0, 0, tw, th);
  return { image: ctx.getImageData(0, 0, tw, th), place: { scale: cw / tw, offset: { x: x0, y: y0 } } };
}

let worker: Worker | null = null;
let pending: { resolve: (v: TracedShape[] | null) => void } | null = null;

/**
 * Traces in a worker. Starting a new trace while one is running cancels the old
 * one (its promise resolves to null), so live previews stay responsive.
 */
export function runTrace(src: TraceSource, options: TraceOptions, onProgress?: (f: number) => void): Promise<TracedShape[] | null> {
  if (pending) {
    worker?.terminate();
    worker = null;
    pending.resolve(null);
    pending = null;
  }
  const w = (worker ??= new Worker(new URL('../engine/trace/trace.worker.ts', import.meta.url), { type: 'module' }));
  return new Promise((resolve, reject) => {
    const job = { resolve };
    pending = job;
    const done = () => {
      if (pending === job) pending = null;
      w.onmessage = null;
      w.onerror = null;
    };
    w.onmessage = (e: MessageEvent<{ progress?: number; shapes?: TracedShape[]; error?: string }>) => {
      const m = e.data;
      if (m.shapes) {
        done();
        resolve(m.shapes);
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
    w.postMessage({ id: 0, image: { data: copy, width: src.image.width, height: src.image.height }, options, place: src.place }, [copy.buffer]);
  });
}

export type LineStyle = 'thin' | 'pencil' | 'sketch' | 'image';

export const LINE_STYLES: { value: LineStyle; label: string; title: string }[] = [
  { value: 'thin', label: 'Thin line', title: 'A fine, even 1 px line' },
  { value: 'pencil', label: 'Pencil', title: 'A light, slightly soft graphite-like line' },
  { value: 'sketch', label: 'Sketch pen', title: 'A bold, solid felt-tip line' },
  { value: 'image', label: 'Match image', title: 'Each line as thick as it is in the picture' },
];

export interface TraceOutput {
  colorMode: 'image' | 'single';
  color: string;
  strokeOnly: boolean;
  lineStyle: LineStyle;
}

/** Stroke width (document px) and opacity of a traced line in the chosen style. */
export function lineLook(style: LineStyle, s: TracedShape): { width: number; opacity: number } {
  switch (style) {
    case 'thin':
      return { width: 1, opacity: 1 };
    case 'pencil':
      return { width: 2, opacity: 0.78 };
    case 'sketch':
      return { width: 4.5, opacity: 1 };
    default:
      return { width: s.line ? Math.max(1, Math.round(s.line.width * 10) / 10) : 2, opacity: 1 };
  }
}

/** True when the shape is drawn as a line (single-line trace or outlines only). */
export const isLineShape = (s: TracedShape, out: TraceOutput) => !!s.line || out.strokeOnly;

/** Adds the traced shapes as editable paths on a new vector layer above the source (one undo step). */
export function addTracedShapes(sourceId: Id, shapes: TracedShape[], out: TraceOutput, hideSource: boolean, finish?: (d: ProjectDocument, layerId: Id) => ProjectDocument): Id | null {
  if (!shapes.length) return null;
  const doc = documentStore.getState().doc;
  const src = doc.layers[sourceId];
  const layer = createLayer(`Trace of ${src?.name ?? 'image'}`, 'vector');
  const objects: PathObject[] = shapes.map((s, i) => {
    const color = out.colorMode === 'image' ? s.color : out.color;
    const asLine = isLineShape(s, out);
    const look = lineLook(out.lineStyle, s);
    const o = createPathObject(
      { anchors: s.outer, closed: s.line ? s.line.closed : true, ...(s.holes.length ? { holes: s.holes } : {}) },
      layer.id,
      {
        fill: asLine ? { kind: 'none' } : { kind: 'solid', color },
        stroke: asLine
          ? { paint: { kind: 'solid', color, ...(look.opacity < 1 ? { opacity: look.opacity } : {}) }, width: look.width, cap: 'round', join: 'round', dash: null }
          : { paint: { kind: 'none' }, width: 1, cap: 'round', join: 'round', dash: null },
      },
      s.line ? `Line ${i + 1}` : `Traced ${i + 1}`,
    );
    return { ...o, fillRule: s.line ? 'nonzero' : 'evenodd' };
  });
  documentStore.getState().apply('Trace image', (d) => {
    let x = addLayer(d, layer, sourceId);
    for (const o of objects) x = addObject(x, o);
    if (hideSource && x.layers[sourceId]) x = { ...x, layers: { ...x.layers, [sourceId]: { ...x.layers[sourceId], visible: false } } };
    return finish ? finish(x, layer.id) : x;
  });
  selectionStore.getState().setActiveLayer(layer.id);
  return layer.id;
}
