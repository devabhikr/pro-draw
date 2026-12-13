/**
 * Pictures for the real hand: a "topper" that stands on the end of the pen,
 * and your own picture of a whole pen. Both are made small and kept as PNG
 * data URLs, so they save with the project and work offline. For a pen
 * picture, the two ends of the pen are found by themselves, and the thinner
 * end is taken as the tip (you can tap the other end to swap).
 */
import type { RealHand, Vec2 } from '@/types/document';

async function small(file: File, max: number): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  return c;
}

/** The picture cut down to where it is not see-through. */
function trimmed(c: HTMLCanvasElement): HTMLCanvasElement {
  const { width: w, height: h } = c;
  const d = c.getContext('2d')!.getImageData(0, 0, w, h).data;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (d[(y * w + x) * 4 + 3] > 24) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return c;
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d')!.drawImage(c, -x0, -y0);
  return out;
}

/** A picture that stands on the end of the pen. */
export async function loadTopper(file: File): Promise<Pick<RealHand, 'topper' | 'topperAspect'>> {
  const c = trimmed(await small(file, 256));
  return { topper: c.toDataURL('image/png'), topperAspect: c.width / c.height };
}

/** Solid points of a picture (alpha, or not-white when it has no see-through parts). */
function solidPoints(img: ImageData): Vec2[] {
  const { width: w, height: h, data } = img;
  let seeThrough = false;
  for (let i = 3; i < data.length; i += 16) if (data[i] < 200) seeThrough = true;
  const pts: Vec2[] = [];
  const step = Math.max(1, Math.round(Math.max(w, h) / 160));
  for (let y = 0; y < h; y += step)
    for (let x = 0; x < w; x += step) {
      const i = (y * w + x) * 4;
      const solid = seeThrough ? data[i + 3] > 128 : data[i] + data[i + 1] + data[i + 2] < 700;
      if (solid) pts.push({ x, y });
    }
  return pts;
}

/**
 * The two ends of a pen in a picture (pixels): along its long side. The
 * thinner end comes first (the tip).
 */
export function penEnds(img: ImageData): [Vec2, Vec2] {
  const pts = solidPoints(img);
  if (pts.length < 2) return [{ x: 0, y: img.height }, { x: img.width, y: 0 }];
  let mx = 0;
  let my = 0;
  for (const p of pts) {
    mx += p.x;
    my += p.y;
  }
  mx /= pts.length;
  my /= pts.length;
  let sxx = 0;
  let syy = 0;
  let sxy = 0;
  for (const p of pts) {
    sxx += (p.x - mx) ** 2;
    syy += (p.y - my) ** 2;
    sxy += (p.x - mx) * (p.y - my);
  }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ax = Math.cos(ang);
  const ay = Math.sin(ang);
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of pts) {
    const s = (p.x - mx) * ax + (p.y - my) * ay;
    lo = Math.min(lo, s);
    hi = Math.max(hi, s);
  }
  const band = (hi - lo) * 0.1;
  let nLo = 0;
  let nHi = 0;
  for (const p of pts) {
    const s = (p.x - mx) * ax + (p.y - my) * ay;
    if (s < lo + band) nLo++;
    if (s > hi - band) nHi++;
  }
  const a = { x: mx + ax * lo, y: my + ay * lo };
  const b = { x: mx + ax * hi, y: my + ay * hi };
  return nLo <= nHi ? [a, b] : [b, a];
}

/** Your own picture of a whole pen. */
export async function loadPenPicture(file: File): Promise<NonNullable<RealHand['penPicture']>> {
  const c = trimmed(await small(file, 512));
  const [tip, end] = penEnds(c.getContext('2d')!.getImageData(0, 0, c.width, c.height));
  return { src: c.toDataURL('image/png'), width: c.width, height: c.height, tip: { x: tip.x / c.width, y: tip.y / c.height }, end: { x: end.x / c.width, y: end.y / c.height } };
}

/** Tapped near the far end: swap the ends, so that end becomes the tip. */
export function tapPenTip(pp: NonNullable<RealHand['penPicture']>, at: Vec2): NonNullable<RealHand['penPicture']> {
  const d = (p: Vec2) => Math.hypot((p.x - at.x) * pp.width, (p.y - at.y) * pp.height);
  return d(pp.end) < d(pp.tip) ? { ...pp, tip: pp.end, end: pp.tip } : pp;
}
