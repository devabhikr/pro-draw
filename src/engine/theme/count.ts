/**
 * "Counting" video: shapes of the same colour are counted as they are
 * coloured. Each one gets a number that pops on it (1, 2, 3…) with a pop, and
 * the numbers stay until that colour is done. At the end a card shows how many
 * of each colour there were: "Let's count!".
 * Everything is worked out from the time, so play, scrub and video export match.
 */
import type { ProjectDocument, Vec2 } from '@/types/document';
import { learnName } from './learn';

/** Pause after each counted shape so the number can be said. */
export const COUNT_PAUSE = 0.6;
/** Numbers stay this long after the last shape of their colour. */
export const COUNT_STAY = 1.5;
/** Only colours with this many shapes (2…MAX) are counted. */
export const COUNT_MAX = 20;
export const COUNT_RECAP_PER = 0.8;
export const COUNT_RECAP_TAIL = 1.8;

export const countOn = (doc: Pick<ProjectDocument, 'theme'>) => !!doc.theme?.count;

const EN = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const HI = ['शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ', 'दस', 'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस', 'बीस'];

/** A number as a word (for the story voice). */
export const numberWord = (n: number, lang: 'en' | 'hi') => (lang === 'hi' ? HI : EN)[n] ?? String(n);

const n1 = (v: number) => v.toFixed(1);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const FONT = `font-family="'Comic Sans MS','Chalkboard SE','Baloo 2','Trebuchet MS',sans-serif" font-weight="900"`;
const popScale = (k: number, len = 0.3) => (k <= 0 ? 0 : k < len ? Math.sin((k / len) * Math.PI * 0.75) * 1.25 : 1);

/** Light colours get dark numbers. */
function ink(hex: string): string {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  return 0.299 * v[0] + 0.587 * v[1] + 0.114 * v[2] > 170 ? '#3a3a4a' : '#ffffff';
}

/** The number on a counted shape. `k`: seconds since it was coloured; `until`: when it goes. */
export function badgeMarkup(p: Vec2, u: number, n: number, colour: string, k: number, until: number, room = Infinity): string {
  if (k < 0 || k > until) return '';
  const sc = popScale(k) * (1 - clamp01((k - until + 0.3) / 0.3));
  // Fits inside the shape (small window panes get small numbers).
  const r = Math.max(u * 0.16, Math.min(u * 0.42, room * 0.4));
  return `<g class="count-badge" pointer-events="none" transform="translate(${n1(p.x)} ${n1(p.y)}) scale(${sc.toFixed(3)})"><circle r="${n1(r)}" fill="${colour}" stroke="#ffffff" stroke-width="${n1(u * 0.07)}"/><circle r="${n1(r + u * 0.05)}" fill="none" stroke="#3a3a4a" stroke-width="${n1(u * 0.02)}"/><text text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(r * 1.25)}" fill="${ink(colour)}">${n}</text></g>`;
}

export const countRecapLen = (n: number) => (n ? n * COUNT_RECAP_PER + COUNT_RECAP_TAIL : 0);

/** "Let's count!": each counted colour with how many there were. `k`: seconds since it starts. */
export function countRecapMarkup(doc: ProjectDocument, groups: { colour: string; n: number }[], k: number): string {
  const len = countRecapLen(groups.length);
  if (!groups.length || k < 0 || k > len) return '';
  const { width: W, height: H } = doc.canvas;
  const u = Math.min(W, H);
  const lang = doc.story?.lang ?? 'en';
  const show = popScale(k, 0.35) * (1 - clamp01((k - len + 0.4) / 0.4));
  const per = Math.min(u * 0.24, (W * 0.86) / groups.length);
  const cardW = Math.max(u * 0.75, per * groups.length + u * 0.08);
  const cardH = u * 0.46;
  const title = lang === 'hi' ? 'चलो गिनें!' : "Let's count!";
  let s = `<g class="count-recap" pointer-events="none" transform="translate(${n1(W / 2)} ${n1(H / 2)}) scale(${show.toFixed(3)})">`;
  s += `<rect x="${n1(-cardW / 2)}" y="${n1(-cardH / 2)}" width="${n1(cardW)}" height="${n1(cardH)}" rx="${n1(u * 0.04)}" fill="#ffffff" stroke="#1982c4" stroke-width="${n1(u * 0.008)}" opacity="0.96"/>`;
  s += `<text y="${n1(-cardH * 0.33)}" text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(u * 0.06)}" fill="#1982c4">${title}</text>`;
  groups.forEach((g, i) => {
    const kk = k - 0.4 - i * COUNT_RECAP_PER;
    if (kk < 0) return;
    const pop = popScale(kk) * (1 + 0.05 * Math.sin(kk * 7));
    const x = per * (i + 0.5) - (per * groups.length) / 2;
    const r = Math.min(per * 0.3, u * 0.055);
    const name = learnName(doc, g.colour);
    s += `<g transform="translate(${n1(x)} ${n1(cardH * 0.0)}) scale(${pop.toFixed(3)})">`;
    s += `<circle r="${n1(r)}" fill="${g.colour}" stroke="#3a3a4a" stroke-width="${n1(u * 0.004)}"/>`;
    s += `<text text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(r * 1.2)}" fill="${ink(g.colour)}">${g.n}</text>`;
    s += `<text y="${n1(r + u * 0.05)}" text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(Math.min(u * 0.038, (per * 0.92) / Math.max(4, name.length * 0.56)))}" fill="#3a3a4a">${name.replace(/[&<>"]/g, '')}</text></g>`;
  });
  return s + '</g>';
}
