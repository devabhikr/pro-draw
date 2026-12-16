/**
 * Magic effects: pixel art sparkles, confetti and fireworks from pixelfx (MIT, see src/vendor/pixelfx).
 * - when a colour is picked: a burst of sparkles in that colour at the colour box;
 * - when a part is coloured: a small gold sparkle burst on it;
 * - at the end: party poppers throw confetti and fireworks go off.
 *
 * Each effect is played once into a sprite sheet (a picture with every frame), the first time it is needed,
 * so every frame of the video only shows one cell of it: play, scrub and video export match.
 * The effects are made for dark game screens; here white bits take the effect's colour and every bit gets
 * a thin dark edge, so they show on white paper too.
 */
import { clearFrame, createFrame, createFx, effects, type Frame } from '@/vendor/pixelfx/entry.js';
import type { ProjectDocument } from '@/types/document';
import { pictureToken } from '../animation/realBrushArt';
import { themeOf } from './theme';

export type MagicKind = keyof typeof effects;

/** Frames per second of the baked effects (pixel art moves in steps). */
const FPS = 15;

export const magicPickOn = (doc: Pick<ProjectDocument, 'theme'>) => !!themeOf(doc).magicPick;
export const magicDoneOn = (doc: Pick<ProjectDocument, 'theme'>) => !!themeOf(doc).magicDone;
export const magicFinishOn = (doc: Pick<ProjectDocument, 'theme'>) => !!themeOf(doc).magicFinish;

/** Seconds each effect plays. */
export const magicLength = (kind: MagicKind) => effects[kind].meta.duration;

// ---------------------------------------------------------------- colours

const hexRgb = (c: string): [number, number, number] => {
  let h = c.replace('#', '').trim();
  if (h.length === 3) h = [...h].map((x) => x + x).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [255, 200, 60];
};
const rgbHex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

/** A colour strong enough to show on white paper: pale colours get deeper and brighter. */
export function vivid(colour: string): string {
  const [r, g, b] = hexRgb(colour).map((v) => v / 255);
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  let l = (mx + mn) / 2;
  const d = mx - mn;
  if (l <= 0.55 || d < 0.02) return d < 0.02 && l > 0.55 ? '#ffb81f' : colour;
  let h = 0;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h *= 60;
  const sat = Math.max(0.75, d / (1 - Math.abs(2 * l - 1)));
  l = 0.5;
  const c = (1 - Math.abs(2 * l - 1)) * sat;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const [r1, g1, b1] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const m = l - c / 2;
  return rgbHex((r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255);
}

/** A dark-to-bright ramp of `n` steps around a colour (what pixelfx palettes are). */
export function rampOf(colour: string, n = 8): string[] {
  const [r, g, b] = hexRgb(colour);
  const mid = Math.floor(n * 0.55);
  return Array.from({ length: n }, (_, i) => {
    if (i <= mid) {
      const k = 0.18 + (0.82 * i) / mid;
      return rgbHex(r * k, g * k, b * k);
    }
    const k = ((i - mid) / (n - 1 - mid)) * 0.75;
    return rgbHex(r + (255 - r) * k, g + (255 - g) * k, b + (255 - b) * k);
  });
}

/**
 * One frame onto paper: solid colour stays, bright glow becomes solid, faint glow is left out,
 * white takes the `ink` colour, and a thin dark edge goes round everything.
 */
export function paperPixels(f: Pick<Frame, 'w' | 'h' | 'color' | 'light'>, ink: string): Uint8ClampedArray {
  const n = f.w * f.h;
  const out = new Uint8ClampedArray(n * 4);
  const solid = new Uint8Array(n);
  const [ir, ig, ib] = hexRgb(ink);
  const dark = [ir * 0.3, ig * 0.3, ib * 0.3];
  for (let i = 0; i < n; i++) {
    const c = f.color[i];
    const l = f.light[i] & 0xffffff;
    let a = (c >>> 24) / 255;
    let r = c & 255;
    let g = (c >>> 8) & 255;
    let b = (c >>> 16) & 255;
    const lr = l & 255;
    const lg = (l >>> 8) & 255;
    const lb = (l >>> 16) & 255;
    if (a < 0.5 && Math.max(lr, lg, lb) > 90) {
      r = r * a + lr;
      g = g * a + lg;
      b = b * a + lb;
      a = 1;
    } else if (a > 0 && l) {
      r += lr * 0.5;
      g += lg * 0.5;
      b += lb * 0.5;
    }
    if (a < 0.35) continue;
    r = Math.min(255, r);
    g = Math.min(255, g);
    b = Math.min(255, b);
    if (r > 215 && g > 215 && b > 215) {
      r = r * 0.35 + ir * 0.65;
      g = g * 0.35 + ig * 0.65;
      b = b * 0.35 + ib * 0.65;
    }
    const j = i * 4;
    out[j] = r;
    out[j + 1] = g;
    out[j + 2] = b;
    out[j + 3] = a * 255;
    solid[i] = a > 0.6 ? 1 : 0;
  }
  for (let y = 0; y < f.h; y++)
    for (let x = 0; x < f.w; x++) {
      const i = y * f.w + x;
      if (out[i * 4 + 3]) continue;
      if ((x > 0 && solid[i - 1]) || (x < f.w - 1 && solid[i + 1]) || (y > 0 && solid[i - f.w]) || (y < f.h - 1 && solid[i + f.w])) {
        const j = i * 4;
        out[j] = dark[0];
        out[j + 1] = dark[1];
        out[j + 2] = dark[2];
        out[j + 3] = 200;
      }
    }
  return out;
}

/** Plays an effect and gives every frame on paper (RGBA). */
export function bakeFrames(kind: MagicKind, options: Record<string, unknown>, ink: string): { w: number; h: number; frames: Uint8ClampedArray[] } {
  const mod = effects[kind];
  const [w, h] = mod.meta.size;
  const [ox, oy] = mod.meta.origin;
  const frame = createFrame(w, h);
  const fx = createFx(mod, { x: ox, y: oy, ...options });
  const n = Math.round(mod.meta.duration * FPS) + 1;
  const frames: Uint8ClampedArray[] = [];
  for (let i = 0; i < n; i++) {
    if (i) fx.update(1 / FPS);
    clearFrame(frame);
    fx.draw(frame);
    frames.push(paperPixels(frame, ink));
  }
  return { w, h, frames };
}

interface Sheet {
  token: string;
  w: number;
  h: number;
  cols: number;
  n: number;
}
const sheets = new Map<string, Sheet | null>();

/** The effect's sprite sheet as a picture token (made once), or null where there is no canvas (tests). */
function sheetOf(kind: MagicKind, options: Record<string, unknown>, ink: string): Sheet | null {
  const key = `${kind}|${ink}|${JSON.stringify(options)}`;
  if (sheets.has(key)) return sheets.get(key)!;
  let sheet: Sheet | null = null;
  if (typeof document !== 'undefined') {
    try {
      const { w, h, frames } = bakeFrames(kind, options, ink);
      const cols = Math.min(frames.length, 8);
      const c = document.createElement('canvas');
      c.width = w * cols;
      c.height = h * Math.ceil(frames.length / cols);
      const ctx = c.getContext('2d');
      if (ctx) {
        frames.forEach((px, i) => ctx.putImageData(new ImageData(px as Uint8ClampedArray<ArrayBuffer>, w, h), (i % cols) * w, Math.floor(i / cols) * h));
        sheet = { token: pictureToken(c.toDataURL('image/png')), w, h, cols, n: frames.length };
      }
    } catch (e) {
      console.warn('Magic effect could not be made', e);
    }
  }
  sheets.set(key, sheet);
  return sheet;
}

const n2 = (v: number) => v.toFixed(2);

/**
 * One frame of an effect, `since` seconds after it starts, with its origin at (x, y) and
 * `k` picture units per effect pixel. Empty before and after it plays.
 */
export function magicSprite(kind: MagicKind, since: number, x: number, y: number, k: number, options: Record<string, unknown> = {}, ink = '#ffc83d'): string {
  const meta = effects[kind].meta;
  if (since < 0 || since >= meta.duration || !(k > 0)) return '';
  const s = sheetOf(kind, options, ink);
  if (!s) return '';
  const i = Math.min(s.n - 1, Math.floor(since * FPS));
  const cx = (i % s.cols) * s.w;
  const cy = Math.floor(i / s.cols) * s.h;
  const rows = Math.ceil(s.n / s.cols);
  return (
    `<svg x="${n2(x - meta.origin[0] * k)}" y="${n2(y - meta.origin[1] * k)}" width="${n2(s.w * k)}" height="${n2(s.h * k)}" viewBox="${cx} ${cy} ${s.w} ${s.h}" preserveAspectRatio="none" overflow="hidden" class="magic-fx" pointer-events="none">` +
    `<image href="${s.token}" width="${s.w * s.cols}" height="${s.h * rows}" image-rendering="pixelated" style="image-rendering:pixelated"/></svg>`
  );
}

/** Sparkle burst when a colour is picked: centred on the colour at `p`, about `r` (the colour's size) big. */
export function magicPickMarkup(p: { x: number; y: number }, r: number, colour: string, since: number): string {
  // The burst's middle is 30 px above its origin, and it spreads about 45 px.
  const k = (r * 3) / 45;
  const c = vivid(colour);
  return magicSprite('burst', since, p.x, p.y + 30 * k, k, { palette: rampOf(c) }, c);
}

/** Gold sparkle burst on a part that was just coloured: centred at (x, y), `size` across. */
export function magicDoneMarkup(x: number, y: number, size: number, since: number): string {
  const k = (size * 0.45) / 45;
  return magicSprite('burst', since, x, y + 30 * k, k, { palette: rampOf('#ffb81f'), seed: 5 }, '#ffb81f');
}

/** Firework colours at the end, in turn. */
const FIREWORKS: { at: number; fx: number; fy: number; colour: string; seed: number }[] = [
  { at: 0, fx: 0.28, fy: 0.42, colour: '#ff3fa4', seed: 9 },
  { at: 0.55, fx: 0.72, fy: 0.36, colour: '#2e9bff', seed: 4 },
  { at: 1.1, fx: 0.5, fy: 0.26, colour: '#2fc46a', seed: 7 },
];

/** Seconds the end show of the magic effects lasts. */
export const MAGIC_FINISH_LEN = FIREWORKS[FIREWORKS.length - 1].at + magicLength('firework');

/** When each firework bursts, counted from the start of the end show (for the sound). */
export const fireworkBursts = () => FIREWORKS.map((f) => f.at + 0.45);

/** Confetti from party poppers at the bottom and three fireworks, `e` seconds into the end show. */
export function magicFinishMarkup(W: number, H: number, e: number): string {
  if (e < 0 || e > MAGIC_FINISH_LEN) return '';
  const u = Math.min(W, H);
  let out = '';
  for (const f of FIREWORKS) {
    const k = (u * 0.75) / 240;
    out += magicSprite('firework', e - f.at, W * f.fx, H * f.fy, k, { palette: rampOf(f.colour, 7), seed: f.seed }, f.colour);
  }
  // Two pairs of poppers stand at the bottom, one pair on each side.
  const ck = (W * 0.45) / 200;
  out += magicSprite('confetti', e, W * 0.25, H - ck * 3, ck, {}, '#ff9a2a');
  out += magicSprite('confetti', e - 0.3, W * 0.75, H - ck * 3, ck, { seed: 5 }, '#ff9a2a');
  return out ? `<g class="magic-finish" pointer-events="none">${out}</g>` : '';
}
