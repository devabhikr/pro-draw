/**
 * The picture's name written at the bottom, traced letter outline by letter
 * outline when the picture is finished (like "DINOSAUR" under the drawing).
 * With dashed lines on, the name waits there as dashed letters from the start.
 */
import type { ProjectDocument } from '@/types/document';
import { drawAnimTotal } from '../animation/drawAnim';
import { pictureAnswer } from './picture';
import { themeInset, themeOf } from './theme';

const n1 = (v: number) => v.toFixed(1);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const FONT = `font-family="'Comic Sans MS','Chalkboard SE','Baloo 2','Trebuchet MS',sans-serif" font-weight="900"`;

/** The name to write (empty when it is off or the picture has no real name). */
export function tracedName(doc: ProjectDocument): string {
  return themeOf(doc).traceName ? pictureAnswer(doc).toUpperCase() : '';
}

/** When the tracing starts and how long it takes, or null when there is no name. */
export function nameTraceTime(doc: ProjectDocument): { at: number; len: number } | null {
  const name = tracedName(doc);
  const total = drawAnimTotal(doc);
  if (!name || total <= 0) return null;
  return { at: total + 0.3, len: Math.min(4, 1 + name.length * 0.22) };
}

/** End of the name tracing (0 when off). */
export const nameTraceEnd = (doc: ProjectDocument) => {
  const n = nameTraceTime(doc);
  return n ? n.at + n.len : 0;
};

export function nameTraceMarkup(doc: ProjectDocument, t: number): string {
  const name = tracedName(doc);
  const time = nameTraceTime(doc);
  if (!name || !time) return '';
  const { width: W, height: H } = doc.canvas;
  const inset = themeInset(doc);
  const size = Math.min(H * 0.1, ((W - inset.left - inset.right) * 0.8) / Math.max(3, name.length * 0.68));
  const x = W / 2;
  const y = H - inset.bottom - size * 0.75;
  const k = clamp01((t - time.at) / time.len);
  const dashed = !!themeOf(doc).dashed;
  if (k <= 0 && !dashed) return '';
  // Every letter's outline draws at once along its length; then the letters fill in.
  const D = size * 5;
  const ink = '#1d1d24';
  const text = (attrs: string) => `<text x="${n1(x)}" y="${n1(y)}" text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(size)}" letter-spacing="${n1(size * 0.06)}" ${attrs}>${esc(name)}</text>`;
  let s = '';
  if (dashed && k < 1) {
    const dot = themeOf(doc).dashKind === 'dot';
    s += text(`fill="none" stroke="#9a9aa6" stroke-linecap="round" stroke-width="${n1(size * (dot ? 0.05 : 0.035))}" stroke-dasharray="${dot ? `0.01 ${n1(size * 0.11)}` : `${n1(size * 0.09)} ${n1(size * 0.07)}`}"`);
  }
  if (k > 0) {
    const fillIn = clamp01((k - 0.75) / 0.25);
    s += text(`fill="#ffffff" fill-opacity="${fillIn.toFixed(3)}" stroke="${ink}" stroke-width="${n1(size * 0.06)}" stroke-linejoin="round" stroke-dasharray="${n1(D)} ${n1(D)}" stroke-dashoffset="${n1(D * (1 - Math.min(1, k / 0.8)))}"`);
  }
  return `<g class="name-trace" pointer-events="none">${s}</g>`;
}
