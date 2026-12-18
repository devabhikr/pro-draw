/**
 * Guess the colour: a small coloured copy of the finished picture in a corner,
 * so children can look at it and say the colour. While a shape is asked about,
 * the same shape blinks in the copy.
 */
import type { Id, PathObject, ProjectDocument } from '@/types/document';
import { drawAnimTotal, drawSchedule, hasDrawAnim } from '../animation/drawAnim';
import { layerShown } from '../document/groups';
import { objectMarkup } from '../rendering/paint';
import { worldBounds } from '../selection/geometry';
import { fromTransform, toSvgMatrix } from '../math/matrix';
import { toSvgPathData } from '../paths/pathOps';
import { guessOn } from './guess';
import { dipTime } from './fun';

/** Trace the picture: the finished picture shows from the start as a guide to copy. */
export const guideOn = (doc: Pick<ProjectDocument, 'theme'>) => !!doc.theme?.guide;
export const guessCardOn = (doc: Pick<ProjectDocument, 'theme'>) => guideOn(doc) || (guessOn(doc) && doc.theme?.guessCard !== false);

/** Guide picture place and size: centre as parts of the page, and width as a part of the page width. */
export const GUIDE_AT = { x: 0.86, y: 0.2 };
export const GUIDE_SIZE = 0.2;

const n1 = (v: number) => v.toFixed(1);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

interface Card {
  /** The finished picture (ids made unique). */
  art: string;
  box: { x: number; y: number; w: number; h: number };
  /** Picture → card scale, and the card's transform. */
  scale: number;
  transform: string;
  /** When the card shows and goes. */
  from: number;
  to: number;
  /** The questions: shape and when it is asked until the right colour is picked. */
  asks: { id: Id; from: number; to: number }[];
}

const cache = new WeakMap<ProjectDocument['objects'], { layers: ProjectDocument['layers']; theme: ProjectDocument['theme']; card: Card | null }>();

function cardOf(doc: ProjectDocument): Card | null {
  const hit = cache.get(doc.objects);
  if (hit && hit.layers === doc.layers && hit.theme === doc.theme) return hit.card;
  let card: Card | null = null;
  const parts: string[] = [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let first = Infinity;
  const asks: Card['asks'] = [];
  for (const lid of doc.layerOrder) {
    const l = doc.layers[lid];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    for (const oid of l.objectIds) {
      const o = doc.objects[oid] as PathObject | undefined;
      if (!o || !o.visible || o.sticker) continue;
      parts.push(objectMarkup(o));
      const b = worldBounds(o);
      minX = Math.min(minX, b.minX);
      minY = Math.min(minY, b.minY);
      maxX = Math.max(maxX, b.maxX);
      maxY = Math.max(maxY, b.maxY);
    }
    if (!l.drawAnim.palette) continue;
    for (const it of drawSchedule(doc, l).items) {
      if (it.fillEnd > it.fillStart) first = Math.min(first, it.pickStart);
      if (it.guess) asks.push({ id: it.objectId, from: it.pickStart, to: dipTime(it) });
    }
  }
  const guide = guideOn(doc);
  if (parts.length && (asks.length || guide) && maxX > minX && maxY > minY) {
    const W = doc.canvas.width;
    const H = doc.canvas.height;
    const pw = maxX - minX;
    const ph = maxY - minY;
    const m = Math.max(12, W * 0.02);
    let s: number;
    let x: number;
    let y = m;
    if (guide) {
      // Guide: placed and sized by the person (centre point, width), kept on the page.
      const size = Math.max(0.08, Math.min(0.9, doc.theme?.guideSize ?? GUIDE_SIZE));
      s = Math.min((W * size) / pw, (H * Math.min(0.95, size * 1.6)) / ph);
      const at = doc.theme?.guideAt ?? GUIDE_AT;
      const w0 = pw * s;
      const h0 = ph * s;
      x = Math.max(m, Math.min(W - m - w0, at.x * W - w0 / 2));
      y = Math.max(m, Math.min(H - m - h0, at.y * H - h0 / 2));
    } else {
      // About a fifth of the page, never taller than a third.
      s = Math.min((W * 0.2) / pw, (H * 0.32) / ph);
      x = doc.theme?.guessCardPos === 'left' ? m : W - m - pw * s;
    }
    const w = pw * s;
    const h = ph * s;
    const art = parts.join('').replace(/id="/g, 'id="gc-').replace(/url\(#/g, 'url(#gc-');
    const transform = `translate(${n1(x)} ${n1(y)}) scale(${s.toFixed(5)}) translate(${n1(-minX)} ${n1(-minY)})`;
    card = {
      art: `<g transform="${transform}">${art}</g>`,
      scale: s,
      transform,
      box: { x, y, w, h },
      from: guide ? 0 : Math.max(0, first - 0.6),
      to: drawAnimTotal(doc),
      asks,
    };
  }
  cache.set(doc.objects, { layers: doc.layers, theme: doc.theme, card });
  return card;
}

/** The corner card at time t (empty when off or not showing). */
export function guessCardMarkup(doc: ProjectDocument, t: number): string {
  if (!guessCardOn(doc)) return '';
  const c = cardOf(doc);
  const guide = guideOn(doc);
  // The guide stays to the end; the guessing card goes away when the picture is done.
  if (!c || (guide ? t < c.from : t <= c.from) || (!guide && t > c.to + 0.4)) return '';
  const k = t - c.from;
  const sc = guide || k >= 0.35 ? 1 : Math.sin((k / 0.35) * Math.PI * 0.75) * 1.15;
  const fade = guide ? 1 : 1 - clamp01((t - c.to) / 0.4);
  const { x, y, w, h } = c.box;
  const pad = Math.max(8, w * 0.06);
  const cx = x + w / 2;
  const cy = y + h / 2;
  let s = `<g class="guess-card" pointer-events="none" opacity="${fade.toFixed(3)}" transform="translate(${n1(cx)} ${n1(cy)}) scale(${sc.toFixed(3)}) translate(${n1(-cx)} ${n1(-cy)})">`;
  s += `<rect x="${n1(x - pad)}" y="${n1(y - pad)}" width="${n1(w + pad * 2)}" height="${n1(h + pad * 2)}" rx="${n1(pad * 1.4)}" fill="#ffffff" stroke="#6a4c93" stroke-width="${n1(pad * 0.45)}"/>`;
  s += c.art;
  // The shape being asked about blinks in the copy.
  const ask = c.asks.find((a) => t >= a.from && t < a.to);
  const o = ask ? (doc.objects[ask.id] as PathObject | undefined) : undefined;
  if (ask && o) {
    const on = 0.5 + 0.5 * Math.sin((t - ask.from) * 7);
    const lw = Math.max(3, w * 0.03) / c.scale;
    s += `<g transform="${c.transform}"><path d="${toSvgPathData(o.geometry)}" transform="${toSvgMatrix(fromTransform(o.transform))}" fill="none" stroke="#ffb703" stroke-width="${n1(lw)}" stroke-linejoin="round" vector-effect="none" opacity="${on.toFixed(3)}"/></g>`;
  }
  return s + '</g>';
}
