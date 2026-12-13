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
  const box = `x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${W.toFixed(1)}" height="${H.toFixed(1)}" preserveAspectRatio="none"`;
  const img = `<image href="${h.frames[i]}" ${box} pointer-events="none" data-own-hand="${job}-${i}"/>`;
  // A green pen in the picture: its light and shadow, tinted with the colour being used.
  const pen = h.pens?.[i];
  if (!pen) return img;
  const c = rgb(paint) ?? (job === 'line' ? [0.16, 0.16, 0.18] : [0.75, 0.75, 0.75]);
  const id = `pen-tint-${c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
  return (
    `<filter id="${id}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${c[0].toFixed(3)} 0 0 0 0 0 ${c[1].toFixed(3)} 0 0 0 0 0 ${c[2].toFixed(3)} 0 0 0 0 0 1 0"/></filter>` +
    img +
    `<image href="${pen}" ${box} filter="url(#${id})" pointer-events="none" data-own-pen="${id.slice(9)}"/>`
  );
}

/** A colour as 0..1 red, green, blue (null when it is not a plain colour). */
function rgb(c: string | null | undefined): [number, number, number] | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((c ?? '').trim());
  if (!m) return null;
  const h = m[1].length === 3 ? m[1].replace(/./g, (x) => x + x) : m[1];
  const n = parseInt(h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
