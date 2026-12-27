/**
 * The painter video over time: where the picture and the paint pots are on the page, and where the
 * brush is at any moment. Plain numbers only; services/painter.ts draws it.
 */
import type { PainterSettings, ProjectDocument } from '@/types/document';
import { lab, labDist, type Rgb } from './grid';
import type { PaintPlan } from './plan';

/** Seconds: before the first stroke, at the end for the finished picture, and the soft change to the exact picture. */
export const PAINT_START = 0.6;
export const PAINT_HOLD = 3;
export const PAINT_BLEND = 0.6;
/** Longest video made without asking, seconds. */
const AUTO_MAX = 120;

export const painterOn = (doc: Pick<ProjectDocument, 'painter'>) => !!doc.painter?.src;

export interface PainterLayout {
  /** The picture on the page (document px) and page px per plan px. */
  x: number;
  y: number;
  w: number;
  h: number;
  scale: number;
  pots: { x: number; y: number; r: number; colour: Rgb }[];
  /** Box behind the pots. */
  tray: { x: number; y: number; w: number; h: number } | null;
  margin: number;
}

/** The paints used, without near twins (at most ten), and which one each part takes. */
export function potsOf(plan: PaintPlan): { colours: Rgb[]; of: number[] } {
  const colours: Rgb[] = [];
  const of = plan.parts.map((p) => {
    const c = lab(...p.colour);
    let best = -1;
    let d = Infinity;
    colours.forEach((k, i) => {
      const e = labDist(lab(...k), c);
      if (e < d) (d = e), (best = i);
    });
    if (best >= 0 && (d < 6 || colours.length >= 10)) return best;
    colours.push(p.colour);
    return colours.length - 1;
  });
  return { colours, of };
}

/** Pots above the picture on a tall page, beside it on a wide one. `framed`: the theme has a frame to stay inside. */
export function layoutPainter(page: { width: number; height: number }, plan: PaintPlan, withPots: boolean, framed = false): PainterLayout {
  const { width: W, height: H } = page;
  const m = Math.min(W, H) * (framed ? 0.075 : 0.035);
  const { colours } = potsOf(plan);
  const wide = W > H;
  const n = colours.length;
  const band = withPots ? Math.min(W, H) * (wide ? 0.13 : 0.15) : 0;
  const boxW = W - m * 2 - (wide && withPots ? band + m : 0);
  const boxH = H - m * 2 - (!wide && withPots ? band + m : 0);
  const scale = Math.min(boxW / plan.width, boxH / plan.height);
  const w = plan.width * scale;
  const h = plan.height * scale;
  // Pots and picture sit together in the middle of the page.
  const all = !wide && withPots ? h + band + m : h;
  const top = (H - all) / 2;
  const x = wide && withPots ? m + band + m + (boxW - w) / 2 : (W - w) / 2;
  const y = !wide && withPots ? top + band + m : (H - h) / 2;
  if (!withPots) return { x, y, w, h, scale, pots: [], tray: null, margin: m };
  const long = (wide ? H : W) - m * 2;
  const step = Math.min(band, (long * 0.94) / n);
  const r = Math.min(step * 0.41, band * 0.33);
  const tray = wide ? { x: m, y: (H - step * n) / 2 - r * 0.4, w: band, h: step * n + r * 0.8 } : { x: (W - step * n) / 2 - r * 0.4, y: top, w: step * n + r * 0.8, h: band };
  const pots = colours.map((colour, i) => {
    const at = (i + 0.5) * step;
    return wide ? { x: m + band / 2, y: (H - step * n) / 2 + at, r, colour } : { x: (W - step * n) / 2 + at, y: top + band / 2, r, colour };
  });
  return { x, y, w, h, scale, pots, tray, margin: m };
}

interface Leg {
  kind: 'go' | 'paint';
  part: number;
  t0: number;
  t1: number;
  /** Go: does the brush stop at its pot on the way? */
  pot: number;
}

export interface PainterShow {
  legs: Leg[];
  /** Seconds the painting takes at its natural speed (without start and hold). */
  natural: number;
}

export function showOf(plan: PaintPlan, withPots: boolean): PainterShow {
  const { of } = potsOf(plan);
  const legs: Leg[] = [];
  let t = 0;
  let last = -1;
  plan.parts.forEach((p, i) => {
    const pot = withPots && of[i] !== last ? of[i] : -1;
    const go = pot >= 0 ? 1.25 : i ? 0.45 : 0.6;
    legs.push({ kind: 'go', part: i, t0: t, t1: t + go, pot });
    t += go;
    legs.push({ kind: 'paint', part: i, t0: t, t1: t + p.length, pot: -1 });
    t += p.length;
    last = of[i];
  });
  return { legs, natural: t };
}

/** Video length: what the person picked, else the natural length (long ones are sped up). */
export function painterSeconds(show: PainterShow, wanted: number): number {
  const all = show.natural + PAINT_START + PAINT_HOLD;
  return Math.round((wanted > 0 ? Math.max(8, wanted) : Math.min(AUTO_MAX, all)) * 10) / 10;
}

export interface BrushAt {
  /** Page px of the brush hair, lift 0..1, lean in degrees, part whose paint and size it has. */
  x: number;
  y: number;
  lift: number;
  lean: number;
  part: number;
}

export interface Moment {
  /** Parts before this one are done. */
  part: number;
  /** Seconds into the part's own time (-1: not started). */
  at: number;
  brush: BrushAt | null;
  /** 0..1: change to the exact picture at the end. */
  blend: number;
}

const ease = (u: number) => u * u * (3 - 2 * u);
const mix = (a: number, b: number, u: number) => a + (b - a) * u;

/** The painting at a time of the video. */
export function momentAt(plan: PaintPlan, show: PainterShow, lay: PainterLayout, settings: Pick<PainterSettings, 'seconds'>, time: number, page: { width: number; height: number }): Moment {
  const n = plan.parts.length;
  if (!n) return { part: 0, at: -1, brush: null, blend: 1 };
  const room = Math.max(1, settings.seconds - PAINT_START - PAINT_HOLD);
  const t = ((time - PAINT_START) * show.natural) / room;
  const place = (part: number, row: number) => {
    const p = plan.parts[part];
    return { x: lay.x + p.path[row * 4 + 1] * lay.scale, y: lay.y + p.path[row * 4 + 2] * lay.scale, lift: p.path[row * 4 + 3], lean: p.lean[row] };
  };
  const rows = (part: number) => plan.parts[part].lean.length;
  const away = { x: page.width * 1.12, y: page.height * 0.5, lift: 1, lean: 34 };
  if (t < 0) return { part: 0, at: -1, brush: null, blend: 0 };
  if (t >= show.natural) {
    const s = time - PAINT_START - room;
    const u = ease(Math.min(1, s / 0.9));
    const a = place(n - 1, rows(n - 1) - 1);
    return { part: n, at: 0, brush: s < 0.9 ? { x: mix(a.x, away.x, u), y: mix(a.y, away.y, u), lift: Math.min(1, u * 4), lean: a.lean, part: n - 1 } : null, blend: ease(Math.min(1, s / PAINT_BLEND)) };
  }
  const leg = show.legs.find((l) => t < l.t1) ?? show.legs[show.legs.length - 1];
  const i = leg.part;
  if (leg.kind === 'go') {
    const a = i ? place(i - 1, rows(i - 1) - 1) : away;
    const b = place(i, 0);
    const u = (t - leg.t0) / (leg.t1 - leg.t0);
    if (leg.pot < 0) {
      const e = ease(u);
      return { part: i, at: -1, brush: { x: mix(a.x, b.x, e), y: mix(a.y, b.y, e), lift: Math.pow(Math.sin(Math.PI * u), 0.6), lean: mix(a.lean, b.lean, e), part: i }, blend: 0 };
    }
    const pot = lay.pots[leg.pot];
    const dip = { x: pot.x, y: pot.y + pot.r * 0.2 };
    if (u < 0.42) {
      const e = ease(u / 0.42);
      return { part: i, at: -1, brush: { x: mix(a.x, dip.x, e), y: mix(a.y, dip.y, e), lift: Math.min(1, u * 12) * (1 - 0.85 * ease(Math.max(0, (u / 0.42) * 2 - 1))), lean: mix(a.lean, 34, e), part: Math.max(0, i - 1) }, blend: 0 };
    }
    if (u < 0.6) {
      const v = (u - 0.42) / 0.18;
      return { part: i, at: -1, brush: { x: dip.x + Math.sin(v * 2 * Math.PI) * pot.r * 0.18, y: dip.y + Math.sin(v * Math.PI) * pot.r * 0.1, lift: 0.1, lean: 34, part: i }, blend: 0 };
    }
    const e = ease((u - 0.6) / 0.4);
    return { part: i, at: -1, brush: { x: mix(dip.x, b.x, e), y: mix(dip.y, b.y, e), lift: Math.pow(Math.sin(Math.PI * Math.min(1, (u - 0.6) / 0.4)), 0.6), lean: mix(34, b.lean, e), part: i }, blend: 0 };
  }
  const at = t - leg.t0;
  const p = plan.parts[i];
  let lo = 0;
  let hi = rows(i) - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (p.path[m * 4] <= at) lo = m;
    else hi = m;
  }
  const a = place(i, lo);
  const b = place(i, hi);
  const u = Math.max(0, Math.min(1, (at - p.path[lo * 4]) / Math.max(1e-6, p.path[hi * 4] - p.path[lo * 4])));
  return { part: i, at, brush: { x: mix(a.x, b.x, u), y: mix(a.y, b.y, u), lift: mix(a.lift, b.lift, u), lean: mix(a.lean, b.lean, u), part: i }, blend: 0 };
}
