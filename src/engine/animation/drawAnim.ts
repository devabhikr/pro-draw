/**
 * Auto draw & colour animation.
 *
 * For a vector layer with `layer.drawAnim`, every shape's outline draws itself
 * along its path, then the shape is coloured in (a left-to-right wipe or a
 * fade). Outlines can all be drawn first ("outlines-first", like a colouring
 * book) or each shape can be drawn and coloured in turn ("shape-by-shape").
 *
 * The same frame markup is used by the live view and by export (documentToSvg
 * with a time), so what you preview is exactly what gets rendered to video.
 * Nothing here changes the document; shapes stay fully editable.
 */
import type { DrawAnimation, DrawOrderPreset, Id, Layer, PathObject, ProjectDocument, Vec2 } from '@/types/document';
import { applyToPoint, fromTransform, toSvgMatrix } from '../math/matrix';
import { flatten, length as cubicLength } from '../bezier/cubic';
import { geometryBounds, segments, toSvgPathData } from '../paths/pathOps';
import { worldBounds } from '../selection/geometry';

export const DEFAULT_DRAW_ANIM: DrawAnimation = {
  order: [],
  orderPreset: 'top-bottom',
  sequence: 'outlines-first',
  startAt: 0.5,
  drawSpeed: 600,
  minDraw: 0.4,
  maxDraw: 4,
  fillDuration: 0.8,
  gap: 0.15,
  fillStyle: 'wipe',
  lineColor: '#1d1d24',
  lineWidth: 4,
  keepLines: true,
  pencil: false,
  overrides: {},
};

export const hasDrawAnim = (l: Layer | undefined): l is Layer & { drawAnim: DrawAnimation } => !!l && l.type === 'vector' && !!l.drawAnim;

// ---------------------------------------------------------------- geometry helpers

interface Ring {
  d: string;
  /** World-space polyline and cumulative lengths (for the pencil position). */
  pts: Vec2[];
  cum: number[];
  length: number;
}

const ringCache = new WeakMap<PathObject, Ring[]>();

/** Outline rings of a shape (main outline, then holes) with world-space lengths. */
export function objectRings(o: PathObject): Ring[] {
  let rings = ringCache.get(o);
  if (rings) return rings;
  const m = fromTransform(o.transform);
  const geoms = [o.geometry.anchors.length ? { anchors: o.geometry.anchors, closed: o.geometry.closed } : null, ...(o.geometry.holes ?? []).map((anchors) => ({ anchors, closed: true }))].filter(Boolean) as { anchors: PathObject['geometry']['anchors']; closed: boolean }[];
  rings = geoms.map((g) => {
    const pts: Vec2[] = [];
    for (const seg of segments(g)) {
      const flat = flatten(seg, 1);
      for (let i = pts.length ? 1 : 0; i < flat.length; i++) pts.push(applyToPoint(m, flat[i]));
    }
    if (pts.length === 0 && g.anchors.length) pts.push(applyToPoint(m, g.anchors[0]));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    return { d: toSvgPathData(g), pts, cum, length: cum[cum.length - 1] ?? 0 };
  });
  ringCache.set(o, rings);
  return rings;
}

/** Total outline length in document px (approximate). */
export function outlineLength(o: PathObject): number {
  const m = fromTransform(o.transform);
  const s = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  let l = 0;
  for (const seg of segments(o.geometry)) l += cubicLength(seg, 12);
  for (const h of o.geometry.holes ?? []) for (const seg of segments({ anchors: h, closed: true })) l += cubicLength(seg, 12);
  return l * s;
}

function pointAlong(r: Ring, f: number): Vec2 {
  const target = Math.max(0, Math.min(1, f)) * r.length;
  let i = 1;
  while (i < r.cum.length - 1 && r.cum[i] < target) i++;
  const a = r.pts[i - 1] ?? r.pts[0];
  const b = r.pts[i] ?? a;
  const seg = r.cum[i] - r.cum[i - 1] || 1;
  const t = Math.max(0, Math.min(1, (target - r.cum[i - 1]) / seg));
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

// ---------------------------------------------------------------- ordering & schedule

/** Objects of the layer in drawing order (visible ones only). */
export function drawOrder(doc: ProjectDocument, layer: Layer & { drawAnim: DrawAnimation }): Id[] {
  const ids = layer.objectIds.filter((id) => doc.objects[id]?.visible);
  const set = new Set(ids);
  const listed = layer.drawAnim.order.filter((id) => set.has(id));
  const listedSet = new Set(listed);
  return [...listed, ...ids.filter((id) => !listedSet.has(id))];
}

/** Sorts object ids by an ordering preset. */
export function orderByPreset(doc: ProjectDocument, ids: Id[], preset: DrawOrderPreset): Id[] {
  if (preset === 'stack') return ids.slice();
  const info = ids.map((id) => {
    const b = worldBounds(doc.objects[id]);
    return { id, b, area: (b.maxX - b.minX) * (b.maxY - b.minY) };
  });
  const cmp: Record<Exclude<DrawOrderPreset, 'stack'>, (a: (typeof info)[0], b: (typeof info)[0]) => number> = {
    'top-bottom': (a, b) => a.b.minY - b.b.minY || a.b.minX - b.b.minX,
    'left-right': (a, b) => a.b.minX - b.b.minX || a.b.minY - b.b.minY,
    'large-small': (a, b) => b.area - a.area,
    'small-large': (a, b) => a.area - b.area,
  };
  return info.sort(cmp[preset]).map((x) => x.id);
}

export interface DrawItem {
  objectId: Id;
  drawStart: number;
  drawEnd: number;
  fillStart: number;
  fillEnd: number;
}

export function drawDuration(o: PathObject, a: DrawAnimation): number {
  const ov = a.overrides[o.id]?.draw;
  if (ov !== undefined) return Math.max(0, ov);
  return Math.min(Math.max(a.minDraw, outlineLength(o) / Math.max(1, a.drawSpeed)), Math.max(a.minDraw, a.maxDraw));
}

export function fillDuration(o: PathObject, a: DrawAnimation): number {
  if (o.fill.kind === 'none') return 0;
  const ov = a.overrides[o.id]?.fill;
  return Math.max(0, ov ?? a.fillDuration);
}

const scheduleCache = new WeakMap<object, { doc: ProjectDocument['objects']; items: DrawItem[]; total: number }>();

/** Timeline placement of every shape's draw and colour phases. */
export function drawSchedule(doc: ProjectDocument, layer: Layer & { drawAnim: DrawAnimation }): { items: DrawItem[]; total: number } {
  const cached = scheduleCache.get(layer);
  if (cached && cached.doc === doc.objects) return cached;
  const a = layer.drawAnim;
  const ids = drawOrder(doc, layer);
  const gap = Math.max(0, a.gap);
  let t = Math.max(0, a.startAt);
  const items: DrawItem[] = [];
  if (a.sequence === 'shape-by-shape') {
    for (const id of ids) {
      const o = doc.objects[id];
      const dd = drawDuration(o, a);
      const fd = fillDuration(o, a);
      items.push({ objectId: id, drawStart: t, drawEnd: t + dd, fillStart: t + dd, fillEnd: t + dd + fd });
      t += dd + fd + gap;
    }
  } else {
    for (const id of ids) {
      const dd = drawDuration(doc.objects[id], a);
      items.push({ objectId: id, drawStart: t, drawEnd: t + dd, fillStart: 0, fillEnd: 0 });
      t += dd + gap;
    }
    for (const it of items) {
      const fd = fillDuration(doc.objects[it.objectId], a);
      it.fillStart = t;
      it.fillEnd = t + fd;
      if (fd > 0) t += fd + gap;
    }
  }
  const total = items.length ? Math.max(...items.map((i) => Math.max(i.drawEnd, i.fillEnd))) : 0;
  const res = { doc: doc.objects, items, total };
  scheduleCache.set(layer, res);
  return res;
}

/** End time of all draw animations in the document. */
export function drawAnimTotal(doc: ProjectDocument): number {
  let total = 0;
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (hasDrawAnim(l) && l.visible) total = Math.max(total, drawSchedule(doc, l).total);
  }
  return total;
}

// ---------------------------------------------------------------- frame markup

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Draw progress (0..1) and colour progress (0..1) of a shape at time t. */
export function frameOf(item: DrawItem, t: number) {
  const draw = item.drawEnd > item.drawStart ? clamp01((t - item.drawStart) / (item.drawEnd - item.drawStart)) : t >= item.drawStart ? 1 : 0;
  const fill = item.fillEnd > item.fillStart ? clamp01((t - item.fillStart) / (item.fillEnd - item.fillStart)) : t >= item.fillStart ? 1 : 0;
  return { draw, fill };
}

const PENCIL = (p: Vec2, size: number, angle: number) => {
  // A plain pencil (no hand): tip at the drawing point, body pointing up-right.
  const s = size;
  return `<g transform="translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) rotate(${angle.toFixed(1)}) scale(${(s / 100).toFixed(4)})" pointer-events="none">
<path d="M0 0 L18 -8 L18 8 Z" fill="#f2c79a"/><path d="M0 0 L6 -2.7 L6 2.7 Z" fill="#2b2b2b"/>
<rect x="18" y="-8" width="62" height="16" fill="#ffb627"/><rect x="18" y="-8" width="62" height="5" fill="#ffd166"/>
<rect x="80" y="-8" width="8" height="16" fill="#c0c0c8"/><rect x="88" y="-8" width="12" height="16" rx="3" fill="#ff7a9a"/></g>`;
};

/**
 * SVG markup of one animated vector layer at time t. Objects keep their
 * stacking order; `objectMarkup` renders a (possibly modified) shape.
 */
export function drawLayerMarkup(doc: ProjectDocument, layer: Layer & { drawAnim: DrawAnimation }, t: number, objectMarkup: (o: PathObject, extra?: string) => string): string {
  const a = layer.drawAnim;
  const { items } = drawSchedule(doc, layer);
  const byId = new Map(items.map((i) => [i.objectId, i]));
  const parts: string[] = [];
  let pencil = '';
  for (const id of layer.objectIds) {
    const o = doc.objects[id];
    const item = byId.get(id);
    if (!o || !o.visible || !item) continue;
    const { draw, fill } = frameOf(item, t);
    if (draw <= 0) continue;
    const ownStroke = o.stroke.paint.kind !== 'none' && o.stroke.width > 0;
    const matrix = toSvgMatrix(fromTransform(o.transform));
    // Colour in.
    if (fill > 0) {
      const fillOnly: PathObject = { ...o, stroke: { ...o.stroke, paint: { kind: 'none' } } };
      if (fill >= 1) parts.push(objectMarkup(fillOnly));
      else if (a.fillStyle === 'fade') parts.push(objectMarkup({ ...fillOnly, opacity: o.opacity * fill }));
      else {
        const b = geometryBounds(o.geometry);
        const pad = 2;
        const cid = `wipe-${esc(o.id)}`;
        parts.push(
          `<clipPath id="${cid}" clipPathUnits="userSpaceOnUse"><rect x="${(b.minX - pad).toFixed(2)}" y="${(b.minY - pad).toFixed(2)}" width="${((b.maxX - b.minX + 2 * pad) * fill).toFixed(2)}" height="${(b.maxY - b.minY + 2 * pad).toFixed(2)}"/></clipPath>`,
          objectMarkup(fillOnly, `clip-path="url(#${cid})"`),
        );
      }
    }
    // The outline: fully drawn, or partially along its length while drawing.
    const lineColor = ownStroke ? null : a.lineColor;
    // Synthetic lines keep a constant width however the shape is scaled.
    const m = fromTransform(o.transform);
    const lw = (a.lineWidth / (Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1)).toFixed(3);
    const keep = ownStroke || a.keepLines || fill < 1;
    if (!keep) continue;
    if (draw >= 1) {
      if (ownStroke) parts.push(objectMarkup({ ...o, fill: { kind: 'none' } }));
      else
        for (const r of objectRings(o))
          parts.push(`<path d="${r.d}" transform="${matrix}" fill="none" stroke="${lineColor}" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round"/>`);
      continue;
    }
    const rings = objectRings(o);
    const total = rings.reduce((n, r) => n + r.length, 0) || 1;
    let remaining = draw * total;
    const strokeAttrs = ownStroke
      ? `stroke="${o.stroke.paint.kind === 'solid' ? o.stroke.paint.color : '#000'}" stroke-width="${o.stroke.width}" stroke-linecap="round" stroke-linejoin="${o.stroke.join}"`
      : `stroke="${lineColor}" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round"`;
    for (const r of rings) {
      if (remaining <= 0) break;
      const f = Math.min(1, remaining / (r.length || 1));
      remaining -= r.length;
      parts.push(`<path d="${r.d}" transform="${matrix}" fill="none" ${strokeAttrs} pathLength="1" stroke-dasharray="${f.toFixed(5)} 2"/>`);
      if (f < 1 && a.pencil) {
        // The pencil leans up and to the right with its tip on the drawing point.
        pencil = PENCIL(pointAlong(r, f), Math.max(40, doc.canvas.width / 24), -40);
      }
    }
  }
  return parts.join('') + pencil;
}
