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

export const ownHandOf = (doc: Pick<ProjectDocument, 'theme'>): OwnHand | null => {
  const h = doc.theme?.ownHand;
  return h && h.on && h.frames.length ? h : null;
};

/** Which picture shows at time t. */
export function ownHandFrame(h: OwnHand, t: number): number {
  return h.fps > 0 && h.frames.length > 1 ? Math.floor(Math.max(0, t) * h.fps + 1e-6) % h.frames.length : 0;
}

/** The hand picture with its pen tip at `p`. */
export function ownHandMarkup(doc: Pick<ProjectDocument, 'theme' | 'canvas'>, p: Vec2, t: number): string {
  const h = ownHandOf(doc);
  if (!h) return '';
  const i = ownHandFrame(h, t);
  const tip = h.tips[i] ?? h.tips[0] ?? { x: 0, y: 1 };
  const H = Math.max(0.05, h.size) * doc.canvas.height * (h.grow ?? 1);
  const W = H * (h.aspect || 1);
  const x = p.x - tip.x * W;
  const y = p.y - tip.y * H;
  return `<image href="${h.frames[i]}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${W.toFixed(1)}" height="${H.toFixed(1)}" preserveAspectRatio="none" pointer-events="none" data-own-hand="${i}"/>`;
}
