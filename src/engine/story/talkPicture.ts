/**
 * The numbered picture for the AI chat (one image): "DRAW" shows the lines, each
 * step in its own colour with its number; "COLOUR" shows the finished picture with
 * the colouring steps' numbers and a 0 to 100 ruler, to say where the face goes.
 */
import type { Id, PathObject, ProjectDocument, TalkSettings, Vec2 } from '@/types/document';
import { hasDrawAnim, insideRings, objectRings, pointAlong } from '../animation/drawAnim';
import { layerShown } from '../document/groups';
import { fromTransform, toSvgMatrix } from '../math/matrix';
import { toSvgPathData } from '../paths/pathOps';
import { objectMarkup } from '../rendering/paint';
import { bySize, inkOf } from './talkPrompt';

const INKS = ['#d81b1b', '#1560d4', '#0a8a3a', '#c2410c', '#8a1fc4', '#00808a', '#b0156b', '#6b5200', '#3a3a9e', '#4d6b00', '#9b2c2c', '#1f2937'];

/** A step's number is written on this many of its shapes (the biggest). */
const MARKS = 3;

/** A point well inside a shape (for its number), or on the middle of a line. */
function spot(o: PathObject, onLine: boolean): Vec2 {
  const rings = objectRings(o);
  const pts = rings[0]?.pts ?? [{ x: 0, y: 0 }];
  if (onLine) return pointAlong(rings[0], 0.12);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const all = rings.map((r) => r.pts);
  let best = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 };
  let room = -1;
  for (let i = 1; i < 10; i++)
    for (let j = 1; j < 10; j++) {
      const p = { x: x0 + ((x1 - x0) * i) / 10, y: y0 + ((y1 - y0) * j) / 10 };
      if (!insideRings(all, p)) continue;
      const d = Math.min(...all.flat().map((q) => (q.x - p.x) ** 2 + (q.y - p.y) ** 2));
      if (d > room) {
        room = d;
        best = p;
      }
    }
  return best;
}

export function talkPictureSvg(doc: ProjectDocument, steps: TalkSettings['steps']): { svg: string; width: number; height: number } {
  const { width: W, height: H } = doc.canvas;
  const u = Math.min(W, H) / 100;
  const pad = u * 7;
  const title = u * 8;
  const wide = W > H;
  const draws = steps.some((s) => s.phase === 'draw');
  const cellW = W + pad * 2;
  const cellH = H + pad * 2 + title;
  const cols = draws && !wide ? 2 : 1;
  const rows = draws && wide ? 2 : 1;
  const used: Vec2[] = [];
  const badge = (at: Vec2, n: number, colour: string) => {
    // Numbers do not cover each other.
    const p = { x: Math.max(u * 3, Math.min(W - u * 3, at.x)), y: Math.max(u * 3, Math.min(H - u * 3, at.y)) };
    for (let i = 0; i < 40 && used.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < u * 6.4); i++) {
      p.x = Math.max(u * 3, Math.min(W - u * 3, at.x + Math.cos(i * 0.9) * u * (3 + i * 0.4)));
      p.y = Math.max(u * 3, Math.min(H - u * 3, at.y + Math.sin(i * 0.9) * u * (3 + i * 0.4)));
    }
    used.push(p);
    return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${(u * 3).toFixed(1)}" fill="${colour}" stroke="#fff" stroke-width="${(u * 0.5).toFixed(1)}"/><text x="${p.x.toFixed(1)}" y="${(p.y + u * 1.4).toFixed(1)}" text-anchor="middle" font-size="${(u * 4).toFixed(1)}" font-weight="700" font-family="Arial, sans-serif" fill="#fff">${n}</text>`;
  };
  const head = (text: string) => `<text x="0" y="${(-pad * 0.75).toFixed(1)}" font-size="${(u * 5.5).toFixed(1)}" font-weight="700" font-family="Arial, sans-serif" fill="#111">${text}</text><rect width="${W}" height="${H}" fill="#fff" stroke="#999" stroke-width="${(u * 0.2).toFixed(2)}"/>`;
  const panels: string[] = [];
  if (draws) {
    let s = head('DRAW');
    let badges = '';
    steps.forEach((st, i) => {
      if (st.phase !== 'draw') return;
      const colour = INKS[i % INKS.length];
      for (const id of st.ids) {
        const o = doc.objects[id];
        if (o) for (const r of objectRings(o)) s += `<path d="${r.d}" transform="${toSvgMatrix(fromTransform(o.transform))}" fill="none" stroke="${colour}" stroke-width="${(u * 0.9).toFixed(1)}" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"/>`;
      }
      for (const id of inkOf(doc, st.ids)) s += objectMarkup({ ...doc.objects[id], fill: { kind: 'solid', color: colour } });
      for (const o of bySize(doc, st.ids).slice(0, MARKS)) badges += badge(spot(o, true), i + 1, colour);
    });
    panels.push(s + badges);
  }
  used.length = 0;
  let s = head('COLOUR');
  for (const lid of doc.layerOrder) {
    const l = doc.layers[lid];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    for (const id of l.objectIds as Id[]) {
      const o = doc.objects[id];
      if (!o?.visible || o.sticker) continue;
      s += objectMarkup(o);
      if (o.stroke.paint.kind === 'none' && !l.drawAnim.colourOnly) s += `<path d="${toSvgPathData(o.geometry)}" transform="${toSvgMatrix(fromTransform(o.transform))}" fill="none" stroke="#1d1d24" stroke-width="${(u * 0.4).toFixed(1)}" vector-effect="non-scaling-stroke"/>`;
    }
  }
  for (let k = 0; k <= 100; k += 10) {
    const [x, y] = [(W * k) / 100, (H * k) / 100];
    const line = `stroke="#000" stroke-opacity="0.18" stroke-width="${(u * 0.15).toFixed(2)}"`;
    const num = `font-size="${(u * 2.6).toFixed(1)}" font-family="Arial, sans-serif" fill="#111"`;
    s += `<path d="M${x} 0V${H}M0 ${y}H${W}" ${line}/><text x="${x}" y="${(H + u * 3).toFixed(1)}" text-anchor="middle" ${num}>${k}</text><text x="${(-u * 0.8).toFixed(1)}" y="${(y + u).toFixed(1)}" text-anchor="end" ${num}>${k}</text>`;
  }
  steps.forEach((st, i) => {
    if (st.phase !== 'colour') return;
    for (const o of bySize(doc, st.ids).slice(0, MARKS)) s += badge(spot(o, false), i + 1, '#111');
  });
  panels.push(s);
  const width = cellW * cols;
  const height = cellH * rows;
  const body = panels.map((p, i) => `<g transform="translate(${(cols > 1 ? i * cellW : 0) + pad} ${(rows > 1 ? i * cellH : 0) + pad + title})">${p}</g>`).join('');
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#f4f4f4"/>${body}</svg>`, width, height };
}
