/** Shape, Fill, Gradient, Eyedropper, Hand tools, plus clearly-marked placeholders for later phases. */
import type { Paint, Vec2 } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { colorOfPaint, toolStore } from '@/stores/toolStore';
import { viewStore } from '@/stores/viewStore';
import { toast, uiStore } from '@/stores/uiStore';
import { buildShape } from '../paths/primitives';
import { geometryBounds } from '../paths/pathOps';
import { addObject, updateObject } from '../document/mutations';
import { hitTestDocument, hitTestObject, nearlyClosed, normalizeRect, toLocal } from '../selection/geometry';
import { layerLocked, layerShown } from '../document/groups';
import { createPathObject } from '@/services/projectService';
import { screenTol, snap, writableLayerId } from './helpers';
import type { Tool, ToolPointer } from './types';
import type { Rect } from '../bezier/cubic';
import { snapAngle, sub } from '../math/vec';
import { rasterBucketFill, sampleCompositeColor } from './PaintTools';

// ---------------------------------------------------------------------------
// Shape tool
// ---------------------------------------------------------------------------

let shapeStart: Vec2 | null = null;

function shapeRect(start: Vec2, p: ToolPointer): Rect {
  const kind = toolStore.getState().shape.kind;
  let end = snap(p.doc);
  if (kind === 'line') {
    if (p.shift) end = { x: start.x + snapAngle(sub(end, start), 45).x, y: start.y + snapAngle(sub(end, start), 45).y };
    return { minX: start.x, minY: start.y, maxX: end.x, maxY: end.y }; // signed for lines
  }
  let dx = end.x - start.x;
  let dy = end.y - start.y;
  if (p.shift) {
    const m = Math.max(Math.abs(dx), Math.abs(dy));
    dx = Math.sign(dx || 1) * m;
    dy = Math.sign(dy || 1) * m;
  }
  if (p.alt) return normalizeRect({ x: start.x - dx, y: start.y - dy }, { x: start.x + dx, y: start.y + dy });
  return normalizeRect(start, { x: start.x + dx, y: start.y + dy });
}

export const ShapeTool: Tool = {
  id: 'shape',
  label: 'Shape',
  hint: 'Drag to draw. Shift = proportional, Alt = from centre. Click for a default size. Pick the shape type in the tool options bar.',
  cursor: 'crosshair',
  onDown(p) {
    if (p.button !== 0) return;
    shapeStart = snap(p.doc);
  },
  onMove(p, dragging) {
    if (!dragging || !shapeStart) return;
    const s = toolStore.getState();
    s.setInteraction({ shapePreview: { kind: s.shape.kind, rect: shapeRect(shapeStart, p), rotation: 0 } });
  },
  onUp(p) {
    if (!shapeStart) return;
    const start = shapeStart;
    shapeStart = null;
    const s = toolStore.getState();
    s.setInteraction({ shapePreview: null });
    let r = shapeRect(start, p);
    const w = r.maxX - r.minX;
    const h = r.maxY - r.minY;
    const tiny = Math.hypot(w, h) < screenTol(4);
    if (tiny) {
      const size = 120;
      r = s.shape.kind === 'line' ? { minX: start.x - size / 2, minY: start.y, maxX: start.x + size / 2, maxY: start.y } : { minX: start.x - size / 2, minY: start.y - size / 2, maxX: start.x + size / 2, maxY: start.y + size / 2 };
    }
    const layerId = writableLayerId();
    if (!layerId) return;
    const kind = s.shape.kind;
    const geom = buildShape(kind, r.maxX - r.minX, r.maxY - r.minY, s.shape);
    const center = { x: (r.minX + r.maxX) / 2, y: (r.minY + r.maxY) / 2 };
    const name = kind.charAt(0).toUpperCase() + kind.slice(1);
    const obj = createPathObject(geom, layerId, { fill: s.fill, stroke: s.stroke }, name, false, { x: center.x, y: center.y });
    documentStore.getState().apply(`Draw ${kind}`, (d) => addObject(d, obj));
    selectionStore.getState().setObjects([obj.id]);
  },
};

// ---------------------------------------------------------------------------
// Fill tool (vector): fills exactly the clicked shape — never its neighbours.
// ---------------------------------------------------------------------------

/**
 * Topmost shape under the point that can hold a colour. Shapes that already
 * have a fill (even white, like the colour shapes of a traced picture) win over
 * outline-only lines on top of them, so a tap inside an outline colours the
 * shape under the lines. Closed outlines with no fill are used only when no
 * filled shape is there (e.g. a shape drawn with the pen and no fill).
 */
export function hitFillable(p: Vec2): { shape: ReturnType<typeof hitTestDocument>; lockedOnly: boolean } {
  const doc = documentStore.getState().doc;
  const opts = { tolerance: screenTol(3), interiorOfClosed: true, nearlyClosed: true };
  let lockedOnly = false;
  for (const wantFilled of [true, false]) {
    for (let li = doc.layerOrder.length - 1; li >= 0; li--) {
      const layer = doc.layers[doc.layerOrder[li]];
      if (!layer || !layerShown(doc, layer)) continue;
      const locked = layerLocked(doc, layer);
      for (let oi = layer.objectIds.length - 1; oi >= 0; oi--) {
        const o = doc.objects[layer.objectIds[oi]];
        if (!o || (o.fill.kind !== 'none') !== wantFilled || (!wantFilled && !o.geometry.closed && !nearlyClosed(o.geometry))) continue;
        if (!hitTestObject(o, p, opts)) continue;
        if (locked || o.locked) {
          lockedOnly = true;
          continue;
        }
        return { shape: o, lockedOnly: false };
      }
    }
  }
  return { shape: null, lockedOnly };
}

export const FillTool: Tool = {
  id: 'fill',
  label: 'Fill (tap to colour)',
  hint: 'Pick a colour and a finish (crayon, chalk, dots…) above, then tap a shape to colour it. Tap outside the picture to colour the background. Alt = stroke colour. Painting layer: paint bucket.',
  cursor: 'cell',
  onDown(p) {
    if (p.button !== 0) return;
    const doc = documentStore.getState().doc;
    const t = toolStore.getState();
    // On a painting layer the Fill tool is a boundary-aware paint bucket.
    if (doc.layers[selectionStore.getState().activeLayerId]?.type === 'raster') {
      void rasterBucketFill(p.doc);
      return;
    }
    if (p.alt) {
      const hit = hitTestDocument(doc, p.doc, { tolerance: screenTol(3), interiorOfClosed: true });
      if (hit) {
        const color = colorOfPaint(t.fill, '#000000');
        documentStore.getState().apply('Stroke colour', (d) => updateObject(d, hit.id, (o) => ({ ...o, stroke: { ...o.stroke, paint: { kind: 'solid', color } } })));
      }
      return;
    }
    const { shape: hit, lockedOnly } = hitFillable(p.doc);
    if (hit) {
      const fill: Paint = t.fill.kind === 'none' ? { kind: 'solid', color: t.secondaryColor } : t.fill;
      // A line whose ends meet becomes a closed shape, so its inside takes the colour.
      documentStore.getState().apply('Fill shape', (d) =>
        updateObject(d, hit.id, (o) => ({ ...o, fill, geometry: nearlyClosed(o.geometry) ? { ...o.geometry, closed: true } : o.geometry })),
      );
      selectionStore.getState().setObjects([hit.id]);
      return;
    }
    if (lockedOnly) {
      toast('That shape is on a locked layer. Unlock it in Layers to colour it.', 'warning');
      return;
    }
    const line = hitTestDocument(doc, p.doc, { tolerance: screenTol(3) });
    if (line && !line.geometry.closed) {
      toast('This is an open line, so it has no inside to colour. Tap inside a closed shape.', 'warning');
      return;
    }
    const { width, height } = doc.canvas;
    if (p.doc.x >= 0 && p.doc.y >= 0 && p.doc.x <= width && p.doc.y <= height) {
      const color = colorOfPaint(t.fill, '#ffffff');
      documentStore.getState().apply('Background colour', (d) => ({ ...d, canvas: { ...d.canvas, background: color, transparent: false } }));
    }
  },
};

// ---------------------------------------------------------------------------
// Gradient tool
// ---------------------------------------------------------------------------

let gradient: { id: string; start: Vec2; base: ReturnType<typeof documentStore.getState>['doc'] } | null = null;

function gradientPaint(objId: string, start: Vec2, end: Vec2, radial: boolean, existing: Paint): Paint {
  const o = documentStore.getState().doc.objects[objId];
  const b = geometryBounds(o.geometry);
  const w = b.maxX - b.minX || 1;
  const h = b.maxY - b.minY || 1;
  const n = (p: Vec2) => {
    const l = toLocal(o, p);
    return { x: (l.x - b.minX) / w, y: (l.y - b.minY) / h };
  };
  const a = n(start);
  const c = n(end);
  const t = toolStore.getState();
  const stops =
    existing.kind === 'linear' || existing.kind === 'radial'
      ? existing.stops
      : [
          { offset: 0, color: colorOfPaint(t.fill, '#ffffff'), opacity: 1 },
          { offset: 1, color: t.secondaryColor, opacity: 1 },
        ];
  if (radial) return { kind: 'radial', stops, cx: a.x, cy: a.y, r: Math.max(0.01, Math.hypot(c.x - a.x, c.y - a.y)) };
  return { kind: 'linear', stops, x1: a.x, y1: a.y, x2: c.x, y2: c.y };
}

export const GradientTool: Tool = {
  id: 'gradient',
  label: 'Gradient',
  hint: 'Drag across a shape to apply a linear gradient (fill → secondary colour). Alt-drag for radial. Edit stops in the Fill panel.',
  cursor: 'crosshair',
  onDown(p) {
    if (p.button !== 0) return;
    const sel = selectionStore.getState();
    const doc = documentStore.getState().doc;
    const hit = hitTestDocument(doc, p.doc, { tolerance: screenTol(3), interiorOfClosed: true });
    const target = hit ?? (sel.objectIds.length === 1 ? doc.objects[sel.objectIds[0]] : null);
    if (!target) {
      toast('Start the gradient drag on a shape.', 'info');
      return;
    }
    if (!hit || hit.id !== target.id) sel.setObjects([target.id]);
    else sel.setObjects([hit.id]);
    gradient = { id: target.id, start: p.doc, base: doc };
    documentStore.getState().begin();
  },
  onMove(p, dragging) {
    if (!dragging || !gradient) return;
    const g = gradient;
    let end = p.doc;
    if (p.shift) end = { x: g.start.x + snapAngle(sub(end, g.start), 45).x, y: g.start.y + snapAngle(sub(end, g.start), 45).y };
    toolStore.getState().setInteraction({ gradientLine: { from: g.start, to: end } });
    const existing = g.base.objects[g.id].fill;
    const paint = gradientPaint(g.id, g.start, end, p.alt, existing);
    documentStore.getState().preview(() => updateObject(g.base, g.id, (o) => ({ ...o, fill: paint })));
  },
  onUp() {
    if (!gradient) return;
    gradient = null;
    toolStore.getState().setInteraction({ gradientLine: null });
    documentStore.getState().commit('Gradient fill');
  },
};

// ---------------------------------------------------------------------------
// Eyedropper
// ---------------------------------------------------------------------------

export const EyedropperTool: Tool = {
  id: 'eyedropper',
  label: 'Eyedropper',
  hint: 'Click a shape to pick its fill and stroke as the current style. Alt-click picks only the fill colour.',
  cursor: 'copy',
  onDown(p) {
    if (p.button !== 0) return;
    const doc = documentStore.getState().doc;
    const hit = hitTestDocument(doc, p.doc, { tolerance: screenTol(3), interiorOfClosed: true });
    if (!hit) {
      // Sample the flattened artwork (painted pixels, background).
      void sampleCompositeColor(p.doc).then((c) => {
        if (c) {
          toolStore.setState({ fill: { kind: 'solid', color: c } });
          toast(`Picked ${c}`, 'info');
        }
      });
      return;
    }
    if (p.alt) toolStore.setState({ fill: hit.fill });
    else toolStore.setState({ fill: hit.fill, stroke: hit.stroke });
    toast('Picked style from shape', 'info');
  },
};

// ---------------------------------------------------------------------------
// Hand
// ---------------------------------------------------------------------------

let handLast: Vec2 | null = null;

export const HandTool: Tool = {
  id: 'hand',
  label: 'Hand',
  hint: 'Drag to pan. Hold Space with any tool to pan temporarily. Scroll to pan, Ctrl+scroll to zoom.',
  cursor: () => (handLast ? 'grabbing' : 'grab'),
  onDown(p) {
    handLast = p.screen;
  },
  onMove(p, dragging) {
    if (!dragging || !handLast) return;
    viewStore.getState().panBy(p.screen.x - handLast.x, p.screen.y - handLast.y);
    handLast = p.screen;
  },
  onUp() {
    handLast = null;
  },
};

/** Text tool: click to place text. Letters become editable vector shapes (outlines), so they can be recoloured, reshaped and animated. */
export const TextTool: Tool = {
  id: 'text',
  label: 'Text',
  hint: 'Click where the text should start. Letters become editable shapes you can colour, reshape and animate.',
  cursor: 'text',
  onDown(p) {
    if (p.button !== 0) return;
    uiStore.setState({ textAt: { ...p.doc } });
    uiStore.getState().openDialog('text');
  },
};
