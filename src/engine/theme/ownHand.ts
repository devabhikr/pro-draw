/**
 * Your own hand: pictures (from an AI picture maker, a photo, or an animated GIF)
 * of a hand holding a pen, crayon or brush. They replace the cartoon tools: the
 * picture is placed so its pen tip is on the drawing point, and the pictures take
 * turns (slowly, by default) so the hand moves a little, like a real hand.
 */
import type { OwnHand, ProjectDocument, Vec2 } from '@/types/document';

export const OWN_HAND_SPEEDS: [string, string][] = [
  ['0', 'No shake'],
  ['2', 'Slow'],
  ['4', 'Medium'],
  ['7', 'Fast'],
];

export type HandJob = 'line' | 'colour';

/** Size of the paint blob on a colour hand's tip (part of the picture height). */
export const DEFAULT_TIP_PAINT = 0.035;

const usable = (h: OwnHand | undefined) => (h && h.on && h.frames.length ? h : null);

/** The own hand for drawing lines, or for colouring (the colour hand, else the line hand); null: cartoon tools. */
export const ownHandOf = (doc: Pick<ProjectDocument, 'theme'>, job: HandJob = 'line'): OwnHand | null =>
  job === 'colour' ? (usable(doc.theme?.ownColourHand) ?? usable(doc.theme?.ownHand)) : usable(doc.theme?.ownHand);

/** Which picture shows at time t. */
export function ownHandFrame(h: OwnHand, t: number): number {
  return h.fps > 0 && h.frames.length > 1 ? Math.floor(Math.max(0, t) * h.fps + 1e-6) % h.frames.length : 0;
}

/** The hand picture with its pen tip at `p`. */
export function ownHandMarkup(doc: Pick<ProjectDocument, 'theme' | 'canvas'>, p: Vec2, t: number, job: HandJob = 'line', paint?: string | null): string {
  const h = ownHandOf(doc, job);
  if (!h) return '';
  const i = ownHandFrame(h, t);
  const tip = h.tips[i] ?? h.tips[0] ?? { x: 0, y: 1 };
  const H = Math.max(0.05, h.size) * doc.canvas.height * (h.grow ?? 1);
  const W = H * (h.aspect || 1);
  const x = p.x - tip.x * W;
  const y = p.y - tip.y * H;
  const img = `<image href="${h.frames[i]}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${W.toFixed(1)}" height="${H.toFixed(1)}" preserveAspectRatio="none" pointer-events="none" data-own-hand="${job}-${i}"/>`;
  // A picture can't change colour, so the tip gets a blob of the paint it dipped in.
  const r = (h.tipPaint ?? DEFAULT_TIP_PAINT) * H;
  if (job !== 'colour' || !paint || r <= 0) return img;
  // A little up the pen, towards the middle of the picture.
  const cx = x + W / 2 - p.x;
  const cy = y + H / 2 - p.y;
  const l = Math.hypot(cx, cy) || 1;
  const bx = p.x + (cx / l) * r * 0.55;
  const by = p.y + (cy / l) * r * 0.55;
  const ang = (Math.atan2(cy, cx) * 180) / Math.PI;
  return (
    img +
    `<g pointer-events="none" data-tip-paint=""><ellipse cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" rx="${(r * 1.15).toFixed(1)}" ry="${(r * 0.75).toFixed(1)}" transform="rotate(${ang.toFixed(1)} ${bx.toFixed(1)} ${by.toFixed(1)})" fill="${paint}" stroke="#00000040" stroke-width="${(r * 0.08).toFixed(2)}"/>` +
    `<ellipse cx="${(bx - r * 0.3).toFixed(1)}" cy="${(by - r * 0.3).toFixed(1)}" rx="${(r * 0.35).toFixed(1)}" ry="${(r * 0.18).toFixed(1)}" fill="#ffffff" opacity="0.45"/></g>`
  );
}
