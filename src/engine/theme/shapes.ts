/**
 * "Shapes" video: when a part that is a clear shape (circle, oval, triangle,
 * square, rectangle, star, pentagon, hexagon) is drawn for the first time, it
 * glows and its name pops up ("Circle!") with a ding while the drawing waits.
 * At the end a card shows all the shapes: "Shapes we drew!".
 * Everything is worked out from the time, so play, scrub and video export match.
 */
import type { ProjectDocument, Vec2 } from '@/types/document';

export type ShapeKind = 'circle' | 'oval' | 'triangle' | 'square' | 'rectangle' | 'star' | 'pentagon' | 'hexagon';

/** Seconds the drawing waits while a new shape's name shows. */
export const SHAPE_HOLD = 1.6;
export const SHAPE_RECAP_PER = 0.8;
export const SHAPE_RECAP_TAIL = 1.8;

export const shapesOn = (doc: Pick<ProjectDocument, 'theme'>) => !!doc.theme?.shapes;

const NAMES: Record<ShapeKind, [string, string]> = {
  circle: ['circle', 'गोला'],
  oval: ['oval', 'अंडाकार'],
  triangle: ['triangle', 'त्रिभुज'],
  square: ['square', 'वर्ग'],
  rectangle: ['rectangle', 'आयत'],
  star: ['star', 'तारा'],
  pentagon: ['pentagon', 'पंचभुज'],
  hexagon: ['hexagon', 'षट्भुज'],
};

/** The name of a shape (for the screen and the story). */
export const shapeName = (k: ShapeKind, lang: 'en' | 'hi') => NAMES[k][lang === 'hi' ? 1 : 0];

// ---------------------------------------------------------------- finding shapes

function area(p: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const q = p[(i + 1) % p.length];
    a += p[i].x * q.y - q.x * p[i].y;
  }
  return Math.abs(a) / 2;
}

function perimeter(p: Vec2[]): number {
  let l = 0;
  for (let i = 0; i < p.length; i++) l += Math.hypot(p[(i + 1) % p.length].x - p[i].x, p[(i + 1) % p.length].y - p[i].y);
  return l;
}

function hull(points: Vec2[]): Vec2[] {
  const p = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (p.length < 3) return p;
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vec2[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Vec2[] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

function rdp(p: Vec2[], eps: number): Vec2[] {
  if (p.length < 3) return p;
  const a = p[0];
  const b = p[p.length - 1];
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  let far = 0;
  let at = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = Math.abs((b.x - a.x) * (a.y - p[i].y) - (a.x - p[i].x) * (b.y - a.y)) / len;
    if (d > far) {
      far = d;
      at = i;
    }
  }
  if (far <= eps) return [a, b];
  return [...rdp(p.slice(0, at + 1), eps).slice(0, -1), ...rdp(p.slice(at), eps)];
}

/** Corners of a closed outline, simplified (start point chosen far from a corner-free spot). */
function corners(p: Vec2[], eps: number): Vec2[] {
  // Start at the point farthest from the centre, so a corner is the start.
  const c = p.reduce((s, q) => ({ x: s.x + q.x / p.length, y: s.y + q.y / p.length }), { x: 0, y: 0 });
  let s = 0;
  p.forEach((q, i) => {
    if (Math.hypot(q.x - c.x, q.y - c.y) > Math.hypot(p[s].x - c.x, p[s].y - c.y)) s = i;
  });
  const ring = [...p.slice(s), ...p.slice(0, s), p[s]];
  // Split at the point farthest from the start (a closed ring has the same start and end).
  let m = 1;
  ring.forEach((q, i) => {
    if (Math.hypot(q.x - ring[0].x, q.y - ring[0].y) > Math.hypot(ring[m].x - ring[0].x, ring[m].y - ring[0].y)) m = i;
  });
  const out = [...rdp(ring.slice(0, m + 1), eps).slice(0, -1), ...rdp(ring.slice(m), eps).slice(0, -1)];
  // Drop nearly straight joins.
  return out.filter((q, i) => {
    const a = out[(i - 1 + out.length) % out.length];
    const b = out[(i + 1) % out.length];
    const v1 = { x: q.x - a.x, y: q.y - a.y };
    const v2 = { x: b.x - q.x, y: b.y - q.y };
    const ang = Math.abs(Math.atan2(v1.x * v2.y - v1.y * v2.x, v1.x * v2.x + v1.y * v2.y));
    return ang > 0.3;
  });
}

/** What clear shape a closed outline is (null when it is not a simple shape). */
export function shapeKind(pts: Vec2[]): ShapeKind | null {
  if (pts.length < 3) return null;
  const p = Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) < 1e-6 ? pts.slice(0, -1) : pts;
  const A = area(p);
  if (A < 1) return null;
  const P = perimeter(p);
  const round = (4 * Math.PI * A) / (P * P);
  const solid = A / (area(hull(p)) || 1);
  // Long and short axes (from how the outline spreads).
  const mx = p.reduce((s, q) => s + q.x, 0) / p.length;
  const my = p.reduce((s, q) => s + q.y, 0) / p.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  p.forEach((q) => {
    sxx += (q.x - mx) ** 2;
    syy += (q.y - my) ** 2;
    sxy += (q.x - mx) * (q.y - my);
  });
  const tr = sxx + syy;
  const det = Math.sqrt(Math.max(0, ((sxx - syy) / 2) ** 2 + sxy * sxy));
  const aspect = Math.sqrt((tr / 2 + det) / Math.max(1e-9, tr / 2 - det));
  const ang = Math.atan2(2 * sxy, sxx - syy) / 2 + Math.PI / 2; // short axis
  const proj = p.map((q) => (q.x - mx) * Math.cos(ang) + (q.y - my) * Math.sin(ang));
  const minor = Math.max(...proj) - Math.min(...proj);

  // Smooth outline: the direction never turns sharply.
  const smooth = (() => {
    const cum = [0];
    for (let i = 1; i <= p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i % p.length].x - p[i - 1].x, p[i % p.length].y - p[i - 1].y));
    const span = P * 0.04;
    const at = (d: number) => {
      const t = ((d % P) + P) % P;
      let i = 1;
      while (i < cum.length - 1 && cum[i] < t) i++;
      const a = p[i - 1];
      const b = p[i % p.length];
      const f = (t - cum[i - 1]) / (cum[i] - cum[i - 1] || 1);
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    };
    let worst = 0;
    for (let k = 0; k < 72; k++) {
      const d = (k / 72) * P;
      const a = at(d - span);
      const b = at(d);
      const c = at(d + span);
      const t1 = Math.atan2(b.y - a.y, b.x - a.x);
      const t2 = Math.atan2(c.y - b.y, c.x - b.x);
      let turn = Math.abs(t2 - t1);
      if (turn > Math.PI) turn = 2 * Math.PI - turn;
      worst = Math.max(worst, turn);
    }
    return worst < (50 * Math.PI) / 180;
  })();
  if (smooth) {
    if (solid < 0.96) return null;
    if (aspect < 1.18 && round > 0.88) return 'circle';
    if (aspect >= 1.18 && aspect < 3 && round > 0.6) return 'oval';
    return null;
  }

  const c = corners(p, Math.max(1, minor * 0.05));
  const n = c.length;
  // The corners must follow the outline closely (no rounded corners or bumps).
  const fit = area(c) / A;
  if (fit < 0.88 || fit > 1.08) return null;
  const sides = c.map((q, i) => Math.hypot(c[(i + 1) % n].x - q.x, c[(i + 1) % n].y - q.y));
  const even = Math.max(...sides) / Math.max(1e-6, Math.min(...sides));
  if (n === 10 && solid > 0.35 && solid < 0.8) {
    const r = c.map((q) => Math.hypot(q.x - mx, q.y - my));
    const outer = r.filter((_, i) => i % 2 === 0);
    const inner = r.filter((_, i) => i % 2 === 1);
    const spread = (xs: number[]) => Math.max(...xs) / Math.max(1e-6, Math.min(...xs));
    return spread(outer) < 1.3 && spread(inner) < 1.3 && even < 1.5 ? 'star' : null;
  }
  if (solid < 0.95) return null;
  if (n === 3) return even < 3 ? 'triangle' : null;
  if (n === 4) {
    // Four right angles: a square or a rectangle.
    for (let i = 0; i < 4; i++) {
      const a = c[(i + 3) % 4];
      const b = c[i];
      const d = c[(i + 1) % 4];
      const v1 = { x: a.x - b.x, y: a.y - b.y };
      const v2 = { x: d.x - b.x, y: d.y - b.y };
      const cos = (v1.x * v2.x + v1.y * v2.y) / ((Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y)) || 1);
      if (Math.abs(cos) > 0.2) return null;
    }
    return even < 1.15 ? 'square' : even < 8 ? 'rectangle' : null;
  }
  if (n === 5 && even < 1.5) return 'pentagon';
  if (n === 6 && even < 1.5) return 'hexagon';
  return null;
}

// ---------------------------------------------------------------- drawing

const n1 = (v: number) => v.toFixed(1);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const FONT = `font-family="'Comic Sans MS','Chalkboard SE','Baloo 2','Trebuchet MS',sans-serif" font-weight="900"`;
const popScale = (k: number, len = 0.3) => (k <= 0 ? 0 : k < len ? Math.sin((k / len) * Math.PI * 0.75) * 1.25 : 1);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The shape's name over it. `k`: seconds since it shows. */
export function shapeLabelMarkup(doc: ProjectDocument, p: Vec2, u: number, k: number, until: number, kind: ShapeKind): string {
  if (k < 0 || k > until) return '';
  const lang = doc.story?.lang ?? 'en';
  const name = lang === 'en' ? `${cap(shapeName(kind, lang))}!` : `${shapeName(kind, lang)}!`;
  const sc = popScale(k) * (1 - clamp01((k - until + 0.3) / 0.3));
  const size = u * 0.9;
  const half = name.length * size * 0.3 + u * 0.2;
  const x = Math.max(half, Math.min(doc.canvas.width - half, p.x));
  const y = Math.max(size * 0.8, p.y);
  return `<g class="shape-name" pointer-events="none" transform="translate(${n1(x)} ${n1(y)}) rotate(${(Math.sin(k * 5) * 4).toFixed(1)}) scale(${sc.toFixed(3)})"><text text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(size)}" fill="#1982c4" stroke="#ffffff" stroke-width="${n1(size * 0.14)}" stroke-linejoin="round" paint-order="stroke">${name}</text></g>`;
}

/** A small picture of a shape, centred at 0,0 with size r. */
export function shapeIcon(kind: ShapeKind, r: number, fill: string): string {
  const poly = (n: number, rot = -Math.PI / 2, rr = (_i: number) => r) =>
    Array.from({ length: n }, (_, i) => {
      const a = rot + (i / n) * Math.PI * 2;
      return `${n1(Math.cos(a) * rr(i))},${n1(Math.sin(a) * rr(i))}`;
    }).join(' ');
  const st = `fill="${fill}" stroke="#3a3a4a" stroke-width="${n1(r * 0.08)}" stroke-linejoin="round"`;
  switch (kind) {
    case 'circle':
      return `<circle r="${n1(r)}" ${st}/>`;
    case 'oval':
      return `<ellipse rx="${n1(r * 1.25)}" ry="${n1(r * 0.75)}" ${st}/>`;
    case 'square':
      return `<rect x="${n1(-r * 0.85)}" y="${n1(-r * 0.85)}" width="${n1(r * 1.7)}" height="${n1(r * 1.7)}" ${st}/>`;
    case 'rectangle':
      return `<rect x="${n1(-r * 1.2)}" y="${n1(-r * 0.7)}" width="${n1(r * 2.4)}" height="${n1(r * 1.4)}" ${st}/>`;
    case 'triangle':
      return `<polygon points="${poly(3, -Math.PI / 2)}" transform="translate(0 ${n1(r * 0.15)})" ${st}/>`;
    case 'pentagon':
      return `<polygon points="${poly(5)}" ${st}/>`;
    case 'hexagon':
      return `<polygon points="${poly(6, 0)}" ${st}/>`;
    case 'star':
      return `<polygon points="${poly(10, -Math.PI / 2, (i) => (i % 2 ? r * 0.45 : r))}" ${st}/>`;
  }
}

export const shapeRecapLen = (n: number) => (n ? n * SHAPE_RECAP_PER + SHAPE_RECAP_TAIL : 0);

/** "Shapes we drew!": each shape with its name, popping in. `k`: seconds since it starts. */
export function shapeRecapMarkup(doc: ProjectDocument, kinds: ShapeKind[], k: number): string {
  const len = shapeRecapLen(kinds.length);
  if (!kinds.length || k < 0 || k > len) return '';
  const { width: W, height: H } = doc.canvas;
  const u = Math.min(W, H);
  const lang = doc.story?.lang ?? 'en';
  const show = popScale(k, 0.35) * (1 - clamp01((k - len + 0.4) / 0.4));
  const per = Math.min(u * 0.24, (W * 0.86) / kinds.length);
  const cardW = Math.max(u * 0.75, per * kinds.length + u * 0.08);
  const cardH = u * 0.46;
  const title = lang === 'hi' ? 'हमने ये आकार बनाए!' : 'Shapes we drew!';
  const colours = ['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#6a4c93', '#ff924c'];
  let s = `<g class="shape-recap" pointer-events="none" transform="translate(${n1(W / 2)} ${n1(H / 2)}) scale(${show.toFixed(3)})">`;
  s += `<rect x="${n1(-cardW / 2)}" y="${n1(-cardH / 2)}" width="${n1(cardW)}" height="${n1(cardH)}" rx="${n1(u * 0.04)}" fill="#ffffff" stroke="#8ac926" stroke-width="${n1(u * 0.008)}" opacity="0.96"/>`;
  s += `<text y="${n1(-cardH * 0.33)}" text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(u * 0.06)}" fill="#2f8f2f">${title}</text>`;
  kinds.forEach((kind, i) => {
    const kk = k - 0.4 - i * SHAPE_RECAP_PER;
    if (kk < 0) return;
    const pop = popScale(kk) * (1 + 0.05 * Math.sin(kk * 7));
    const x = per * (i + 0.5) - (per * kinds.length) / 2;
    const r = Math.min(per * 0.26, u * 0.05);
    const name = cap(shapeName(kind, lang));
    s += `<g transform="translate(${n1(x)} 0) scale(${pop.toFixed(3)})">${shapeIcon(kind, r, colours[i % colours.length])}`;
    s += `<text y="${n1(r + u * 0.055)}" text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(Math.min(u * 0.038, (per * 0.92) / Math.max(4, name.length * 0.56)))}" fill="#3a3a4a">${name}</text></g>`;
  });
  return s + '</g>';
}
