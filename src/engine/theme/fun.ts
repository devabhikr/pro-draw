/**
 * Fun animations for kids' videos (from the video theme):
 * - when a colour is picked: it wiggles, paint splashes out with sparkles, and a pop sound plays;
 * - at the end: the picture bounces, confetti falls, stars pop, big "Well done!" text
 *   jumps in, with a ta-da and clapping.
 * Everything is worked out from the time, so play, scrub and video export match.
 */
import type { AudioClip, ProjectDocument, Vec2 } from '@/types/document';
import { drawAnimTotal, drawSchedule, hasDrawAnim } from '../animation/drawAnim';
import { layerShown } from '../document/groups';
import { KID_COLOURS, STAR, themeOf } from './theme';

/** Seconds the end show lasts. */
export const FINISH_LEN = 3.2;
/** Seconds after the picture is done before the end show starts. */
const FINISH_DELAY = 0.3;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const n2 = (v: number) => v.toFixed(1);

function rng(seed: number) {
  let h = seed >>> 0 || 1;
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** Where the picture is finished and the end show starts, or null when it is off. */
export function finishStart(doc: ProjectDocument): number | null {
  if (!themeOf(doc).finishFx) return null;
  const total = drawAnimTotal(doc);
  return total > 0 ? total + FINISH_DELAY : null;
}

/** When the end show is over (0 when there is none). */
export const finishEnd = (doc: ProjectDocument) => {
  const s = finishStart(doc);
  return s === null ? 0 : s + FINISH_LEN;
};

/** Moment the brush dips into a colour, as a fraction of the pick time (matches drawAnim). */
export const DIP_AT = 0.52;

/** Times the tool dips into a colour of the colour box (for pop sounds). */
export function pickTimes(doc: ProjectDocument): number[] {
  if (!themeOf(doc).pickFx) return [];
  const out: number[] = [];
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (!hasDrawAnim(l) || !l.drawAnim.palette || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) if (it.fillEnd > it.fillStart && it.fillStart > it.pickStart) out.push(it.pickStart + (it.fillStart - it.pickStart) * DIP_AT);
  }
  return out.sort((a, b) => a - b);
}

/** How the picked colour moves `since` seconds after the dip: wiggle angle and splash progress. */
export function pickFx(since: number): { wiggle: number; splash: number } | null {
  if (since < -0.05 || since > 0.8) return null;
  const s = Math.max(0, since);
  return { wiggle: 14 * Math.sin(s * 34) * Math.exp(-s * 5), splash: clamp01(s / 0.7) };
}

/** Paint drops and sparkles bursting out of a colour at `p`, progress f (0..1). */
export function splashMarkup(p: Vec2, r: number, colour: string, f: number, seed: number): string {
  if (f <= 0 || f >= 1) return '';
  const rand = rng(seed * 7919 + 13);
  const fade = 1 - f;
  let out = '';
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (rand() - 0.5) * Math.PI * 1.3;
    const v = r * (1.6 + rand() * 1.8);
    const d = v * (1 - (1 - f) ** 2);
    const x = p.x + Math.cos(a) * d;
    // Drops fly out and fall back a little.
    const y = p.y + Math.sin(a) * d + r * 2.2 * f * f;
    out += `<circle cx="${n2(x)}" cy="${n2(y)}" r="${n2(r * (0.16 + rand() * 0.16) * (1 - f * 0.5))}" fill="${colour}" opacity="${fade.toFixed(3)}"/>`;
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + rand();
    const d = r * (1.2 + 1.4 * f);
    const k = Math.sin(Math.PI * f);
    out += STAR(p.x + Math.cos(a) * d, p.y - r * 0.6 + Math.sin(a) * d, r * 0.38 * k, i * 20, '#ffe14d');
  }
  return `<g class="fun-splash" pointer-events="none">${out}</g>`;
}

/** Scale of the picture at time t (a happy bounce when it is finished), around the page centre. */
export function finishScale(doc: ProjectDocument, t: number): number {
  const s = finishStart(doc);
  if (s === null || t < s || t > s + 0.9) return 1;
  const p = (t - s) / 0.9;
  return 1 + 0.06 * Math.sin(p * Math.PI * 2) * (1 - p);
}

/** Confetti, popping stars and the big text, drawn over everything at time t. */
export function finishMarkup(doc: ProjectDocument, t: number): string {
  const s = finishStart(doc);
  if (s === null || t < s) return '';
  const e = t - s;
  const { width: W, height: H } = doc.canvas;
  const u = Math.min(W, H);
  const rand = rng(42);
  let out = '';
  // Confetti falls from the top and is gone at the end of the show.
  const gone = clamp01((e - (FINISH_LEN - 0.6)) / 0.6);
  if (gone < 1) {
    for (let i = 0; i < 70; i++) {
      const x0 = rand() * W;
      const delay = rand() * 0.8;
      const speed = H * (0.35 + rand() * 0.35);
      const sway = u * (0.01 + rand() * 0.03);
      const spin = 200 + rand() * 500;
      const c = KID_COLOURS[i % KID_COLOURS.length];
      const w = u * (0.008 + rand() * 0.01);
      const k = e - delay;
      if (k < 0) continue;
      const y = -u * 0.03 + speed * k;
      if (y > H + u * 0.05) continue;
      const x = x0 + Math.sin(k * 5 + i) * sway;
      const shape = i % 3 === 0 ? `<circle r="${n2(w * 0.6)}" fill="${c}"/>` : `<rect x="${n2(-w / 2)}" y="${n2(-w * 0.8)}" width="${n2(w)}" height="${n2(w * 1.6)}" fill="${c}"/>`;
      out += `<g transform="translate(${n2(x)} ${n2(y)}) rotate(${n2(k * spin)}) scale(1 ${Math.cos(k * 6 + i).toFixed(2)})" opacity="${(1 - gone).toFixed(3)}">${shape}</g>`;
    }
  }
  // Stars pop around the picture, one after another, and twinkle.
  const spots: [number, number][] = [
    [0.18, 0.3],
    [0.82, 0.28],
    [0.12, 0.7],
    [0.88, 0.68],
    [0.3, 0.12],
    [0.7, 0.14],
  ];
  spots.forEach(([fx, fy], i) => {
    const k = e - 0.25 - i * 0.12;
    if (k < 0) return;
    const pop = k < 0.3 ? Math.sin((k / 0.3) * Math.PI * 0.75) * 1.25 : 1 + 0.08 * Math.sin(k * 9 + i);
    out += STAR(W * fx, H * fy, u * 0.045 * pop, i * 12 + k * 40, KID_COLOURS[(i + 1) % KID_COLOURS.length]);
  });
  // Big text jumps in and stays.
  const text = (themeOf(doc).finishText ?? 'Well done!').trim();
  if (text && e > 0.35) {
    const k = e - 0.35;
    const sc = k < 0.25 ? (k / 0.25) * 1.25 : k < 0.45 ? 1.25 - ((k - 0.25) / 0.2) * 0.25 : 1 + 0.03 * Math.sin((k - 0.45) * 6);
    const fs = Math.min(u * 0.16, (W * 0.8) / Math.max(4, text.length * 0.55));
    const esc = (ch: string) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', ' ': '&#160;' })[ch] ?? ch;
    // Each letter its own colour (escaped one by one, so "&lt;" is never split).
    const letters = [...text].map((ch, i) => `<tspan fill="${KID_COLOURS[i % KID_COLOURS.length]}">${esc(ch)}</tspan>`).join('');
    out +=
      `<g transform="translate(${n2(W / 2)} ${n2(H * 0.2)}) scale(${sc.toFixed(3)})">` +
      `<text text-anchor="middle" dominant-baseline="middle" font-family="'Comic Sans MS','Chalkboard SE','Baloo 2','Trebuchet MS',sans-serif" font-weight="900" font-size="${n2(fs)}" stroke="#ffffff" stroke-width="${n2(fs * 0.14)}" stroke-linejoin="round" paint-order="stroke" fill="#ff595e">${letters}</text></g>`;
  }
  return `<g class="fun-finish" pointer-events="none">${out}</g>`;
}

/** Sounds for the fun animations, made from the built-in sounds (not saved in the project). */
export function funClips(doc: ProjectDocument): AudioClip[] {
  const clip = (id: string, src: string, start: number, length: number, volume: number): AudioClip => ({
    id,
    name: 'Fun sound',
    kind: 'effect',
    src,
    length,
    start,
    duration: length,
    trimStart: 0,
    volume,
    fadeIn: 0,
    fadeOut: 0,
    loop: false,
    muted: false,
    auto: true,
  });
  const out = pickTimes(doc).map((t, i) => clip(`fun-pop-${i}`, 'sfx:pop', t, 0.25, 0.55));
  const s = finishStart(doc);
  if (s !== null) out.push(clip('fun-tada', 'sfx:tada', s, 1.8, 0.6), clip('fun-clap', 'sfx:clap', s + 0.5, 2.4, 0.6));
  return out;
}
