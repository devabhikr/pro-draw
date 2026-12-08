/**
 * "Learn colours" video: the first time each colour is picked, the tool holds
 * it up and the colour's name pops up big, in that colour. At the end, all the
 * colours of the picture pop in one by one with their names: "We learned colours!".
 * Everything is worked out from the time, so play, scrub and video export match.
 */
import type { ProjectDocument, Vec2 } from '@/types/document';
import { colourName } from '../story/templates';
import { sayNamesOn } from './colourVoice';

/** Seconds the tool holds a new colour while its name shows. */
export const LEARN_HOLD = 1.8;
/** End recap: seconds per colour, and the extra time to read it all. */
export const RECAP_PER = 0.75;
export const RECAP_TAIL = 1.8;

export const learnOn = (doc: Pick<ProjectDocument, 'theme'>) => !!doc.theme?.learn;
/** Names in the story's language (English when there is no story). */
export const learnLang = (doc: Pick<ProjectDocument, 'story' | 'theme'>) => doc.theme?.nameLang ?? doc.story?.lang ?? 'en';

const n1 = (v: number) => v.toFixed(1);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const FONT = `font-family="'Comic Sans MS','Chalkboard SE','Baloo 2','Trebuchet MS',sans-serif" font-weight="900"`;
const popScale = (k: number, len = 0.3) => (k <= 0 ? 0 : k < len ? Math.sin((k / len) * Math.PI * 0.75) * 1.25 : 1);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Dark text border for light colours (white, yellow), so the name can be read. */
function edge(hex: string): string {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  return 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2] > 200 ? '#3a3a4a' : '#ffffff';
}

/** The name of a colour, as shown and said. */
export const learnName = (doc: ProjectDocument, hex: string) => {
  const lang = learnLang(doc);
  const n = colourName(hex, lang);
  return lang === 'en' ? cap(n) : n;
};

/** Size unit of the pop-ups (the same as the colouring tool's size). */
export const nameUnit = (doc: Pick<ProjectDocument, 'canvas'>) => Math.max(40, doc.canvas.width / 22);

/** Font size of the colour name pop-up. */
export const nameSize = (u: number) => u * 1.15;

/** Where the colour name pops up: the place the person picked (kept on the page), or next to the colour box. */
export function nameSpot(doc: ProjectDocument, well: Vec2, u: number, name: string): Vec2 {
  const size = nameSize(u);
  const half = Math.min(doc.canvas.width / 2, name.length * size * 0.32 + u * 0.3);
  const fit = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const p = doc.theme?.namePos;
  if (p) return { x: fit(p.x, half, doc.canvas.width - half), y: fit(p.y, size * 0.6, doc.canvas.height - size * 0.6) };
  const x = fit(well.x, half, doc.canvas.width - half);
  // Under the colour box when it is along the top (the name goes towards the picture).
  const top = doc.theme?.boxPlace === 'top';
  return { x, y: top ? Math.min(doc.canvas.height - size, well.y + u * 1.9) : Math.max(size, well.y - u * 2.7) };
}

/** The big colour name over the colour box. `k`: seconds since it shows. */
export function nameMarkup(doc: ProjectDocument, well: Vec2, u: number, k: number, until: number, hex: string): string {
  if (k < 0 || k > until) return '';
  const name = learnName(doc, hex);
  const sc = popScale(k) * (1 - clamp01((k - until + 0.3) / 0.3));
  const size = nameSize(u);
  const spot = nameSpot(doc, well, u, name);
  const { x, y } = spot;
  const tilt = Math.sin(k * 5) * 4;
  return `<g class="learn-name" transform="translate(${n1(x)} ${n1(y)}) rotate(${tilt.toFixed(1)}) scale(${sc.toFixed(3)})" pointer-events="none"><text text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(size)}" fill="${hex}" stroke="${edge(hex)}" stroke-width="${n1(size * 0.13)}" stroke-linejoin="round" paint-order="stroke">${esc(name)}</text></g>`;
}

/** Seconds the end recap lasts for n colours. */
export const recapLen = (n: number, per = RECAP_PER) => (n ? n * per + RECAP_TAIL : 0);

/** Seconds between colours in the end recap: longer when each name is said, so the voices do not overlap. */
export const recapPer = (doc: Pick<ProjectDocument, 'theme' | 'story'>) => (sayNamesOn(doc) ? (learnLang(doc) === 'hi' ? 1.45 : 1.15) : RECAP_PER);

/** "We learned colours!": a card with each colour popping in with its name. `k`: seconds since the recap starts. */
export function recapMarkup(doc: ProjectDocument, colours: string[], k: number): string {
  const per0 = recapPer(doc);
  const len = recapLen(colours.length, per0);
  if (!colours.length || k < 0 || k > len) return '';
  const { width: W, height: H } = doc.canvas;
  const u = Math.min(W, H);
  const lang = learnLang(doc);
  const show = popScale(k, 0.35) * (1 - clamp01((k - len + 0.4) / 0.4));
  const per = Math.min(u * 0.2, (W * 0.86) / colours.length);
  const cardW = Math.max(u * 0.8, per * colours.length + u * 0.08);
  const cardH = u * 0.42;
  const title = lang === 'hi' ? 'हमने रंग सीखे!' : 'We learned colours!';
  let s = `<g class="learn-recap" pointer-events="none" transform="translate(${n1(W / 2)} ${n1(H / 2)}) scale(${show.toFixed(3)})">`;
  s += `<rect x="${n1(-cardW / 2)}" y="${n1(-cardH / 2)}" width="${n1(cardW)}" height="${n1(cardH)}" rx="${n1(u * 0.04)}" fill="#ffffff" stroke="#6a4c93" stroke-width="${n1(u * 0.008)}" opacity="0.96"/>`;
  s += `<text y="${n1(-cardH * 0.32)}" text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(u * 0.06)}" fill="#6a4c93">${title}</text>`;
  colours.forEach((c, i) => {
    const kk = k - 0.4 - i * per0;
    if (kk < 0) return;
    const pop = popScale(kk) * (1 + 0.05 * Math.sin(kk * 7));
    const x = per * (i + 0.5) - (per * colours.length) / 2;
    const r = Math.min(per * 0.34, u * 0.06);
    const nm = learnName(doc, c);
    s += `<g transform="translate(${n1(x)} ${n1(cardH * 0.02)}) scale(${pop.toFixed(3)})"><circle r="${n1(r)}" fill="${c}" stroke="#3a3a4a" stroke-width="${n1(u * 0.004)}"/>`;
    s += `<text y="${n1(r + u * 0.05)}" text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(Math.min(u * 0.04, (per * 0.92) / Math.max(4, nm.length * 0.56)))}" fill="#3a3a4a">${esc(nm)}</text></g>`;
  });
  return s + '</g>';
}
