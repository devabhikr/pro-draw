/**
 * Magic effects: smooth, glowing sparkles, star pops, confetti and fireworks for kids' videos.
 * - when a colour is picked: a soft glow, a ring and sparkles in that colour fly out of the colour box;
 * - when a part is coloured: a star pop with twinkles on it;
 * - at the end: confetti cannons at the bottom corners and three fireworks.
 * Everything is worked out from the time (no saved state), so play, scrub and video export match.
 * The particle motion (drag that brakes, gravity that droops, twinkles that wink out) follows the
 * ideas of pixelfx (github.com/patch-gg/pixelfx, MIT); the drawing is our own smooth SVG.
 */
import type { ProjectDocument } from '@/types/document';
import { themeOf } from './theme';

export const magicPickOn = (doc: Pick<ProjectDocument, 'theme'>) => !!themeOf(doc).magicPick;
export const magicDoneOn = (doc: Pick<ProjectDocument, 'theme'>) => !!themeOf(doc).magicDone;
export const magicFinishOn = (doc: Pick<ProjectDocument, 'theme'>) => !!themeOf(doc).magicFinish;

/** Seconds each effect plays. */
export const PICK_LEN = 1.1;
export const DONE_LEN = 1.0;
const FIREWORK_LEN = 2.6;
const CONFETTI_LEN = 3.6;

const n2 = (v: number) => v.toFixed(1);
const o3 = (v: number) => Math.max(0, Math.min(1, v)).toFixed(3);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

function rng(seed: number) {
  let h = seed >>> 0 || 1;
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- colours

const hexRgb = (c: string): [number, number, number] => {
  let h = c.replace('#', '').trim();
  if (h.length === 3) h = [...h].map((x) => x + x).join('');
  const n = parseInt(h.slice(0, 6), 16);
  return Number.isFinite(n) ? [(n >> 16) & 255, (n >> 8) & 255, n & 255] : [255, 200, 60];
};
const rgbHex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

/** A colour strong enough to show on white paper: pale colours get deeper; greys and white become gold. */
export function vivid(colour: string): string {
  const [r, g, b] = hexRgb(colour).map((v) => v / 255);
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  const d = mx - mn;
  if (d < 0.08) return l > 0.35 ? '#ffb81f' : colour;
  if (l <= 0.58) return colour;
  let h = 0;
  if (mx === r) h = ((g - b) / d) % 6;
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  const c = 0.85;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const [r1, g1, b1] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  const m = 0.5 - c / 2;
  return rgbHex((r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255);
}

/** A colour mixed toward white by k (0..1). */
const lighter = (c: string, k: number) => {
  const [r, g, b] = hexRgb(c);
  return rgbHex(r + (255 - r) * k, g + (255 - g) * k, b + (255 - b) * k);
};
/** A colour made darker by k (0..1). */
const darker = (c: string, k: number) => {
  const [r, g, b] = hexRgb(c);
  return rgbHex(r * (1 - k), g * (1 - k), b * (1 - k));
};

// ---------------------------------------------------------------- shapes

let gid = 0;
/** A soft round glow (no blur filter, so it is quick in video export). */
function glow(x: number, y: number, r: number, colour: string, opacity: number): string {
  if (!(r > 0.5) || opacity <= 0.01) return '';
  const id = `mg${(gid = (gid + 1) % 1e6)}`;
  return (
    `<radialGradient id="${id}"><stop offset="0" stop-color="${colour}" stop-opacity="${o3(opacity)}"/><stop offset="0.45" stop-color="${colour}" stop-opacity="${o3(opacity * 0.45)}"/><stop offset="1" stop-color="${colour}" stop-opacity="0"/></radialGradient>` +
    `<circle cx="${n2(x)}" cy="${n2(y)}" r="${n2(r)}" fill="url(#${id})"/>`
  );
}

/** A four-point sparkle with curved sides, a white middle and a coloured edge. */
function sparkle(x: number, y: number, r: number, colour: string, rot: number, opacity = 1): string {
  if (!(r > 0.4) || opacity <= 0.01) return '';
  const w = r * 0.16;
  const d = `M0 ${n2(-r)}Q${n2(w)} ${n2(-w)} ${n2(r)} 0Q${n2(w)} ${n2(w)} 0 ${n2(r)}Q${n2(-w)} ${n2(w)} ${n2(-r)} 0Q${n2(-w)} ${n2(-w)} 0 ${n2(-r)}Z`;
  return (
    `<g transform="translate(${n2(x)} ${n2(y)}) rotate(${n2(rot)})" opacity="${o3(opacity)}">` +
    glow(0, 0, r * 0.9, colour, 0.55) +
    `<path d="${d}" fill="${colour}" stroke="${darker(colour, 0.15)}" stroke-width="${n2(r * 0.06)}"/>` +
    `<path d="${d}" fill="#ffffff" transform="scale(0.5)"/></g>`
  );
}

/** A plump five-point star with a shine. */
function star(x: number, y: number, r: number, colour: string, rot: number, opacity = 1): string {
  if (!(r > 0.4) || opacity <= 0.01) return '';
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.5 : r;
    d += `${i ? 'L' : 'M'}${n2(Math.cos(a) * rr)} ${n2(Math.sin(a) * rr)}`;
  }
  return (
    `<g transform="translate(${n2(x)} ${n2(y)}) rotate(${n2(rot)})" opacity="${o3(opacity)}">` +
    `<path d="${d}Z" fill="${colour}" stroke="${darker(colour, 0.25)}" stroke-width="${n2(r * 0.12)}" stroke-linejoin="round"/>` +
    `<ellipse cx="${n2(-r * 0.18)}" cy="${n2(-r * 0.28)}" rx="${n2(r * 0.16)}" ry="${n2(r * 0.09)}" fill="#ffffff" opacity="0.8" transform="rotate(-30 ${n2(-r * 0.18)} ${n2(-r * 0.28)})"/></g>`
  );
}

/** Where a particle is after t seconds: thrown at (vx, vy), braked by drag k, pulled down by g. */
function fly(vx: number, vy: number, k: number, g: number, t: number): [number, number] {
  const e = (1 - Math.exp(-k * t)) / k;
  return [vx * e, (vy + g / k) * e - (g * t) / k];
}

const easeOut = (p: number) => 1 - (1 - p) ** 3;

// ---------------------------------------------------------------- the effects

/** Sparkle burst when a colour is picked: from the colour at `p` (about `r` big), in its colour. */
export function magicPickMarkup(p: { x: number; y: number }, r: number, colour: string, since: number, seed = 1): string {
  if (since < 0 || since >= PICK_LEN) return '';
  const c = vivid(colour);
  const f = since / PICK_LEN;
  const rand = rng(seed * 977 + 31);
  let out = '';
  // A soft flash and a ring that snaps out.
  out += glow(p.x, p.y, r * (1.2 + 1.6 * easeOut(clamp01(since / 0.25))), lighter(c, 0.3), 0.9 * (1 - clamp01(since / 0.45)));
  const ring = easeOut(clamp01(since / 0.5));
  if (since < 0.5) out += `<circle cx="${n2(p.x)}" cy="${n2(p.y)}" r="${n2(r * (0.9 + 2.2 * ring))}" fill="none" stroke="${c}" stroke-width="${n2(r * 0.14 * (1 - ring))}" opacity="${o3(1 - ring)}"/>`;
  // Sparkles fly out on curving paths, brake, twinkle and wink out.
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i / 10) * Math.PI * 2 + (rand() - 0.5) * 0.5;
    const sp = r * (9 + rand() * 6);
    const life = 0.7 + rand() * 0.4;
    const sz = 0.32 + rand() * 0.22;
    if (since > life) continue;
    const [dx, dy] = fly(Math.cos(a) * sp, Math.sin(a) * sp, 5, r * 4, since);
    const k = since / life;
    const size = r * sz * Math.sin(Math.PI * Math.min(1, k * 1.15 + 0.08)) * (1 + 0.25 * Math.sin(since * 30 + i));
    const col = i % 3 === 0 ? '#ffc83d' : c;
    out += sparkle(p.x + dx, p.y + dy, size, col, i * 23 + since * 160, 1 - k * k);
  }
  // A few tiny dots drift up.
  for (let i = 0; i < 5; i++) {
    const x = p.x + (rand() - 0.5) * r * 1.6;
    const y = p.y - r * (0.5 + since * (2 + rand() * 2));
    out += `<circle cx="${n2(x)}" cy="${n2(y)}" r="${n2(r * 0.07)}" fill="${c}" opacity="${o3((1 - f) * 0.9)}"/>`;
  }
  return `<g class="magic-fx magic-pick" pointer-events="none">${out}</g>`;
}

/** Star pop on a part that was just coloured: centred at (x, y), `size` across. */
export function magicDoneMarkup(x: number, y: number, size: number, since: number, seed = 1): string {
  if (since < 0 || since >= DONE_LEN) return '';
  const rand = rng(seed * 613 + 7);
  let out = glow(x, y, size * (0.25 + 0.3 * easeOut(clamp01(since / 0.3))), '#ffe27a', 0.75 * (1 - clamp01(since / 0.5)));
  // Stars pop out in a ring, overshoot and settle, then fade.
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rand() * 0.4;
    const sz = 0.85 + rand() * 0.3;
    const d = size * 0.34 * easeOut(clamp01(since / 0.45));
    const pop = since < 0.3 ? Math.sin((since / 0.3) * Math.PI * 0.7) * 1.25 : 1;
    const fade = 1 - clamp01((since - 0.55) / 0.45);
    const col = i % 3 === 0 ? '#ff6fb1' : i % 3 === 1 ? '#ffc23d' : '#59c3ff';
    out += star(x + Math.cos(a) * d, y + Math.sin(a) * d, size * 0.075 * pop * sz, col, i * 20 + since * 90, fade);
  }
  // Twinkles in between.
  for (let i = 0; i < 5; i++) {
    const a = rand() * Math.PI * 2;
    const d = size * (0.12 + rand() * 0.3);
    const k = clamp01((since - 0.1 - i * 0.08) / 0.5);
    if (k <= 0 || k >= 1) continue;
    out += sparkle(x + Math.cos(a) * d, y + Math.sin(a) * d, size * 0.05 * Math.sin(Math.PI * k), '#ffc23d', 45, 1);
  }
  return `<g class="magic-fx magic-done" pointer-events="none">${out}</g>`;
}

/** One firework, `e` seconds after launch: rises from the bottom to (x, y), then bursts in its colour. */
function firework(W: number, H: number, x: number, y: number, colour: string, e: number, seed: number): string {
  if (e < 0 || e >= FIREWORK_LEN) return '';
  const u = Math.min(W, H);
  const RISE = 0.5;
  let out = '';
  if (e < RISE) {
    // The shell climbs on a glowing, fizzing trail.
    const p = easeOut(e / RISE);
    const y0 = H + u * 0.05;
    const cy = y0 + (y - y0) * p;
    const tail = Math.min(u * 0.18, (y0 - cy) * 0.6);
    const id = `mt${(gid = (gid + 1) % 1e6)}`;
    out += `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffcf4d"/><stop offset="1" stop-color="#ffb81f" stop-opacity="0"/></linearGradient>`;
    out += `<rect x="${n2(x - u * 0.004)}" y="${n2(cy)}" width="${n2(u * 0.008)}" height="${n2(tail)}" rx="${n2(u * 0.004)}" fill="url(#${id})"/>`;
    out += glow(x, cy, u * 0.025, '#ffc23d', 0.9) + `<circle cx="${n2(x)}" cy="${n2(cy)}" r="${n2(u * 0.006)}" fill="#fff3c4"/>`;
    return out;
  }
  const t = e - RISE;
  const left = FIREWORK_LEN - RISE;
  const rand = rng(seed * 4099 + 3);
  const sp0 = u * 0.95;
  const k = 2.6;
  const g = u * 0.28;
  out += glow(x, y, u * (0.08 + 0.12 * easeOut(clamp01(t / 0.25))), lighter(colour, 0.3), 0.85 * (1 - clamp01(t / 0.4)));
  const head = lighter(colour, 0.35);
  const fade = 1 - clamp01((t - left * 0.55) / (left * 0.45));
  const n = 34;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (rand() - 0.5) * 0.15;
    // Seen on a sphere: some stars fly slower, so the burst looks round and full.
    const sp = sp0 * (0.55 + 0.45 * Math.sqrt(rand()));
    if (fade <= 0) continue;
    const vx = Math.cos(a) * sp;
    const vy = Math.sin(a) * sp;
    const [px, py] = fly(vx, vy, k, g, t);
    const [qx, qy] = fly(vx, vy, k, g, Math.max(0, t - 0.12));
    const w = u * 0.007 * (1 - (t / left) * 0.5);
    const col = i % 4 === 0 ? '#ffb81f' : colour;
    out += `<line x1="${n2(x + qx)}" y1="${n2(y + qy)}" x2="${n2(x + px)}" y2="${n2(y + py)}" stroke="${col}" stroke-width="${n2(w)}" stroke-linecap="round" opacity="${o3(fade)}"/>`;
    // The head twinkles near the end.
    const tw = t > left * 0.45 ? 0.6 + 0.4 * Math.sin(t * 28 + i * 1.7) : 1;
    out += `<circle cx="${n2(x + px)}" cy="${n2(y + py)}" r="${n2(w * 0.9 * tw)}" fill="${head}" opacity="${o3(fade)}"/>`;
  }
  // A few sparkles hang where it burst.
  for (let i = 0; i < 6; i++) {
    const a = rand() * Math.PI * 2;
    const d = u * (0.05 + rand() * 0.14);
    const kk = clamp01((t - 0.35 - i * 0.12) / 0.6);
    if (kk <= 0 || kk >= 1) continue;
    out += sparkle(x + Math.cos(a) * d, y + Math.sin(a) * d + kk * u * 0.03, u * 0.018 * Math.sin(Math.PI * kk), colour, i * 30, 1);
  }
  return out;
}

const CONFETTI = ['#ff4d6d', '#ff9f1c', '#ffd23f', '#3ccf6e', '#3ab0ff', '#8a5cff', '#ff5cc8'];

/** Confetti shot from a cannon at (x0, y0) toward `dir` (radians), `e` seconds after the bang. */
function cannon(W: number, H: number, x0: number, y0: number, dir: number, e: number, seed: number): string {
  if (e < 0 || e >= CONFETTI_LEN) return '';
  const u = Math.min(W, H);
  const rand = rng(seed * 131 + 17);
  let out = '';
  // The cannon: a little party popper cone, pointing where it shoots.
  const pop = e < 0.15 ? 1 + 0.25 * Math.sin((e / 0.15) * Math.PI) : 1;
  const ang = (dir * 180) / Math.PI + 90;
  const s = u * 0.05 * pop;
  const coneFade = 1 - clamp01((e - CONFETTI_LEN + 0.5) / 0.5);
  out +=
    `<g transform="translate(${n2(x0)} ${n2(y0)}) rotate(${n2(ang)})" opacity="${o3(coneFade)}">` +
    `<path d="M0 ${n2(-s * 0.2)}L${n2(-s * 0.55)} ${n2(s * 1.3)}Q0 ${n2(s * 1.5)} ${n2(s * 0.55)} ${n2(s * 1.3)}Z" transform="rotate(180)" fill="#ffcf4d" stroke="#e09a12" stroke-width="${n2(s * 0.06)}" stroke-linejoin="round"/>` +
    `<path d="M${n2(-s * 0.3)} ${n2(-s * 0.5)}L${n2(s * 0.36)} ${n2(-s * 0.62)}M${n2(-s * 0.43)} ${n2(-s * 0.95)}L${n2(s * 0.46)} ${n2(-s * 1.05)}" stroke="#ff5c8a" stroke-width="${n2(s * 0.12)}" stroke-linecap="round"/></g>`;
  if (e < 0.3) out += glow(x0 + Math.cos(dir) * s * 1.4, y0 + Math.sin(dir) * s * 1.4, u * 0.06, '#ffd166', 0.8 * (1 - e / 0.3));
  const gone = 1 - clamp01((e - CONFETTI_LEN + 0.7) / 0.7);
  for (let i = 0; i < 46; i++) {
    const a = dir + (rand() - 0.5) * 0.9;
    const sp = u * (1.1 + rand() * 1.1);
    const delay = rand() * 0.12;
    const drag = 3.2 + rand() * 1.5;
    const swayF = 3 + rand() * 3;
    const w = u * (0.012 + rand() * 0.008);
    const flipF = 8 + rand() * 6;
    const spin = 200 + rand() * 300;
    const t = e - delay;
    if (t < 0) continue;
    // Shot out fast, braked by the air, then floating down and swaying.
    const [dx, dy] = fly(Math.cos(a) * sp, Math.sin(a) * sp, drag, u * 0.55, t);
    const sway = Math.sin(t * swayF + i) * u * 0.02 * clamp01(t - 0.4);
    const x = x0 + Math.cos(dir) * s * 1.4 + dx + sway;
    const y = y0 + Math.sin(dir) * s * 1.4 + dy;
    if (y > H + u * 0.05) continue;
    const c = CONFETTI[i % CONFETTI.length];
    const flip = Math.cos(t * flipF + i);
    const rot = t * spin + i * 40;
    let shape: string;
    if (i % 5 === 0) {
      // A curly streamer.
      const L = w * 3;
      shape = `<path d="M${n2(-L / 2)} 0Q${n2(-L / 4)} ${n2(-w)} 0 0T${n2(L / 2)} 0" fill="none" stroke="${c}" stroke-width="${n2(w * 0.35)}" stroke-linecap="round"/>`;
    } else if (i % 3 === 0) shape = `<circle r="${n2(w * 0.5)}" fill="${c}"/>`;
    else shape = `<rect x="${n2(-w / 2)}" y="${n2(-w * 0.75)}" width="${n2(w)}" height="${n2(w * 1.5)}" rx="${n2(w * 0.15)}" fill="${c}"/>`;
    out += `<g transform="translate(${n2(x)} ${n2(y)}) rotate(${n2(rot)}) scale(1 ${flip.toFixed(2)})" opacity="${o3(gone)}">${shape}</g>`;
  }
  return out;
}

/** Fireworks in turn: when (after the end show starts), where (part of the page) and colour. */
const FIREWORKS: { at: number; fx: number; fy: number; colour: string; seed: number }[] = [
  { at: 0.2, fx: 0.25, fy: 0.3, colour: '#ff3f8e', seed: 9 },
  { at: 0.75, fx: 0.75, fy: 0.26, colour: '#2e9bff', seed: 4 },
  { at: 1.3, fx: 0.5, fy: 0.18, colour: '#2fc46a', seed: 7 },
];

/** Seconds the end show of the magic effects lasts. */
export const MAGIC_FINISH_LEN = Math.max(FIREWORKS[FIREWORKS.length - 1].at + FIREWORK_LEN, CONFETTI_LEN + 0.1);

/** When each firework bursts, counted from the start of the end show (for the sound). */
export const fireworkBursts = () => FIREWORKS.map((f) => f.at + 0.5);

/** Confetti cannons at the bottom corners and three fireworks, `e` seconds into the end show. */
export function magicFinishMarkup(W: number, H: number, e: number): string {
  if (e < 0 || e > MAGIC_FINISH_LEN) return '';
  const u = Math.min(W, H);
  let out = '';
  for (const f of FIREWORKS) out += firework(W, H, W * f.fx, H * f.fy, f.colour, e - f.at, f.seed);
  out += cannon(W, H, u * 0.07, H - u * 0.05, -Math.PI * 0.3, e, 1);
  out += cannon(W, H, W - u * 0.07, H - u * 0.05, -Math.PI * 0.7, e - 0.1, 2);
  return out ? `<g class="magic-fx magic-finish" pointer-events="none">${out}</g>` : '';
}
