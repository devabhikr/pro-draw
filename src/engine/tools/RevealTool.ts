/**
 * Reveal tool: brushes away a cover layer to uncover the artwork beneath, and
 * records every stroke (points, pressure, timing, brush) on the cover layer so
 * the reveal can be replayed as an animation. The artwork is never touched.
 */
import { layerLocked, layerShown } from '@/engine/document/groups';
import type { Id, Layer, ProjectDocument, RevealStroke } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { toolStore } from '@/stores/toolStore';
import { toast } from '@/stores/uiStore';
import { addLayer, updateLayer } from '../document/mutations';
import { createLayer } from '@/services/projectService';
import { getSurface, notifySurface } from '../raster/surfaces';
import { DEFAULT_REVEAL, fillCover, isRevealCover, revealBrushSettings, revealTotal } from '../animation/reveal';
import { stop } from '../animation/playback';
import { uid } from '@/utils/id';
import { makeStrokeTool } from './PaintTools';

/** Adds a new reveal cover at the top of the layer stack and makes it active. */
export function addRevealCover(color = DEFAULT_REVEAL.coverColor): Id {
  const d = documentStore.getState().doc;
  const n = d.layerOrder.filter((id) => isRevealCover(d.layers[id])).length;
  const layer: Layer = { ...createLayer(n ? `Reveal cover ${n + 1}` : 'Reveal cover', 'mask'), assetId: null, reveal: { ...DEFAULT_REVEAL, coverColor: color, strokes: [] } };
  fillCover(getSurface(layer.id, d.canvas.width, d.canvas.height), color);
  notifySurface(layer.id);
  documentStore.getState().apply('Add reveal cover', (x) => addLayer(x, layer));
  selectionStore.getState().setActiveLayer(layer.id);
  return layer.id;
}

/** The active reveal cover, else the topmost one, else a new cover. */
export function ensureRevealCover(create = true): Id | null {
  const d = documentStore.getState().doc;
  const active = d.layers[selectionStore.getState().activeLayerId];
  let target: Layer | undefined = isRevealCover(active) ? active : undefined;
  if (!target) {
    const id = [...d.layerOrder].reverse().find((lid) => isRevealCover(d.layers[lid]));
    target = id ? d.layers[id] : undefined;
  }
  if (!target) {
    if (!create) return null;
    const id = addRevealCover();
    toast('Added a white "Reveal cover" layer. Brush over it to reveal your artwork; every stroke is recorded for the animation.', 'info');
    return id;
  }
  if (layerLocked(d, target)) {
    toast(`Layer "${target.name}" is locked.`, 'warning');
    return null;
  }
  if (!layerShown(d, target)) {
    toast(`Layer "${target.name}" is hidden. Show it to record reveal strokes.`, 'warning');
    return null;
  }
  if (selectionStore.getState().activeLayerId !== target.id) selectionStore.getState().setActiveLayer(target.id);
  return target.id;
}

let strokeWallStart = 0;
let lastStrokeEnd = 0;

const r2 = (v: number) => Math.round(v * 100) / 100;

export const RevealTool = makeStrokeTool(
  {
    id: 'reveal',
    label: 'Reveal',
    hint: 'Brush over the reveal cover to uncover the artwork. Strokes are recorded and replayed on the timeline. [ and ] change the size.',
  },
  {
    label: 'Reveal stroke',
    erase: true,
    targetLayer: () => ensureRevealCover(true),
    settings: () => revealBrushSettings(toolStore.getState().revealBrush),
    sizeKey: () => ({ get: () => toolStore.getState().revealBrush.size, set: (size) => toolStore.getState().setRevealBrush({ size }) }),
    onStart: () => {
      // Recording always happens against the live (fully revealed so far) cover.
      stop();
      strokeWallStart = performance.now();
    },
    docChange: (s) => {
      const layer = documentStore.getState().doc.layers[s.layerId];
      if (!isRevealCover(layer) || !s.recorded.length) return undefined;
      const now = performance.now();
      const pauseBefore = lastStrokeEnd && layer.reveal.strokes.length ? Math.max(0, (strokeWallStart - lastStrokeEnd) / 1000) : 0;
      lastStrokeEnd = now;
      const points: number[] = [];
      for (const p of s.recorded) points.push(r2(p.x), r2(p.y), r2(p.pressure), Math.round(p.t));
      const stroke: RevealStroke = { id: uid('rs'), brush: { size: s.brush.size, hardness: s.brush.hardness, opacity: s.brush.opacity, flow: s.brush.flow, smoothing: s.brush.smoothing, spacing: s.brush.spacing, pressureSize: s.brush.pressureSize }, usePressure: s.opts.usePressure, points, pauseBefore: r2(pauseBefore) };
      return (d: ProjectDocument) => {
        const l = d.layers[s.layerId];
        if (!isRevealCover(l)) return d;
        const next = updateLayer(d, l.id, { reveal: { ...l.reveal, strokes: [...l.reveal.strokes, stroke] } });
        // Grow the timeline so the whole recorded reveal fits.
        const total = revealTotal(next.layers);
        return total + 0.5 > next.timeline.duration ? { ...next, timeline: { ...next.timeline, duration: Math.ceil(total + 1) } } : next;
      };
    },
  },
);
