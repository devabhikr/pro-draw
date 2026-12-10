/**
 * Glitter spray (theme.glitterSpray): when the picture is coloured, glitter is
 * sprayed over each part one after another, in big fuzzy blobs that go past the
 * lines. Then all the glitter snaps back inside its part, and the whole picture
 * stays glittery and twinkles (glitterFx).
 *
 * The blobs are drawn over everything (finishMarkup). The glitter that stays is
 * drawn inside each shape on its own layer (drawAnim), under the lines.
 */
import type { Id, PathObject, ProjectDocument } from '@/types/document';
import { colorOfPaint } from '@/stores/toolStore';
import { layerShown } from '../document/groups';
import { fromTransform, toSvgMatrix } from '../math/matrix';
import { toSvgPathData } from '../paths/pathOps';
import { worldBounds } from '../selection/geometry';
import { colouringTotal, drawSchedule, hasDrawAnim } from '../animation/drawAnim';
import { gradientMarkup } from '../rendering/paint';
import { themeOf } from './theme';

/** Pause after the last colour before the spray starts. */
export const SPRAY_DELAY = 0.3;
/** Time one blob takes to puff out. */
export const SPRAY_GROW = 0.45;
/** Time all the blobs stay before they snap inside. */
export const SPRAY_HOLD = 0.7;
/** Time the glitter takes to snap inside the parts. */
export const SPRAY_SNAP = 0.6;
/** Pause after the snap. */
export const SPRAY_AFTER = 0.3;

export const sprayOn = (doc: Pick<ProjectDocument, 'theme'>) => !!themeOf(doc).glitterSpray;

export interface SprayPlan {
  /** Parts in spray order, with when their blob appears. */
  items: { id: Id; at: number }[];
  /** When the glitter starts snapping inside. */
  snapAt: number;
  /** When the spray is over. */
  end: number;
}

const planCache = new WeakMap<ProjectDocument, SprayPlan | null>();

/** When each part gets its glitter blob, or null when the spray is off (or nothing is coloured). */
export function sprayPlan(doc: ProjectDocument): SprayPlan | null {
  if (!sprayOn(doc)) return null;
  if (planCache.has(doc)) return planCache.get(doc)!;
  const parts: { id: Id; start: number }[] = [];
  for (const lid of doc.layerOrder) {
    const l = doc.layers[lid];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) {
      const o = doc.objects[it.objectId];
      // Only parts that really get coloured (not black ink parts, not white-on-white).
      if (!o || !o.visible || o.sticker || it.ink || o.fill.kind === 'none' || !(it.fillEnd > it.fillStart)) continue;
      parts.push({ id: o.id, start: it.fillStart });
    }
  }
  let plan: SprayPlan | null = null;
  if (parts.length) {
    parts.sort((a, b) => a.start - b.start);
    const start = colouringTotal(doc) + SPRAY_DELAY;
    // About 4 seconds of spraying at most, however many parts.
    const step = Math.min(0.32, 4 / parts.length);
    const items = parts.map((p, i) => ({ id: p.id, at: start + i * step }));
    const snapAt = items[items.length - 1].at + SPRAY_GROW + SPRAY_HOLD;
    plan = { items, snapAt, end: snapAt + SPRAY_SNAP + SPRAY_AFTER };
  }
  planCache.set(doc, plan);
  return plan;
}

/** Extra seconds the spray adds after the colouring (0 when off). */
export function sprayLength(doc: ProjectDocument): number {
  const p = sprayPlan(doc);
  return p ? p.end - colouringTotal(doc) : 0;
}

/** When a part's glitter has snapped inside (it twinkles from then on), or null when it gets no spray. */
export function sprayDoneAt(doc: ProjectDocument, id: Id): number | null {
  const p = sprayPlan(doc);
  return p && p.items.some((i) => i.id === id) ? p.snapAt + SPRAY_SNAP : null;
}

const ease = (f: number) => (f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** Grows past 1 a little, then settles (a puff). */
const puff = (f: number) => {
  const c = 1.9;
  return 1 + (c + 1) * (f - 1) ** 3 + c * (f - 1) ** 2;
};
const safe = (s: string) => s.replace(/[^\w-]/g, '');
const f2 = (v: number) => v.toFixed(2);

/** Glitter of a part: the Glitter finish in the part's own colour. */
export const glitterPaint = (o: PathObject) => ({ kind: 'texture' as const, texture: 'glitter' as const, color: colorOfPaint(o.fill, '#cccccc'), scale: 0.8, strength: 1.5 });

/**
 * The glitter that stays inside a part after the snap (fades in while the blobs
 * snap). Over a colour picture it is a little see-through, so the shading still shows.
 */
export function sprayFinal(doc: ProjectDocument, o: PathObject, t: number, objectMarkup: (o: PathObject) => string, overPicture: boolean): string {
  const p = sprayPlan(doc);
  if (!p || t < p.snapAt || !p.items.some((i) => i.id === o.id)) return '';
  const k = ease(clamp01((t - p.snapAt) / SPRAY_SNAP));
  if (k <= 0) return '';
  const opacity = o.opacity * k * (overPicture ? 0.7 : 1);
  return objectMarkup({ ...o, id: `${o.id}-spray`, fill: glitterPaint(o), stroke: { ...o.stroke, paint: { kind: 'none' } }, opacity: +opacity.toFixed(3) });
}

/** The glitter blobs, drawn over everything at time t ('' when there are none). */
export function sprayMarkup(doc: ProjectDocument, t: number): string {
  const p = sprayPlan(doc);
  if (!p || t < p.items[0].at || t >= p.snapAt + SPRAY_SNAP) return '';
  const unit = Math.min(doc.canvas.width, doc.canvas.height);
  const u = clamp01((t - p.snapAt) / SPRAY_SNAP);
  const shrink = 1 - ease(u);
  // Fuzzy spray edges: noise pushes the edge in and out (less while snapping in).
  const fuzz = unit * 0.03 * shrink;
  const fid = 'spray-fuzz';
  let out = `<filter id="${fid}" x="-30%" y="-30%" width="160%" height="160%" filterUnits="objectBoundingBox"><feTurbulence type="fractalNoise" baseFrequency="${(1 / (unit * 0.02)).toFixed(4)}" numOctaves="2" seed="5"/><feDisplacementMap in="SourceGraphic" scale="${f2(fuzz)}" xChannelSelector="R" yChannelSelector="G"/></filter>`;
  for (const it of p.items) {
    const g = t - it.at;
    if (g < 0) break;
    const o = doc.objects[it.id];
    if (!o) continue;
    const b = worldBounds(o);
    const w = b.maxX - b.minX;
    const h = b.maxY - b.minY;
    const size = Math.sqrt(w * h);
    // How far the glitter goes past the part's edge.
    const pad = Math.max(unit * 0.015, Math.min(unit * 0.06, size * 0.22)) * shrink;
    const m = fromTransform(o.transform);
    const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    const s = 0.2 + 0.8 * puff(clamp01(g / SPRAY_GROW));
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    const pid = `spray-${safe(o.id)}`;
    const paint = glitterPaint(o);
    const shape = `<path d="${toSvgPathData(o.geometry)}" transform="${toSvgMatrix(m)}" fill="url(#${pid})" fill-rule="${o.fillRule}" stroke="url(#${pid})" stroke-width="${f2((pad * 2) / k)}" stroke-linejoin="round"/>`;
    out +=
      `<defs>${gradientMarkup(paint, pid)}</defs>` +
      `<g data-spray="${safe(o.id)}" transform="translate(${f2(cx)} ${f2(cy)}) scale(${s.toFixed(4)}) translate(${f2(-cx)} ${f2(-cy)})"${fuzz > 0.3 ? ` filter="url(#${fid})"` : ''}>${shape}</g>`;
  }
  return `<g class="glitter-spray" pointer-events="none" opacity="${(1 - u).toFixed(3)}">${out}</g>`;
}
