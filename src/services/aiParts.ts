/**
 * Clean-up for AI drawings, so they look more like the picture:
 *
 * - `hideCoveredLines`: a part painted behind another part must not show its
 *   outline across the front part. The AI only gives closed shapes, and the
 *   bits of each line that fall inside a later (front) part are cut away.
 * - `dropStrayLines`: tiny scribbles and lines drawn twice are removed.
 * - `orderParts`: big parts first, then the parts inside them, top to bottom,
 *   so step numbers do not jump around.
 * - `coloursFromPicture`: when the person gives the same picture to the app,
 *   each colour is read from the picture (eyes stay white, not black).
 *
 * Pure functions (no DOM), used by aiDrawing.ts and the unit tests.
 */
import type { Anchor, Vec2 } from '@/types/document';
import { flatten, type Cubic } from '@/engine/bezier/cubic';
import { fitCurve } from '@/engine/bezier/fit';
import { makeAnchor } from '@/engine/paths/pathOps';
import { smartOrder } from '@/engine/animation/drawAnim';

export interface Ring {
  anchors: Anchor[];
  closed: boolean;
}

/** Cubic pieces of a ring of anchors. */
function cubicsOf(r: Ring): Cubic[] {
  const a = r.anchors;
  const out: Cubic[] = [];
  const n = r.closed ? a.length : a.length - 1;
  for (let i = 0; i < n; i++) {
    const p = a[i];
    const q = a[(i + 1) % a.length];
    out.push([
      { x: p.x, y: p.y },
      p.hout ? { x: p.x + p.hout.x, y: p.y + p.hout.y } : { x: p.x, y: p.y },
      q.hin ? { x: q.x + q.hin.x, y: q.y + q.hin.y } : { x: q.x, y: q.y },
      { x: q.x, y: q.y },
    ]);
  }
  return out;
}

/** Points along a ring (closed rings end where they start). */
export function polyline(r: Ring, tol = 1): Vec2[] {
  const out: Vec2[] = [];
  for (const c of cubicsOf(r)) {
    const pts = flatten(c, tol);
    if (out.length) pts.shift();
    out.push(...pts);
  }
  return out;
}

/** Smooth anchors through points (Bezier fit). */
export function anchorsFrom(pts: Vec2[], err: number): Anchor[] {
  const cs = fitCurve(pts, err);
  if (!cs.length) return [];
  const out: Anchor[] = [makeAnchor(cs[0][0].x, cs[0][0].y, null, nz(cs[0][1], cs[0][0]), 'smooth')];
  cs.forEach((c, i) => {
    const next = cs[i + 1];
    out.push(makeAnchor(c[3].x, c[3].y, nz(c[2], c[3]), next ? nz(next[1], c[3]) : null, 'smooth'));
  });
  return out;
}

const nz = (h: Vec2, p: Vec2): Vec2 | null => (Math.abs(h.x - p.x) < 1e-6 && Math.abs(h.y - p.y) < 1e-6 ? null : { x: h.x - p.x, y: h.y - p.y });

export function inPoly(p: Vec2, poly: Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function distToPoly(p: Vec2, poly: Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = dx * dx + dy * dy;
    const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy));
  }
  return best;
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function boxOf(pts: Vec2[]): Box {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of pts) {
    b.minX = Math.min(b.minX, p.x);
    b.minY = Math.min(b.minY, p.y);
    b.maxX = Math.max(b.maxX, p.x);
    b.maxY = Math.max(b.maxY, p.y);
  }
  return b;
}

export interface Cover {
  poly: Vec2[];
  box: Box;
}

/**
 * Cuts the parts of a line that lie inside any of the covers (front parts).
 * Points closer than `edge` to a cover's edge count as outside, so a line that
 * runs along the edge of a front part stays. Returns the visible pieces, or the
 * ring unchanged when nothing is covered.
 */
export function hideCoveredLines(ring: Ring, covers: Cover[], edge: number): Ring[] {
  if (!covers.length) return [ring];
  const pts = polyline(ring, 1.5);
  const b = boxOf(pts);
  const near = covers.filter((c) => c.box.minX <= b.maxX && c.box.maxX >= b.minX && c.box.minY <= b.maxY && c.box.maxY >= b.minY);
  if (!near.length) return [ring];
  const hidden = pts.map((p) => near.some((c) => p.x > c.box.minX && p.x < c.box.maxX && p.y > c.box.minY && p.y < c.box.maxY && inPoly(p, c.poly) && distToPoly(p, c.poly) > edge));
  if (!hidden.some(Boolean)) return [ring];
  if (hidden.every(Boolean)) return [];
  // Runs of visible points. On a closed ring, the run that wraps round is joined.
  const runs: Vec2[][] = [];
  let cur: Vec2[] = [];
  pts.forEach((p, i) => {
    if (!hidden[i]) cur.push(p);
    else if (cur.length) {
      runs.push(cur);
      cur = [];
    }
  });
  if (cur.length) runs.push(cur);
  if (ring.closed && runs.length > 1 && !hidden[0] && !hidden[pts.length - 1]) {
    const last = runs.pop()!;
    runs[0] = [...last, ...runs[0]];
  }
  return runs.filter((r) => r.length >= 2).map((r) => ({ anchors: anchorsFrom(r, 1.5), closed: false })).filter((r) => r.anchors.length >= 2);
}

const lengthOf = (pts: Vec2[]) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p.x - pts[i - 1].x, p.y - pts[i - 1].y) : 0), 0);

/**
 * Removes stray lines: very short scribbles (shorter than `minLength`) and lines
 * that run on top of a line already kept (most of their points within `near`).
 * Returns the indexes of the lines to keep.
 */
export function dropStrayLines(lines: Vec2[][], minLength: number, near: number): number[] {
  const keep: number[] = [];
  const kept: { pts: Vec2[]; box: Box }[] = [];
  lines.forEach((pts, i) => {
    if (pts.length < 2 || lengthOf(pts) < minLength) return;
    const box = boxOf(pts);
    const samples = pts.filter((_, k) => k % Math.max(1, Math.floor(pts.length / 24)) === 0);
    const onTop = kept.some((o) => {
      if (o.box.minX - near > box.maxX || o.box.maxX + near < box.minX || o.box.minY - near > box.maxY || o.box.maxY + near < box.minY) return false;
      const hits = samples.filter((p) => o.pts.some((q, k) => k && segDist(p, o.pts[k - 1], q) < near)).length;
      return hits >= samples.length * 0.85;
    });
    if (onTop) return;
    keep.push(i);
    kept.push({ pts, box });
  });
  return keep;
}

function segDist(p: Vec2, a: Vec2, b: Vec2) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = dx * dx + dy * dy;
  const t = l ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0;
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Drawing order of parts: biggest outline first, then the parts inside it, top to bottom. */
export function orderParts(boxes: Box[]): number[] {
  const items = boxes.map((b, i) => ({ id: String(i), b, area: Math.max(1, (b.maxX - b.minX) * (b.maxY - b.minY)) }));
  return smartOrder(items).map(Number);
}

// ---------------------------------------------------------------- colours from the picture

export interface Picture {
  data: Uint8ClampedArray | number[];
  width: number;
  height: number;
}

/** Box of the drawing in a picture: pixels that differ from the corner (paper) colour. */
export function pictureBox(img: Picture): Box | null {
  const { data, width: W, height: H } = img;
  const paper = [data[0], data[1], data[2]];
  const opaque = data[3] > 250;
  let b: Box | null = null;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const content = opaque ? data[i + 3] > 8 && Math.abs(data[i] - paper[0]) + Math.abs(data[i + 1] - paper[1]) + Math.abs(data[i + 2] - paper[2]) > 40 : data[i + 3] > 8;
      if (!content) continue;
      if (!b) b = { minX: x, minY: y, maxX: x, maxY: y };
      else {
        b.minX = Math.min(b.minX, x);
        b.maxX = Math.max(b.maxX, x);
        b.minY = Math.min(b.minY, y);
        b.maxY = Math.max(b.maxY, y);
      }
    }
  return b;
}

/**
 * Reads each colour part's colour from the picture. `shapes` are the colour
 * parts in painting order (later = on top). The drawing's box is laid over the
 * picture's box. For each part, only the pixels not covered by a later part
 * count, dark outline pixels are left out (unless the part is dark), and the
 * most common colour wins. Returns one #rrggbb (or null when unsure) per shape.
 */
export function coloursFromPicture(shapes: Vec2[][], img: Picture): (string | null)[] {
  const pb = pictureBox(img);
  const all = shapes.flat();
  if (!pb || !all.length) return shapes.map(() => null);
  const db = boxOf(all);
  const sx = (pb.maxX - pb.minX) / Math.max(1e-6, db.maxX - db.minX);
  const sy = (pb.maxY - pb.minY) / Math.max(1e-6, db.maxY - db.minY);
  const covers = shapes.map((poly) => ({ poly, box: boxOf(poly) }));
  return covers.map((c, i) => {
    const w = c.box.maxX - c.box.minX;
    const h = c.box.maxY - c.box.minY;
    const step = Math.max(1, Math.sqrt((w * h) / 900));
    const bins = new Map<number, { n: number; r: number; g: number; b: number }>();
    let total = 0;
    let dark = 0;
    const darkBins = new Map<number, { n: number; r: number; g: number; b: number }>();
    for (let y = c.box.minY + step / 2; y < c.box.maxY; y += step)
      for (let x = c.box.minX + step / 2; x < c.box.maxX; x += step) {
        const p = { x, y };
        if (!inPoly(p, c.poly)) continue;
        if (covers.slice(i + 1).some((o) => x > o.box.minX && x < o.box.maxX && y > o.box.minY && y < o.box.maxY && inPoly(p, o.poly))) continue;
        const px = Math.round(pb.minX + (x - db.minX) * sx);
        const py = Math.round(pb.minY + (y - db.minY) * sy);
        if (px < 0 || py < 0 || px >= img.width || py >= img.height) continue;
        const k = (py * img.width + px) * 4;
        const a = img.data[k + 3] / 255;
        const r = img.data[k] * a + 255 * (1 - a);
        const g = img.data[k + 1] * a + 255 * (1 - a);
        const bl = img.data[k + 2] * a + 255 * (1 - a);
        total++;
        const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (bl >> 5);
        const isDark = Math.max(r, g, bl) < 70;
        if (isDark) dark++;
        const m = isDark ? darkBins : bins;
        const e = m.get(key) ?? { n: 0, r: 0, g: 0, b: 0 };
        e.n++;
        e.r += r;
        e.g += g;
        e.b += bl;
        m.set(key, e);
      }
    if (total < 4) return null;
    // A part that is mostly dark in the picture is dark (a black mask, a pupil); otherwise outlines are ignored.
    const pool = dark > total * 0.6 || !bins.size ? darkBins : bins;
    let best: { n: number; r: number; g: number; b: number } | null = null;
    for (const e of pool.values()) if (!best || e.n > best.n) best = e;
    if (!best) return null;
    const hex = (v: number) => Math.round(v / best!.n).toString(16).padStart(2, '0');
    return `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`;
  });
}
