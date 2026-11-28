/**
 * Raster painting tools: Pencil, Brush (brush / soft / marker / airbrush presets),
 * Eraser and the raster paint bucket. They paint on the active painting layer,
 * creating one above the current layer when needed, so vector shapes are never
 * flattened.
 */
import { layerLocked, layerShown } from '@/engine/document/groups';
import type { ProjectDocument, Vec2 } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { colorOfPaint, toolStore } from '@/stores/toolStore';
import { toast } from '@/stores/uiStore';
import { addLayer } from '../document/mutations';
import { createLayer } from '@/services/projectService';
import { getSurface, ctxOf, notifySurface } from '../raster/surfaces';
import { Stroke, beginSurfaceEdit, hexToRgb, type BrushSettings, type StrokePoint } from '../brushes/brushEngine';
import { floodFillMask, maskToImageData } from '../raster/floodFill';
import { renderComposite } from '../rendering/composite';
import type { Tool, ToolPointer } from './types';

/** Active raster layer, or a new painting layer above the active layer. */
export function ensurePaintLayer(create = true): string | null {
  const doc = documentStore.getState().doc;
  const sel = selectionStore.getState();
  const active = doc.layers[sel.activeLayerId];
  if (active && active.type === 'raster') {
    if (layerLocked(doc, active)) {
      toast(`Layer "${active.name}" is locked.`, 'warning');
      return null;
    }
    if (!layerShown(doc, active)) {
      toast(`Layer "${active.name}" is hidden. Show it to paint on it.`, 'warning');
      return null;
    }
    return active.id;
  }
  if (!create) return null;
  const n = doc.layerOrder.filter((id) => doc.layers[id].type === 'raster').length + 1;
  const layer = { ...createLayer(`Paint ${n}`, 'raster'), assetId: null };
  documentStore.getState().apply('Add painting layer', (d) => addLayer(d, layer, sel.activeLayerId));
  selectionStore.getState().setActiveLayer(layer.id);
  toast(`Created painting layer "${layer.name}"`, 'info');
  return layer.id;
}

export function currentPaintColor(): string {
  return colorOfPaint(toolStore.getState().fill, '#000000');
}

let stroke: Stroke | null = null;
let strokeLabel = '';
let strokeStart = 0;

const pointOf = (p: ToolPointer): StrokePoint => ({ x: p.doc.x, y: p.doc.y, pressure: p.pressure, t: performance.now() - strokeStart });

export interface StrokeHooks {
  /** Override the target layer (reveal masks). */
  targetLayer?: () => string | null;
  erase?: boolean;
  label: string;
  settings: () => BrushSettings;
  onEnd?: (s: Stroke) => void;
  /** Document change recorded in the same undo step as the stroke's pixels. */
  docChange?: (s: Stroke) => ((d: ProjectDocument) => ProjectDocument) | undefined;
  /** Called before a stroke starts (e.g. to stop playback). */
  onStart?: () => void;
  /** Brush tool id whose size [ and ] change. */
  sizeKey?: () => { get(): number; set(size: number): void } | null;
}

/** Shared pointer handling for every brush-like tool. */
export function makeStrokeTool(base: Omit<Tool, 'onDown' | 'onMove' | 'onUp' | 'cursor'>, hooks: StrokeHooks): Tool {
  return {
    ...base,
    cursor: 'none',
    onDown(p) {
      if (p.button !== 0) return;
      const layerId = hooks.targetLayer ? hooks.targetLayer() : ensurePaintLayer();
      if (!layerId) return;
      hooks.onStart?.();
      const { width, height } = documentStore.getState().doc.canvas;
      const surface = getSurface(layerId, width, height);
      const settings = hooks.settings();
      strokeStart = performance.now();
      strokeLabel = hooks.label;
      stroke = new Stroke(surface, layerId, settings, { erase: !!hooks.erase, usePressure: p.pointerType === 'pen' });
      if (stroke.previewCanvas) toolStore.getState().setInteraction({ strokePreview: { layerId, canvas: stroke.previewCanvas, opacity: settings.opacity } });
      stroke.add(pointOf(p));
      notifySurface(layerId);
    },
    onMove(p, dragging) {
      toolStore.getState().setInteraction({ brushCursor: p.doc });
      if (!dragging || !stroke) return;
      for (const c of p.coalesced ?? [p]) stroke.add({ x: c.doc.x, y: c.doc.y, pressure: c.pressure, t: performance.now() - strokeStart });
    },
    onUp() {
      const s = stroke;
      stroke = null;
      if (!s) return;
      const patch = s.end();
      toolStore.getState().setInteraction({ strokePreview: null });
      notifySurface(s.layerId);
      const fn = hooks.docChange?.(s);
      if (patch || fn) documentStore.getState().pushRaster(strokeLabel, patch ? [patch] : [], fn);
      hooks.onEnd?.(s);
    },
    onDeactivate() {
      if (stroke) {
        stroke.cancel();
        notifySurface(stroke.layerId);
        stroke = null;
      }
      toolStore.getState().setInteraction({ brushCursor: null, strokePreview: null });
    },
    onKeyDown(e) {
      // [ and ] resize the brush, like most painting apps.
      if ((e.key === '[' || e.key === ']') && !e.ctrlKey && !e.metaKey) {
        const id = base.id as 'pencil' | 'brush' | 'eraser';
        const sz = hooks.sizeKey ? hooks.sizeKey() : toolStore.getState().brushes[id] ? { get: () => toolStore.getState().brushes[id].size, set: (size: number) => toolStore.getState().setBrush(id, { size }) } : null;
        if (!sz) return false;
        sz.set(Math.max(1, Math.min(500, Math.round(sz.get() * (e.key === ']' ? 1.15 : 1 / 1.15)))));
        return true;
      }
      return false;
    },
  };
}

const settingsFor = (id: 'pencil' | 'brush' | 'eraser') => (): BrushSettings => ({ ...toolStore.getState().brushes[id], color: currentPaintColor() });

export const PencilTool = makeStrokeTool(
  { id: 'pencil', label: 'Pencil', hint: 'Paint thin, crisp lines on a painting layer. [ and ] change the size. Pen pressure is used when available.' },
  { label: 'Pencil stroke', settings: settingsFor('pencil') },
);

export const BrushTool = makeStrokeTool(
  { id: 'brush', label: 'Brush', hint: 'Paint with brush, soft, marker or airbrush presets on a painting layer. [ and ] change the size.' },
  { label: 'Brush stroke', settings: settingsFor('brush') },
);

export const EraserTool = makeStrokeTool(
  { id: 'eraser', label: 'Eraser', hint: 'Erase pixels on the active painting layer. Vector shapes are never erased; select a painting layer first.' },
  {
    label: 'Erase',
    erase: true,
    settings: settingsFor('eraser'),
    targetLayer: () => {
      const id = ensurePaintLayer(false);
      if (!id) toast('The eraser works on painting layers. Select one in the Layers panel (vector shapes can be deleted instead).', 'info');
      return id;
    },
  },
);

// ---------------------------------------------------------------- paint bucket on raster layers

let filling = false;

/** Flood-fills the active painting layer at p, bounded by lines on all visible layers (or this layer only). */
export async function rasterBucketFill(p: Vec2): Promise<void> {
  if (filling) return;
  const layerId = ensurePaintLayer(false);
  if (!layerId) return;
  const doc = documentStore.getState().doc;
  const { width, height } = doc.canvas;
  if (p.x < 0 || p.y < 0 || p.x >= width || p.y >= height) return;
  const { tolerance, sampleAll, gap } = toolStore.getState().bucket;
  filling = true;
  try {
    const surface = getSurface(layerId, width, height);
    let sample: ImageData;
    if (sampleAll) {
      // Sample everything visible, with a transparent background so the canvas colour doesn't block the fill.
      const comp = await renderComposite(doc, { transparent: true });
      sample = comp.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, width, height);
    } else {
      sample = ctxOf(surface).getImageData(0, 0, width, height);
    }
    const res = floodFillMask(sample, p.x, p.y, tolerance, gap);
    if (!res) return;
    const rgb = hexToRgb(currentPaintColor()).split(',').map(Number) as [number, number, number];
    const img = maskToImageData(res, width, rgb);
    const finish = beginSurfaceEdit(surface, layerId);
    const tmp = document.createElement('canvas');
    tmp.width = img.w;
    tmp.height = img.h;
    tmp.getContext('2d')!.putImageData(new ImageData(img.data, img.w, img.h), 0, 0);
    ctxOf(surface).drawImage(tmp, img.x, img.y);
    const patch = finish({ x: img.x, y: img.y, w: img.w, h: img.h });
    notifySurface(layerId);
    if (patch) documentStore.getState().pushRaster('Paint bucket', [patch]);
    if (res.touchesEdge && res.count > width * height * 0.5) toast('The fill reached the canvas edge. If colour leaked through a gap in the outline, undo and close the gap.', 'warning');
  } finally {
    filling = false;
  }
}

/** Reads the flattened colour at p (eyedropper on painted areas). */
export async function sampleCompositeColor(p: Vec2): Promise<string | null> {
  const doc = documentStore.getState().doc;
  if (p.x < 0 || p.y < 0 || p.x >= doc.canvas.width || p.y >= doc.canvas.height) return null;
  const comp = await renderComposite(doc);
  const d = comp.getContext('2d', { willReadFrequently: true })!.getImageData(Math.floor(p.x), Math.floor(p.y), 1, 1).data;
  if (d[3] === 0) return null;
  return `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}
