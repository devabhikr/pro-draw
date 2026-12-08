/**
 * Steps tool commands: draw a picture by hand over a sketch, one line (step) at
 * a time, then tap the parts to colour them in the order you want. Playback
 * draws the steps in that order with the hand and marker, then paints the
 * parts in the tapped order with the brush, never over the lines.
 *
 * Two layers hold the work: "Steps – lines" (the hand-drawn lines, drawn first)
 * above "Steps – colours" (one fill-only shape per tapped part, coloured after).
 */
import type { Id, Paint, PathObject, ProjectDocument, Vec2 } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { colorOfPaint, toolStore } from '@/stores/toolStore';
import { toast } from '@/stores/uiStore';
import { addLayer, addObject, moveLayer, updateLayer, updateObject } from '@/engine/document/mutations';
import { createLayer, createPathObject } from '@/services/projectService';
import { importImageFile } from '@/services/importService';
import { editPicture } from '@/engine/tools/PictureTool';
import { DEFAULT_DRAW_ANIM, hasDrawAnim, objectRings } from '@/engine/animation/drawAnim';
import { pause, play, seek } from '@/engine/animation/playback';
import { animationStore } from '@/stores/animationStore';
import { fromTransform } from '@/engine/math/matrix';
import { toSvgPathData } from '@/engine/paths/pathOps';
import { hitTestObject, worldBounds } from '@/engine/selection/geometry';
import { colourName } from '@/engine/trace/cartoon';
import { regionAt, regionToShape, strokeToGeometry } from '@/engine/steps/handSteps';
import { BASE_DRAW, coloursAnim, linesAnim } from '@/engine/steps/stepsAnim';
import { inkMask, mergeInk, snapToInk, straighten, type InkMask } from '@/engine/steps/snapLine';
import { peekSurface } from '@/engine/raster/surfaces';
import { animationTotal, flushLiveEdit, growTimeline, liveEdit } from './commands';

const doc = () => documentStore.getState().doc;
const apply = (label: string, fn: (d: ProjectDocument) => ProjectDocument) => documentStore.getState().apply(label, fn);

const NO_STROKE = { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null };

/** The Steps layers of a document (the top-most ones when there are several). */
export function stepLayers(d: ProjectDocument): { lines: Id | null; colours: Id | null } {
  let lines: Id | null = null;
  let colours: Id | null = null;
  for (const id of d.layerOrder) {
    const l = d.layers[id];
    if (l?.steps === 'lines') lines = id;
    if (l?.steps === 'colours') colours = id;
  }
  return { lines, colours };
}

/** Speed of the Steps animation (1 = normal), read from the lines layer. */
export function stepsSpeed(d: ProjectDocument): number {
  const { lines } = stepLayers(d);
  const l = lines ? d.layers[lines] : undefined;
  return hasDrawAnim(l) ? Math.round((l.drawAnim.drawSpeed / BASE_DRAW) * 100) / 100 : 1;
}

/** Document with both Steps layers (made on the first step, on top of everything). */
function withStepLayers(d: ProjectDocument): { d: ProjectDocument; lines: Id; colours: Id } {
  let { lines, colours } = stepLayers(d);
  let x = d;
  const speed = stepsSpeed(d);
  if (!colours) {
    const top = x.layerOrder[x.layerOrder.length - 1];
    const l = { ...createLayer('Steps – colours', 'vector'), steps: 'colours' as const };
    // Under the lines layer when it already exists, else on top.
    x = addLayer(x, l, lines ? x.layerOrder[x.layerOrder.indexOf(lines) - 1] ?? undefined : top);
    if (lines && x.layerOrder.indexOf(l.id) > x.layerOrder.indexOf(lines)) x = moveLayer(x, l.id, x.layerOrder.indexOf(lines));
    colours = l.id;
  }
  if (!lines) {
    const l = { ...createLayer('Steps – lines', 'vector'), steps: 'lines' as const };
    x = addLayer(x, l, x.layerOrder[x.layerOrder.length - 1]);
    lines = l.id;
  }
  if (!hasDrawAnim(x.layers[lines])) x = updateLayer(x, lines, { drawAnim: { ...DEFAULT_DRAW_ANIM, order: [], orderPreset: 'custom', ...linesAnim(speed) } });
  const c = x.layers[colours];
  if (!hasDrawAnim(c)) x = updateLayer(x, colours, { drawAnim: { ...DEFAULT_DRAW_ANIM, order: [], orderPreset: 'custom', ...coloursAnim(speed, lines) } });
  else if (c.drawAnim.startAfter !== lines) x = updateLayer(x, colours, { drawAnim: { ...c.drawAnim, startAfter: lines } });
  return { d: x, lines, colours };
}

/** Adds a shape to a Steps layer as its last step. */
function appendStep(d: ProjectDocument, layerId: Id, o: PathObject): ProjectDocument {
  let x = addObject(d, o);
  const l = x.layers[layerId];
  if (hasDrawAnim(l)) x = updateLayer(x, layerId, { drawAnim: { ...l.drawAnim, order: [...l.drawAnim.order.filter((id) => x.objects[id]), o.id], orderPreset: 'custom' } });
  return growTimeline(x);
}

/** Back to the editing view (the start of the timeline), so new lines show while drawing. */
export function stopPlayback() {
  const a = animationStore.getState();
  if (a.playing) pause();
  if (a.time > 0) seek(0);
}

/** Points along the lines already drawn (for joining new line ends onto them). */
function linePoints(d: ProjectDocument, linesId: Id | null): Vec2[] {
  const l = linesId ? d.layers[linesId] : undefined;
  if (!l) return [];
  const out: Vec2[] = [];
  for (const id of l.objectIds) {
    const o = d.objects[id];
    if (!o || !o.visible) continue;
    for (const r of objectRings(o)) out.push(...r.pts);
  }
  return out;
}

/** The dark lines of the sketch and of shown pictures, in document pixels (null when there is no picture). */
export function pictureInk(d: ProjectDocument): InkMask | null {
  let ink: InkMask | null = null;
  for (const id of d.layerOrder) {
    const l = d.layers[id];
    if (!l || (l.type !== 'reference' && l.type !== 'raster')) continue;
    if (!l.guide && !l.visible) continue;
    const c = peekSurface(id);
    if (!c || !c.width || !c.height) continue;
    const data = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
    const m = inkMask(data, c.width, c.height);
    ink = ink && (ink.W !== m.W || ink.H !== m.H) ? ink : mergeInk(ink, m);
  }
  return ink;
}

/**
 * Smart hand tracing: the hand line snaps onto the picture's line under it, and an
 * almost straight line becomes straight. Off with the "Snap" switch.
 */
export function smartLine(d: ProjectDocument, points: Vec2[], zoom: number): Vec2[] {
  if (toolStore.getState().steps.snap === false || points.length < 3) return points;
  let pts = points;
  const ink = pictureInk(d);
  if (ink) {
    const r = snapToInk(points, ink, Math.max(6, 22 / zoom));
    if (r.snapped) pts = r.points;
  }
  return straighten(pts, Math.max(1.5, 5 / zoom)) ?? pts;
}

/**
 * Saves a hand-drawn line as the next step. `zoom` turns finger distances into
 * document distances (closing a shape and joining onto lines feel the same at any zoom).
 */
export function addStepLine(points: Vec2[], zoom: number): Id | null {
  const d0 = doc();
  const { lines: existing } = stepLayers(d0);
  points = smartLine(d0, points, zoom);
  const geom = strokeToGeometry(points, { closeDistance: 20 / zoom, snapDistance: 14 / zoom, snapPoints: linePoints(d0, existing) });
  if (!geom) return null;
  const s = toolStore.getState().steps;
  let made: Id | null = null;
  apply('Draw step', (d) => {
    const { d: x, lines } = withStepLayers(d);
    const n = (x.layers[lines].objectIds.length ?? 0) + 1;
    const o = createPathObject(geom, lines, { fill: { kind: 'none' }, stroke: { paint: { kind: 'solid', color: s.lineColor }, width: s.lineWidth, cap: 'round', join: 'round', dash: null } }, `Step ${n}`);
    made = o.id;
    return appendStep(x, lines, { ...o, fill: { kind: 'none' } });
  });
  const { lines } = stepLayers(doc());
  if (lines) selectionStore.getState().setActiveLayer(lines);
  return made;
}

/** Lines as a wall mask at a working resolution (1 = a line is there). */
function wallMask(d: ProjectDocument, linesId: Id): { walls: Uint8Array; W: number; H: number; scale: number; grow: number } {
  const { width, height } = d.canvas;
  const scale = Math.min(1, 1400 / Math.max(width, height));
  const W = Math.max(1, Math.ceil(width * scale));
  const H = Math.max(1, Math.ceil(height * scale));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#000';
  const widths: number[] = [];
  for (const id of d.layers[linesId].objectIds) {
    const o = d.objects[id];
    if (!o || !o.visible || o.stroke.paint.kind === 'none') continue;
    const m = fromTransform(o.transform);
    const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    ctx.setTransform(m[0] * scale, m[1] * scale, m[2] * scale, m[3] * scale, m[4] * scale, m[5] * scale);
    // At least 2 working pixels, so a thin line still closes a part.
    ctx.lineWidth = Math.max(o.stroke.width, 2 / (scale * k));
    widths.push(o.stroke.width * k);
    ctx.stroke(new Path2D(toSvgPathData(o.geometry)));
  }
  const data = ctx.getImageData(0, 0, W, H).data;
  const walls = new Uint8Array(W * H);
  for (let i = 0; i < walls.length; i++) walls[i] = data[i * 4 + 3] > 60 ? 1 : 0;
  widths.sort((a, b) => a - b);
  const mid = widths[Math.floor(widths.length / 2)] ?? 4;
  return { walls, W, H, scale, grow: Math.max(1, Math.ceil((mid * scale) / 2)) };
}

/** The paint to colour with: the colour (and finish) picked in the options bar. */
function pickedPaint(): Paint {
  const t = toolStore.getState();
  return t.fill.kind === 'none' ? { kind: 'solid', color: t.secondaryColor } : t.fill;
}

/**
 * Colours the part of the picture where the user tapped. The part is the area
 * the lines close in; it becomes the next colour step. Tapping a part that is
 * already coloured changes its colour and keeps its place in the order.
 */
export function colourPartAt(p: Vec2): 'new' | 'recolour' | null {
  const d0 = doc();
  const { lines } = stepLayers(d0);
  if (!lines || !d0.layers[lines].objectIds.length) {
    toast('Draw the lines first (1 Draw), then tap the parts to colour them.', 'info');
    return null;
  }
  const { walls, W, H, scale, grow } = wallMask(d0, lines);
  const region = regionAt(walls, W, H, p.x * scale, p.y * scale, grow);
  if (!region) {
    toast('That is on a line. Tap inside a part to colour it.', 'info');
    return null;
  }
  const shape = regionToShape(region.mask, W, H, 1 / scale);
  if (!shape) {
    toast('That part is too small to colour. Zoom in and tap again.', 'info');
    return null;
  }
  const paint = pickedPaint();
  const geometry = { anchors: shape.outer, closed: true, ...(shape.holes.length ? { holes: shape.holes } : {}) };
  // Same part already coloured? (Its outline matches the new one.) Then only change the colour.
  const { colours } = stepLayers(d0);
  const probe = createPathObject(geometry, colours ?? lines, { fill: paint, stroke: NO_STROKE }, 'probe');
  const nb = worldBounds(probe);
  const tol = Math.max(6, 0.04 * Math.max(nb.maxX - nb.minX, nb.maxY - nb.minY));
  const ids = colours ? d0.layers[colours].objectIds : [];
  for (let i = ids.length - 1; i >= 0; i--) {
    const o = d0.objects[ids[i]];
    if (!o || !o.visible || !hitTestObject(o, p, { tolerance: 0 })) continue;
    const b = worldBounds(o);
    if (Math.abs(b.minX - nb.minX) <= tol && Math.abs(b.minY - nb.minY) <= tol && Math.abs(b.maxX - nb.maxX) <= tol && Math.abs(b.maxY - nb.maxY) <= tol) {
      const n = ids.indexOf(o.id) + 1;
      apply('Change colour', (d) => updateObject(d, o.id, (x) => ({ ...x, fill: paint, name: `${colourName(colorOfPaint(paint, '#888888'))} ${n}` })));
      return 'recolour';
    }
  }
  apply('Colour part', (d) => {
    const { d: x, colours: cid } = withStepLayers(d);
    const count = x.layers[cid].objectIds.length + 1;
    const o = createPathObject(geometry, cid, { fill: paint, stroke: NO_STROKE }, `${colourName(colorOfPaint(paint, '#888888'))} ${count}`);
    return appendStep(x, cid, { ...o, fillRule: 'evenodd' });
  });
  if (region.touchesEdge) toast('This part reaches the edge of the page. If that is wrong, undo and close the gap in the lines.', 'warning');
  return 'new';
}

/** Changes how fast the steps play (1 = normal): marker, brush and pauses together. */
export function setStepsSpeed(speed: number) {
  const k = Math.max(0.1, Math.min(5, speed));
  const d0 = doc();
  const { lines, colours } = stepLayers(d0);
  if (!lines && !colours) return;
  liveEdit('Steps speed', (d) => {
      let x = d;
      for (const id of [lines, colours]) {
        const l = id ? x.layers[id] : undefined;
        if (!hasDrawAnim(l)) continue;
        x = updateLayer(x, l.id, { drawAnim: { ...l.drawAnim, ...(l.steps === 'lines' ? linesAnim(k) : coloursAnim(k, lines ?? '')), startAfter: l.steps === 'colours' ? lines : l.drawAnim.startAfter } });
      }
      return growTimeline(x);
  });
}

/** Plays the steps from the start (the timeline is fitted to the drawing first). */
export function playSteps() {
  flushLiveEdit();
  const d = doc();
  const total = animationTotal(d);
  if (!total) {
    toast('Draw some steps first.', 'info');
    return;
  }
  const duration = Math.max(1, Math.ceil((total + 1.5) * 10) / 10);
  if (Math.abs(duration - d.timeline.duration) > 0.05) apply('Fit timeline', (x) => ({ ...x, timeline: { ...x.timeline, duration } }));
  pause();
  seek(0);
  play();
}

/** Loads a picture to draw over. It stays out of the video and the export. */
export async function loadSketch(file: File) {
  try {
    const id = await importImageFile(file);
    apply('Use as sketch', (d) => {
      const l = d.layers[id];
      if (!l) return d;
      let x = updateLayer(d, id, { guide: true, opacity: 0.45, locked: true, name: `Sketch – ${l.name}` });
      // At the bottom, under the lines and colours.
      x = moveLayer(x, id, 0);
      return x;
    });
    const { lines } = stepLayers(doc());
    if (lines) selectionStore.getState().setActiveLayer(lines);
    editPicture(id);
    toast('Sketch loaded. Drag a corner to resize it, then tap Done and draw over its lines. It will not show in the video.', 'success');
  } catch (e) {
    toast((e as Error).message, 'error');
  }
}

/** Sketch layers (pictures to draw over). */
export const sketchLayerIds = (d: ProjectDocument) => d.layerOrder.filter((id) => d.layers[id]?.guide);

export function setSketchVisible(visible: boolean) {
  const ids = sketchLayerIds(doc());
  if (!ids.length) return;
  apply(visible ? 'Show sketch' : 'Hide sketch', (d) => ids.reduce((x, id) => updateLayer(x, id, { visible }), d));
}

/** Makes the Steps layer for the current mode the active layer, so its numbers show. */
export function focusStepsLayer(mode: 'draw' | 'colour') {
  const { lines, colours } = stepLayers(doc());
  const id = mode === 'draw' ? lines : (colours ?? lines);
  if (id) selectionStore.getState().setActiveLayer(id);
}
