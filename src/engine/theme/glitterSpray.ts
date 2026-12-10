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
import { worldBounds } from '../selection/geometry';
import { colouringTotal, drawSchedule, hasDrawAnim, insideRings, objectRings } from '../animation/drawAnim';
import { themeOf } from './theme';

/** Pause after the last colour before the spray starts. */
export const SPRAY_DELAY = 0.3;
/** Time the spray can takes to spray one part. */
export const SPRAY_GROW = 0.7;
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
    // One part after another (a little overlap), about 6 seconds at most.
    const step = Math.min(0.55, 6 / parts.length);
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

interface Bit {
  /** Where it lands, and where it goes when the glitter snaps inside. */
  x: number;
  y: number;
  tx: number;
  ty: number;
  /** When it leaves the can (0..1 of the part's spray time). */
  e: number;
  r: number;
  c: string;
  star: boolean;
}

const hex = (c: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(c);
  const n = m ? parseInt(m[1], 16) : 0xcccccc;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const mix = (c: string, to: number, t: number) => `#${hex(c).map((v) => Math.round(v + (to - v) * t).toString(16).padStart(2, '0')).join('')}`;

function rand(seed: string) {
  let h = 0x2f6b9d;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

/** Where the can points at f (0..1): back and forth across the part, top to bottom. */
function nozzleAt(b: { minX: number; minY: number; maxX: number; maxY: number }, f: number) {
  const rows = 3;
  const k = Math.min(rows - 1e-6, f * rows);
  const row = Math.floor(k);
  const g = k - row;
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const x = b.minX + w * (0.2 + 0.6 * (row % 2 ? 1 - g : g));
  const y = b.minY + h * (0.22 + (0.56 * (row + g * 0.5)) / (rows - 0.5));
  return { x, y };
}

const bitCache = new WeakMap<PathObject, { unit: number; bits: Bit[] }>();

/** The glitter bits sprayed on one part (same every frame). */
function bitsOf(o: PathObject, unit: number): Bit[] {
  const hit = bitCache.get(o);
  if (hit && hit.unit === unit) return hit.bits;
  const b = worldBounds(o);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const size = Math.sqrt(w * h);
  const rings = objectRings(o).map((r) => r.pts);
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const rnd = rand(o.id);
  const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-6, rnd()))) * Math.cos(2 * Math.PI * rnd());
  const colour = colorOfPaint(o.fill, '#cccccc');
  const n = Math.round(Math.max(70, Math.min(700, (w * h) / (unit * unit * 0.0006))));
  // Spray spreads a bit past the part's edge.
  const spread = Math.max(unit * 0.012, Math.min(unit * 0.05, size * 0.17));
  const inside = (x: number, y: number) => insideRings(rings, { x, y });
  // A point inside the part to fall back to (the middle, or any bit inside).
  let home = inside(cx, cy) ? { x: cx, y: cy } : null;
  const bits: Bit[] = [];
  for (let i = 0; i < n; i++) {
    const e = (i + rnd() * 0.8) / n;
    const p = nozzleAt(b, e);
    const x = p.x + gauss() * spread * (0.6 + 0.25 * w / Math.max(1, size));
    const y = p.y + gauss() * spread * (0.6 + 0.25 * h / Math.max(1, size));
    const q = rnd();
    const c = q < 0.16 ? '#ffffff' : q < 0.42 ? mix(colour, 255, 0.45) : q < 0.6 ? mix(colour, 0, 0.25) : colour;
    const r = unit * (0.0025 + rnd() * rnd() * 0.007);
    const bit: Bit = { x, y, tx: x, ty: y, e, r, c, star: rnd() < 0.035 };
    if (inside(x, y)) home ??= { x, y };
    bits.push(bit);
  }
  // Bits that landed outside the part get pulled in when the glitter snaps.
  for (const bit of bits) {
    if (inside(bit.x, bit.y) || !home) continue;
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 7; k++) {
      const m = (lo + hi) / 2;
      if (inside(bit.x + (home.x - bit.x) * m, bit.y + (home.y - bit.y) * m)) hi = m;
      else lo = m;
    }
    const m = Math.min(1, hi + 0.04);
    bit.tx = bit.x + (home.x - bit.x) * m;
    bit.ty = bit.y + (home.y - bit.y) * m;
  }
  bitCache.set(o, { unit, bits });
  return bits;
}

/** A small glitter spray can, its nozzle at `tip`, pointing down-left at the part. */
function canMarkup(tip: { x: number; y: number }, unit: number, colour: string, shake: number): string {
  const s = unit / 1000;
  return (
    `<g transform="translate(${f2(tip.x)} ${f2(tip.y)}) rotate(${(-35 + shake).toFixed(1)}) scale(${s.toFixed(4)})">` +
    `<rect x="4" y="-9" width="22" height="18" rx="3" fill="#3a3a44"/>` +
    `<rect x="26" y="-30" width="34" height="60" rx="5" fill="#d8dbe4" stroke="#5a5e6a" stroke-width="3"/>` +
    `<rect x="60" y="-38" width="120" height="76" rx="14" fill="${colour}" stroke="#2b2b33" stroke-width="4"/>` +
    `<rect x="78" y="-38" width="16" height="76" fill="#ffffff" opacity="0.35"/>` +
    `<path d="M110 -14 l5 10 l11 1 l-8 7 l3 11 l-11 -6 l-11 6 l3 -11 l-8 -7 l11 -1z" fill="#fff6b0"/>` +
    `</g>`
  );
}

/** The sprayed glitter bits and the spray can, drawn over everything at time t ('' when there are none). */
export function sprayMarkup(doc: ProjectDocument, t: number): string {
  const p = sprayPlan(doc);
  if (!p || t < p.items[0].at || t >= p.snapAt + SPRAY_SNAP) return '';
  const unit = Math.min(doc.canvas.width, doc.canvas.height);
  const u = clamp01((t - p.snapAt) / SPRAY_SNAP);
  const pull = ease(u);
  const FLY = 0.14;
  const out: string[] = [];
  let can = '';
  for (const it of p.items) {
    const g = t - it.at;
    if (g < 0) break;
    const o = doc.objects[it.id];
    if (!o) continue;
    const b = worldBounds(o);
    const colour = colorOfPaint(o.fill, '#cccccc');
    const f = g / SPRAY_GROW;
    // The can, while this part is being sprayed: it sits up and right of where it points.
    const off = { x: unit * 0.07, y: -unit * 0.06 };
    const tipAt = (e: number) => {
      const q = nozzleAt(b, e);
      return { x: q.x + off.x, y: q.y + off.y };
    };
    if (f < 1 && u <= 0) can = canMarkup(tipAt(Math.max(0, f)), unit, colour, Math.sin(g * 40) * 3);
    for (const bit of bitsOf(o, unit)) {
      const age = g - bit.e * SPRAY_GROW;
      if (age < 0) continue;
      let x = bit.x;
      let y = bit.y;
      if (age < FLY) {
        // Flying from the nozzle to where it lands.
        const k = age / FLY;
        const from = tipAt(bit.e);
        x = from.x + (bit.x - from.x) * k;
        y = from.y + (bit.y - from.y) * k;
      } else if (pull > 0) {
        x = bit.x + (bit.tx - bit.x) * pull;
        y = bit.y + (bit.ty - bit.y) * pull;
      }
      if (bit.star) {
        const r = bit.r * 3.2 * (0.7 + 0.3 * Math.sin(t * 9 + bit.e * 20));
        const w = r * 0.22;
        out.push(`<path d="M${f2(x)} ${f2(y - r)}L${f2(x + w)} ${f2(y - w)}L${f2(x + r)} ${f2(y)}L${f2(x + w)} ${f2(y + w)}L${f2(x)} ${f2(y + r)}L${f2(x - w)} ${f2(y + w)}L${f2(x - r)} ${f2(y)}L${f2(x - w)} ${f2(y - w)}Z" fill="#ffffff"/>`);
      } else out.push(`<circle cx="${f2(x)}" cy="${f2(y)}" r="${f2(bit.r)}" fill="${bit.c}"/>`);
    }
  }
  return `<g class="glitter-spray" pointer-events="none" opacity="${(1 - u * u).toFixed(3)}">${out.join('')}${can}</g>`;
}
