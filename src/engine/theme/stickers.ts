/**
 * Animated stickers for the "moving picture" step: eyes that blink and look
 * around, mouths that smile or talk, twinkling stars, sparkles and motion lines.
 *
 * A sticker is an ordinary shape (a 100 × 100 box, so it can be picked, moved,
 * resized and turned with the Select tool) with a `sticker` field; it is drawn
 * as the animated picture instead of the box. Everything is worked out from the
 * time, so play, scrub and video export match.
 */
import type { PathObject, ProjectDocument, StickerData, StickerKind } from '@/types/document';
import { drawAnimTotal } from '../animation/drawAnim';
import { faceAt, talkEnd, talkFace, talkMove, type Face } from '../story/talk';
import { fromTransform, multiply, toSvgMatrix } from '../math/matrix';

export interface StickerInfo {
  kind: StickerKind;
  variant: string;
  name: string;
}

/** Every sticker on offer, in the order of the picker. */
export const STICKERS: StickerInfo[] = [
  { kind: 'eyes', variant: 'round', name: 'Round eyes' },
  { kind: 'eyes', variant: 'cute', name: 'Cute eyes' },
  { kind: 'eyes', variant: 'happy', name: 'Happy eyes' },
  { kind: 'eyes', variant: 'one', name: 'One eye' },
  { kind: 'mouth', variant: 'smile', name: 'Smile' },
  { kind: 'mouth', variant: 'talk', name: 'Talking mouth' },
  { kind: 'mouth', variant: 'laugh', name: 'Big laugh' },
  { kind: 'star', variant: 'twinkle', name: 'Twinkling star' },
  { kind: 'sparkle', variant: 'sparkles', name: 'Sparkles' },
  { kind: 'motion', variant: 'lines', name: 'Motion lines' },
];

/** Size of the sticker box in its own units (the shape's transform scales it). */
export const STICKER_BOX = 100;

const n2 = (v: number) => v.toFixed(2);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** A number 0..1 from the sticker id, so two stickers do not blink at the same moment. */
const seedOf = (id: string) => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 1000;
};

/** 1 = open, 0 = shut. Blinks about every 3 seconds, sometimes twice. */
export function eyeOpen(t: number, seed = 0): number {
  const period = 3.1 + seed * 1.2;
  const k = (t + seed * period) % period;
  const blink = (at: number) => {
    const d = Math.abs(k - at);
    return d < 0.09 ? 0.05 : d < 0.16 ? (d - 0.09) / 0.07 : 1;
  };
  return Math.min(blink(period - 0.25), seed > 0.6 ? blink(period - 0.6) : 1);
}

/** Where the pupils look (−1..1 each way): a slow look around with little rests. */
export function lookAt(t: number, seed = 0): { x: number; y: number } {
  const s = t * 0.55 + seed * 10;
  const x = Math.sin(s) * 0.8 + Math.sin(s * 2.3) * 0.2;
  const y = Math.sin(s * 0.7 + 1) * 0.35;
  return { x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)) };
}

/** How open a talking mouth is (0..1): talks for 2 s, then a short rest. */
export function talkOpen(t: number, seed = 0): number {
  const k = (t + seed * 3) % 3;
  if (k > 2.1) return 0.1;
  return 0.15 + 0.85 * Math.abs(Math.sin(k * 9.5)) * (0.7 + 0.3 * Math.sin(k * 3.1));
}

function eyes(variant: string, t: number, seed: number): string {
  const open = eyeOpen(t, seed);
  const look = lookAt(t, seed);
  const one = variant === 'one';
  const centres = one ? [0] : [-24, 24];
  let s = '';
  for (const cx of centres) {
    const rx = one ? 30 : 19;
    const ry = one ? 30 : 24;
    if (variant === 'happy') {
      // ^ ^ eyes that bounce a little.
      const b = Math.sin(t * 4 + seed * 6) * 2;
      s += `<path d="M${cx - 14} ${n2(6 + b)} Q${cx} ${n2(-14 + b)} ${cx + 14} ${n2(6 + b)}" fill="none" stroke="#1d1d24" stroke-width="7" stroke-linecap="round"/>`;
      continue;
    }
    const h = Math.max(1.5, ry * open);
    if (variant === 'cute') {
      s += `<ellipse cx="${cx}" cy="0" rx="${rx}" ry="${n2(h)}" fill="#1d1d24"/>`;
      if (open > 0.4) {
        const px = cx + look.x * 4;
        const py = look.y * 4;
        s += `<circle cx="${n2(px - 6)}" cy="${n2(py - 9 * open)}" r="${n2(6.5 * open)}" fill="#ffffff"/><circle cx="${n2(px + 6)}" cy="${n2(py + 6 * open)}" r="${n2(3 * open)}" fill="#ffffff"/>`;
      }
      continue;
    }
    // Round eyes: white with a black pupil that looks around.
    s += `<ellipse cx="${cx}" cy="0" rx="${rx}" ry="${n2(h)}" fill="#ffffff" stroke="#1d1d24" stroke-width="4"/>`;
    if (open > 0.3) {
      const pr = one ? 13 : 9;
      const px = cx + look.x * (rx - pr - 3);
      const py = Math.max(-h + pr, Math.min(h - pr, look.y * (ry - pr - 3)));
      s += `<circle cx="${n2(px)}" cy="${n2(py)}" r="${pr}" fill="#1d1d24"/><circle cx="${n2(px - pr * 0.35)}" cy="${n2(py - pr * 0.35)}" r="${n2(pr * 0.3)}" fill="#ffffff"/>`;
    }
  }
  return s;
}

function mouth(variant: string, t: number, seed: number): string {
  if (variant === 'talk') {
    const o = talkOpen(t, seed);
    const h = 4 + o * 22;
    return `<path d="M-26 0 Q0 ${n2(-h * 0.25)} 26 0 Q0 ${n2(h * 1.4)} -26 0 Z" fill="#7a1f2b" stroke="#1d1d24" stroke-width="5" stroke-linejoin="round"/>` + (o > 0.4 ? `<ellipse cx="0" cy="${n2(h * 0.75)}" rx="10" ry="${n2(h * 0.25)}" fill="#ff7f8f"/>` : '');
  }
  if (variant === 'laugh') {
    const b = 1 + Math.abs(Math.sin(t * 6 + seed * 5)) * 0.12;
    return `<g transform="scale(1 ${n2(b)})"><path d="M-30 -8 L30 -8 Q30 30 0 30 Q-30 30 -30 -8 Z" fill="#7a1f2b" stroke="#1d1d24" stroke-width="5" stroke-linejoin="round"/><path d="M-26 -8 L26 -8 L24 0 L-24 0 Z" fill="#ffffff"/><ellipse cx="0" cy="22" rx="13" ry="6" fill="#ff7f8f"/></g>`;
  }
  // Smile: a curve that grows a little bigger and smaller.
  const k = 1 + Math.sin(t * 2 + seed * 6) * 0.1;
  return `<path d="M-28 ${n2(-4 * k)} Q0 ${n2(26 * k)} 28 ${n2(-4 * k)}" fill="none" stroke="#1d1d24" stroke-width="6" stroke-linecap="round"/>`;
}

const starPath = (r: number, inner: number) => {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * inner : r;
    d += `${i ? 'L' : 'M'}${n2(Math.cos(a) * rr)} ${n2(Math.sin(a) * rr)}`;
  }
  return d + 'Z';
};

function star(t: number, seed: number): string {
  const k = 0.85 + 0.15 * Math.sin(t * 5 + seed * 6);
  const turn = Math.sin(t * 1.5 + seed * 3) * 10;
  const glint = (Math.sin(t * 2.3 + seed * 4) + 1) / 2;
  return `<g transform="rotate(${n2(turn)}) scale(${n2(k)})"><path d="${starPath(44, 0.45)}" fill="#ffd23f" stroke="#e09a00" stroke-width="4" stroke-linejoin="round"/><path d="${starPath(16, 0.4)}" fill="#fff6c2" opacity="${n2(0.5 + glint * 0.5)}"/></g>`;
}

/** A 4-point sparkle at (x, y), size r. */
const twinkle = (x: number, y: number, r: number, colour: string) =>
  `<path d="M${n2(x)} ${n2(y - r)} Q${n2(x + r * 0.16)} ${n2(y - r * 0.16)} ${n2(x + r)} ${n2(y)} Q${n2(x + r * 0.16)} ${n2(y + r * 0.16)} ${n2(x)} ${n2(y + r)} Q${n2(x - r * 0.16)} ${n2(y + r * 0.16)} ${n2(x - r)} ${n2(y)} Q${n2(x - r * 0.16)} ${n2(y - r * 0.16)} ${n2(x)} ${n2(y - r)} Z" fill="${colour}"/>`;

function sparkles(t: number, seed: number): string {
  const spots: [number, number, number, number][] = [
    [-22, -18, 22, 0],
    [24, -26, 14, 0.33],
    [16, 22, 18, 0.66],
    [-28, 24, 10, 0.5],
  ];
  let s = '';
  for (const [x, y, r, ph] of spots) {
    const k = (Math.sin((t * 1.6 + ph + seed) * Math.PI * 2) + 1) / 2;
    if (k < 0.05) continue;
    s += twinkle(x, y, r * (0.3 + 0.7 * k), ph > 0.4 ? '#fff3a8' : '#ffffff');
  }
  return `<g stroke="#e0b000" stroke-width="1.5">${s}</g>`;
}

function motion(t: number, seed: number): string {
  // Three lines that swish out one after another.
  let s = '';
  [-22, 0, 22].forEach((y, i) => {
    const k = ((t * 1.4 + seed + i * 0.18) % 1 + 1) % 1;
    const len = 60 * Math.sin(Math.PI * clamp01(k * 1.2));
    if (len < 2) return;
    const x0 = 34 - k * 20;
    s += `<path d="M${n2(x0)} ${y} Q${n2(x0 - len / 2)} ${n2(y - 6)} ${n2(x0 - len)} ${y}" fill="none" stroke="#1d1d24" stroke-width="6" stroke-linecap="round" opacity="${n2(0.4 + 0.6 * Math.sin(Math.PI * k))}"/>`;
  });
  return s;
}

// ---------------------------------------------------------------- the face of a talking picture

const INK = '#2a1a16';

/** One eye of a talking picture. `side`: -1 the left one, 1 the right one (for the eyebrow). */
export function talkEye(side: number, f: Face): string {
  const brow = (inner: number, outer: number) => `<path d="M${-side * 24} ${n2(-46 + inner)} Q${side * 2} ${n2(-54 + (inner + outer) / 2)} ${side * 26} ${n2(-46 + outer)}" fill="none" stroke="${INK}" stroke-width="7" stroke-linecap="round"/>`;
  // Laughing eyes: shut tight and round ("^").
  if (f.arc) return `<path d="M-24 10 Q0 ${n2(-34 + f.arc * 4)} 24 10" fill="none" stroke="${INK}" stroke-width="8" stroke-linecap="round"/>`;
  if (f.out) return `<path d="M-20 -20 L20 20 M20 -20 L-20 20" fill="none" stroke="${INK}" stroke-width="9" stroke-linecap="round"/>`;
  const rx = 30 * f.wide;
  const ry = Math.max(3, 35 * f.wide * f.open);
  const pr = 17 * f.pupil;
  const px = f.look.x * (rx - pr - 3);
  const py = Math.max(-ry + pr * 0.6, Math.min(ry - pr * 0.6, f.look.y * (35 - pr - 3)));
  let s = `<ellipse rx="${n2(rx)}" ry="${n2(ry)}" fill="#ffffff" stroke="${INK}" stroke-width="5.5"/>`;
  if (f.open > 0.3) s += `<ellipse cx="${n2(px)}" cy="${n2(py)}" rx="${n2(pr)}" ry="${n2(Math.min(pr * 1.1, ry - 3))}" fill="${INK}"/><circle cx="${n2(px - pr * 0.33)}" cy="${n2(py - pr * 0.4)}" r="${n2(pr * 0.34)}" fill="#ffffff"/><circle cx="${n2(px + pr * 0.32)}" cy="${n2(py + pr * 0.36)}" r="${n2(pr * 0.16)}" fill="#ffffff"/>`;
  if (f.feel === 'angry') s += brow(16, -8);
  if (f.feel === 'scared') s += brow(-14, 4);
  return s;
}

/** The mouth of a talking picture, open as wide as the voice is loud. */
export function talkMouth(f: Face, t: number): string {
  const angry = f.feel === 'angry';
  const scared = f.feel === 'scared';
  const w = scared ? 22 : angry ? 26 : f.feel === 'ticklish' ? 34 : 30;
  // How much it smiles (minus: the corners hang down).
  const c = angry ? -11 : scared ? -4 : 13;
  const o = f.mouth;
  if (f.round) return `<ellipse cy="14" rx="${n2(12 + o * 5)}" ry="${n2(12 + o * 12)}" fill="#7a1f2b" stroke="${INK}" stroke-width="6"/>`;
  if (o < 0.08) {
    if (scared) {
      const y = (i: number) => n2(Math.sin(t * 22 + i * 2) * 1.5 + (i % 2 ? 6 : -6));
      return `<path d="M-${w} 0 Q-${w * 0.75} ${y(0)} -${w / 2} 0 T0 0 T${w / 2} 0 T${w} 0" fill="none" stroke="${INK}" stroke-width="6" stroke-linecap="round"/>`;
    }
    return `<path d="M${-w} ${n2(-c * 0.45)} Q0 ${n2(c * 1.5)} ${w} ${n2(-c * 0.45)}" fill="none" stroke="${INK}" stroke-width="6.5" stroke-linecap="round"/>`;
  }
  const h = 6 + o * 38;
  const d = `M${-w} ${n2(-c * 0.4)} Q0 ${n2(c * 0.4 - h * 0.25)} ${w} ${n2(-c * 0.4)} C${n2(w * 1.05)} ${n2(h * 0.75)} ${n2(w * 0.55)} ${n2(h)} 0 ${n2(h)} C${n2(-w * 0.55)} ${n2(h)} ${n2(-w * 1.05)} ${n2(h * 0.75)} ${-w} ${n2(-c * 0.4)} Z`;
  const tongue = h > 14 ? `<ellipse cy="${n2(h * 0.8)}" rx="${n2(w * 0.45)}" ry="${n2(h * 0.16)}" fill="#ff7d86"/>` : '';
  return `<path d="${d}" fill="#7a1f2b"/>${tongue}<path d="${d}" fill="none" stroke="${INK}" stroke-width="6" stroke-linejoin="round"/>`;
}

const TALK_EYES: Record<string, number> = { 'talk-left': -1, 'talk-right': 1 };
/** A sticker that is part of a talking picture's face. */
export const isFacePart = (st: StickerData | undefined) => !!st && (st.variant in TALK_EYES || st.variant === 'talk-mouth');

const CALM: Face = { feel: null, open: 1, wide: 1, pupil: 1, arc: 0, look: { x: 0, y: 0 }, mouth: 0 };

const facePart = (st: StickerData, f: Face, t: number) => (st.kind === 'mouth' ? talkMouth(f, t) : talkEye(TALK_EYES[st.variant], f));

/** The sticker's own picture at time t (centred on 0,0, about 100 × 100). */
export function stickerBody(st: StickerData, t: number, seed = 0): string {
  if (isFacePart(st)) return facePart(st, CALM, t);
  switch (st.kind) {
    case 'eyes':
      return eyes(st.variant, t, seed);
    case 'mouth':
      return mouth(st.variant, t, seed);
    case 'star':
      return star(t, seed);
    case 'sparkle':
      return sparkles(t, seed);
    case 'motion':
      return motion(t, seed);
  }
}

/** Grows in with a little bounce when it appears. `k`: seconds since it appears. */
export function popIn(k: number): number {
  if (k <= 0) return 0;
  if (k >= 0.45) return 1;
  const x = k / 0.45;
  return Math.sin(x * Math.PI * 0.75) * 1.3 * (1 - x) + x;
}

/** When the sticker shows up in the video: when the picture is finished, from the start, or a set time. */
export function stickerFrom(st: StickerData, pictureDone: number): number {
  if (st.appear === 'start') return 0;
  if (typeof st.appear === 'number') return st.appear;
  return pictureDone;
}

/** Markup of a sticker at a time of this document's video (`time` undefined: while editing). */
export function stickerAt(doc: ProjectDocument, o: PathObject, time: number | undefined, pictureDone?: number): string {
  const st = o.sticker!;
  const own = fromTransform(o.transform);
  if (time === undefined) return stickerMarkup(o, toSvgMatrix(own), undefined, 0);
  const face = isFacePart(st) && st.appear === 'talk';
  // The mouth pops up a moment after the eyes.
  const from = face ? faceAt(doc) + (st.kind === 'mouth' ? 0.45 : 0) : stickerFrom(st, pictureDone ?? drawAnimTotal(doc));
  // The face sits on the picture, so it moves with it.
  const move = face ? talkMove(doc, time) : null;
  return stickerMarkup(o, toSvgMatrix(move ? multiply(move.matrix, own) : own), time, from, face && time >= from ? facePart(st, talkFace(doc, time), time) : undefined);
}

/**
 * Markup for a sticker shape. `time`: the video time, or undefined while editing
 * (then it shows still, fully there). `from`: when it appears.
 */
export function stickerMarkup(o: PathObject, matrix: string, time: number | undefined, from: number, picture?: string): string {
  const st = o.sticker!;
  const seed = seedOf(o.id);
  const k = time === undefined ? 1 : popIn(time - from);
  if (k <= 0) return '';
  const body = picture ?? stickerBody(st, time === undefined ? 0 : Math.max(0, time - from), seed);
  const op = o.opacity < 1 ? ` opacity="${o.opacity}"` : '';
  return `<g data-id="${o.id}" data-sticker="${st.kind}" transform="${matrix}"${op}><g transform="scale(${n2(k)})">${body}</g></g>`;
}

/** Seconds the stickers play in the video after the last one appears. */
export const STICKER_SHOW = 4;

/** Sticker shapes that are shown. */
export function stickerObjects(doc: ProjectDocument): PathObject[] {
  return Object.values(doc.objects).filter((o) => o.sticker && o.visible && doc.layers[o.layerId]?.visible !== false);
}

/** End of the stickers' show (0 when there are none), so the video is long enough to see them move. */
export function stickersEnd(doc: ProjectDocument): number {
  const st = stickerObjects(doc);
  if (!st.length) return 0;
  const done = drawAnimTotal(doc);
  return Math.max(talkEnd(doc), ...st.filter((o) => o.sticker!.appear !== 'talk').map((o) => stickerFrom(o.sticker!, done) + STICKER_SHOW));
}
