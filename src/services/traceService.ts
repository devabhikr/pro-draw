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
import { colourName, type TracedLine } from '@/engine/trace/cartoon';
import { createLayer, createPathObject } from './projectService';

export interface TraceSource {
  image: ImageData;
  place: Placement;
}

export interface TraceResult {
  /** Filled shapes, bottom → top. */
  fills: TracedShape[];
  /** Centre-line strokes (cartoon mode only). */
  lines: TracedLine[];
  /** Colours mode found black outlines and traced them as one line each (the Cartoon way). */
  outlined?: boolean;
  /** Each line keeps its own thickness unless the person moves the slider (see CartoonResult). */
  mixedWidths?: boolean;
}

/**
 * Pixels of a raster/reference layer, cropped to the picture (transparent pixels and a plain
 * paper colour around it are left out, so the drawing gets all the tracing resolution) and
 * scaled to at most maxDim.
 */
export function traceSource(layerId: Id, maxDim = 1200): TraceSource | null {
  const surface = peekSurface(layerId);
  if (!surface) return null;
  const { width: W, height: H } = surface;
  const full = surface.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
  // Paper colour: the top-left pixel when it is opaque.
  const paper = full[3] > 250 ? [full[0], full[1], full[2]] : null;
  const isContent = (i: number) => full[i + 3] > 8 && (!paper || Math.abs(full[i] - paper[0]) + Math.abs(full[i + 1] - paper[1]) + Math.abs(full[i + 2] - paper[2]) > 40);
  let x0 = W;
  let y0 = H;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++)
      if (isContent((y * W + x) * 4)) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  // A small margin so shapes touching the crop edge still close cleanly.
  const margin = paper ? 4 : 1;
  x0 = Math.max(0, x0 - margin);
  y0 = Math.max(0, y0 - margin);
  x1 = Math.min(W - 1, x1 + margin);
  y1 = Math.min(H - 1, y1 + margin);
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
let pending: { resolve: (v: TraceResult | null) => void } | null = null;

/**
 * Traces in a worker. Starting a new trace while one is running cancels the old
 * one (its promise resolves to null), so live previews stay responsive.
 */
export function runTrace(src: TraceSource, options: TraceOptions, onProgress?: (f: number) => void): Promise<TraceResult | null> {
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
    w.onmessage = (e: MessageEvent<{ progress?: number; result?: TraceResult; error?: string }>) => {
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
    w.postMessage({ id: 0, image: { data: copy, width: src.image.width, height: src.image.height }, options, place: src.place }, [copy.buffer]);
  });
}

export interface TraceOutput {
  colorMode: 'image' | 'single';
  color: string;
  strokeOnly: boolean;
}

/** Adds the traced shapes as editable paths on a new vector layer above the source (one undo step). */
export function addTracedShapes(sourceId: Id, shapes: TracedShape[], out: TraceOutput, hideSource: boolean, finish?: (d: ProjectDocument, layerId: Id) => ProjectDocument): Id | null {
  if (!shapes.length) return null;
  const doc = documentStore.getState().doc;
  const src = doc.layers[sourceId];
  const layer = createLayer(`Trace of ${src?.name ?? 'image'}`, 'vector');
  const objects: PathObject[] = shapes.map((s, i) => {
    const color = out.colorMode === 'image' ? s.color : out.color;
    const o = createPathObject(
      { anchors: s.outer, closed: true, ...(s.holes.length ? { holes: s.holes } : {}) },
      layer.id,
      {
        fill: out.strokeOnly ? { kind: 'none' } : { kind: 'solid', color },
        stroke: out.strokeOnly ? { paint: { kind: 'solid', color }, width: 2, cap: 'round', join: 'round', dash: null } : { paint: { kind: 'none' }, width: 1, cap: 'round', join: 'round', dash: null },
      },
      `Traced ${i + 1}`,
    );
    return { ...o, fillRule: 'evenodd' };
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

export interface CartoonLayers {
  lines: Id | null;
  colours: Id | null;
}

/**
 * Adds a cartoon trace the way a person would build it: a "Colours" layer of
 * fill-only shapes and a "Lines" layer of open strokes above it (one undo step).
 * `finish` can add the draw & colour animation in the same step. `lineWidth` > 0 gives every
 * line that thickness (px); 0 keeps each line as thick as it is in the picture.
 */
export function addCartoonTrace(sourceId: Id, result: TraceResult, hideSource: boolean, finish?: (d: ProjectDocument, layers: CartoonLayers) => ProjectDocument, lineWidth = 0): CartoonLayers {
  const doc = documentStore.getState().doc;
  const src = doc.layers[sourceId];
  const base = src?.name ?? 'image';
  const colours = result.fills.length ? createLayer(`Colours – ${base}`, 'vector') : null;
  const lines = result.lines.length ? createLayer(`Lines – ${base}`, 'vector') : null;
  const NONE_STROKE = { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null };
  const count = new Map<string, number>();
  const fillObjs: PathObject[] = colours
    ? result.fills.map((s) => {
        const name = colourName(s.color);
        count.set(name, (count.get(name) ?? 0) + 1);
        const o = createPathObject({ anchors: s.outer, closed: true, ...(s.holes.length ? { holes: s.holes } : {}) }, colours.id, { fill: { kind: 'solid', color: s.color }, stroke: NONE_STROKE }, `${name} ${count.get(name)}`);
        return { ...o, fillRule: 'evenodd' };
      })
    : [];
  const lineObjs: PathObject[] = lines
    ? result.lines.map((l, i) =>
        createPathObject(
          { anchors: l.anchors, closed: l.closed },
          lines.id,
          { fill: { kind: 'none' }, stroke: { paint: { kind: 'solid', color: l.color }, width: lineWidth > 0 ? lineWidth : +l.width.toFixed(2), cap: 'round', join: 'round', dash: null } },
          `Line ${i + 1}`,
        ),
      )
    : [];
  const ids: CartoonLayers = { lines: lines?.id ?? null, colours: colours?.id ?? null };
  if (!colours && !lines) return ids;
  documentStore.getState().apply('Trace image', (d) => {
    let x = d;
    let above = sourceId;
    if (colours) {
      x = addLayer(x, colours, above);
      above = colours.id;
      for (const o of fillObjs) x = addObject(x, o);
    }
    if (lines) {
      x = addLayer(x, lines, above);
      for (const o of lineObjs) x = addObject(x, o);
    }
    if (hideSource && x.layers[sourceId]) x = { ...x, layers: { ...x.layers, [sourceId]: { ...x.layers[sourceId], visible: false } } };
    return finish ? finish(x, ids) : x;
  });
  selectionStore.getState().setActiveLayer(ids.lines ?? ids.colours!);
  return ids;
}
