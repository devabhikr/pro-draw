/**
 * Dot to dot: the big outline lines wait as black numbered dots (1, 2, 3…).
 * The pen joins them in order, and each dot lights up when the pen reaches it.
 */
import type { Id, Layer, PathObject, ProjectDocument, Vec2 } from '@/types/document';
import type { DrawAnimation } from '@/types/document';

export const dotNumbersOn = (doc: Pick<ProjectDocument, 'theme'>) => !!doc.theme?.dashed && !!doc.theme?.dotNumbers;
/** How many numbers in the whole picture (about). */
export const DOT_COUNT = 20;

export interface Dot {
  /** Where along the line (0..1 of its whole length). */
  f: number;
  p: Vec2;
  n: number;
  /** Where the number sits (pushed away from the picture's middle). */
  label: Vec2;
}

interface Ring {
  pts: Vec2[];
  cum: number[];
  length: number;
}

const cache = new WeakMap<Layer, { objects: ProjectDocument['objects']; theme: ProjectDocument['theme']; plan: Map<Id, Dot[]> }>();

const along = (r: Ring, d: number): Vec2 => {
  let i = 1;
  while (i < r.cum.length - 1 && r.cum[i] < d) i++;
  const a = r.pts[i - 1] ?? r.pts[0];
  const b = r.pts[i] ?? a;
  const seg = r.cum[i] - r.cum[i - 1] || 1;
  const t = Math.max(0, Math.min(1, (d - r.cum[i - 1]) / seg));
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
};

/**
 * The numbered dots of a line layer, by shape. The longest lines get numbers
 * (lines at least a third as long as the longest one), in drawing order.
 */
export function dotPlan(doc: ProjectDocument, layer: Layer & { drawAnim: DrawAnimation }, order: Id[], ringsOf: (o: PathObject) => Ring[]): Map<Id, Dot[]> {
  const hit = cache.get(layer);
  if (hit && hit.objects === doc.objects && hit.theme === doc.theme) return hit.plan;
  const plan = new Map<Id, Dot[]>();
  if (!layer.drawAnim.colourOnly) {
    const lens = order.map((id) => {
      const o = doc.objects[id] as PathObject | undefined;
      const rings = o && o.geometry ? ringsOf(o) : [];
      return { id, o, rings, len: rings.reduce((n, r) => n + r.length, 0) };
    });
    const max = Math.max(0, ...lens.map((x) => x.len));
    const picked = lens.filter((x) => x.o && x.len > 0 && x.len >= max / 3);
    const sum = picked.reduce((n, x) => n + x.len, 0);
    const want = Math.max(4, Math.min(60, Math.round(doc.theme?.dotCount ?? DOT_COUNT)));
    const step = Math.max(sum / want, doc.canvas.width * 0.02);
    // The middle of the numbered lines, to put the numbers on the outside.
    let cx = 0;
    let cy = 0;
    let k = 0;
    for (const x of picked)
      for (const r of x.rings)
        for (const p of r.pts) {
          cx += p.x;
          cy += p.y;
          k++;
        }
    cx /= k || 1;
    cy /= k || 1;
    const gap = doc.canvas.width * 0.016;
    let n = 1;
    for (const x of picked) {
      const dots: Dot[] = [];
      let before = 0;
      for (const r of x.rings) {
        const closed = r.pts.length > 2 && Math.hypot(r.pts[0].x - r.pts[r.pts.length - 1].x, r.pts[0].y - r.pts[r.pts.length - 1].y) < 2;
        const count = Math.max(2, Math.round(r.length / step));
        const last = closed ? count - 1 : count;
        for (let i = 0; i <= last; i++) {
          const d = (r.length * i) / count;
          const p = along(r, d);
          const dx = p.x - cx;
          const dy = p.y - cy;
          const l = Math.hypot(dx, dy) || 1;
          dots.push({ f: (before + d) / x.len, p, n: n++, label: { x: p.x + (dx / l) * gap, y: p.y + (dy / l) * gap } });
        }
        before += r.length;
      }
      plan.set(x.id, dots);
    }
  }
  cache.set(layer, { objects: doc.objects, theme: doc.theme, plan });
  return plan;
}

const n1 = (v: number) => v.toFixed(1);

/** The dots of one line at drawing progress `draw` (0..1). The next dot to reach gently pulses. */
export function dotsMarkup(doc: ProjectDocument, dots: Dot[], draw: number, t: number): string {
  const W = doc.canvas.width;
  const r = W * 0.0045;
  const fs = W * 0.016;
  let s = '<g class="dot-numbers" pointer-events="none">';
  let next = true;
  for (const d of dots) {
    const reached = draw >= d.f - 1e-4 && draw > 0;
    let rr = r;
    let fill = '#222';
    if (reached) {
      fill = '#e63946';
      rr = r * 1.25;
    } else if (next && draw > 0) {
      rr = r * (1.2 + 0.35 * Math.sin(t * 9));
      next = false;
    }
    s += `<circle cx="${n1(d.p.x)}" cy="${n1(d.p.y)}" r="${n1(rr)}" fill="${fill}"/>`;
    s += `<text x="${n1(d.label.x)}" y="${n1(d.label.y)}" font-family="Fredoka, 'Comic Sans MS', sans-serif" font-weight="700" font-size="${n1(fs)}" text-anchor="middle" dominant-baseline="central" fill="${reached ? '#e63946' : '#333'}" stroke="#fff" stroke-width="${n1(fs * 0.18)}" paint-order="stroke">${d.n}</text>`;
  }
  return s + '</g>';
}
