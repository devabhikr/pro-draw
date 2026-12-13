/**
 * Real hand: a hand drawn in code (not a picture) that holds a pen, pencil,
 * crayon, marker or brush. Because it is code, the pen can be swapped, the pen
 * always has the colour that is being used, and your own picture (a PNG) can sit
 * on top of the pen, or be the whole pen. The hand moves a little while it
 * works: the fingers press and the hand rocks, like a real hand.
 *
 * Everything is drawn along +x with the pen tip at 0,0 (pen units), then placed
 * and turned so the tip is on the drawing point and the arm goes down and to
 * the right, out of the picture.
 */
import type { ProjectDocument, RealHand, Vec2 } from '@/types/document';

export type RealPen = RealHand['linePen'];

export const REAL_PENS: [RealPen, string][] = [
  ['pencil', 'Pencil'],
  ['marker', 'Marker'],
  ['felt', 'Felt pen'],
  ['crayon', 'Crayon'],
  ['brush', 'Brush'],
  ['gel', 'Gel pen'],
];

export const SKINS: [string, string][] = [
  ['#f3cfb3', 'Light'],
  ['#e0ac82', 'Wheat'],
  ['#c68a5e', 'Tan'],
  ['#8d5a3b', 'Brown'],
  ['#5c3a26', 'Dark'],
];

export const DEFAULT_REAL_HAND: RealHand = { on: true, skin: SKINS[1][0], linePen: 'pencil', colourPen: 'auto', size: 1 };

export const realHandOf = (doc: Pick<ProjectDocument, 'theme'>): RealHand | null => {
  const h = doc.theme?.realHand;
  return h && h.on ? h : null;
};

/** The pen used for colouring: the one picked, or the one that fits "Colour with". */
export function colourPenOf(doc: Pick<ProjectDocument, 'theme'>, h: RealHand): RealPen {
  if (h.colourPen && h.colourPen !== 'auto') return h.colourPen;
  const b = doc.theme?.brush ?? 'brush';
  return b === 'crayon' ? 'crayon' : b === 'marker' ? 'marker' : b === 'pencil' ? 'pencil' : 'brush';
}

// ---------------------------------------------------------------- colours

const hex = (c: string | null | undefined, fallback: string) => {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((c ?? '').trim());
  if (!m) return fallback;
  const h = m[1].length === 3 ? m[1].replace(/./g, (x) => x + x) : m[1];
  return `#${h.toLowerCase()}`;
};

/** Mixes a colour with white (k > 0) or black (k < 0). */
export function shade(c: string, k: number): string {
  const h = hex(c, '#888888');
  const n = parseInt(h.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(k >= 0 ? v + (255 - v) * k : v * (1 + k)));
  return `#${ch.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('')}`;
}

// ---------------------------------------------------------------- pens (along +x, tip at 0,0)

/** How long each pen is (the topper sits at this end). */
export const PEN_LEN: Record<RealPen, number> = { pencil: 250, marker: 236, felt: 226, crayon: 150, brush: 285, gel: 240 };
const PEN_W: Record<RealPen, number> = { pencil: 8, marker: 11, felt: 10, crayon: 10, brush: 6, gel: 7 };

/** A round body from x0 to x1, half-width w, coloured c with a light top and dark bottom. */
const tube = (x0: number, x1: number, w: number, c: string, id: string, rx = 0) =>
  `<linearGradient id="${id}" x1="0" y1="${-w}" x2="0" y2="${w}" gradientUnits="userSpaceOnUse">` +
  `<stop offset="0" stop-color="${shade(c, -0.25)}"/><stop offset="0.28" stop-color="${shade(c, 0.45)}"/><stop offset="0.5" stop-color="${c}"/><stop offset="1" stop-color="${shade(c, -0.45)}"/></linearGradient>` +
  `<rect x="${x0}" y="${-w}" width="${x1 - x0}" height="${2 * w}" rx="${rx}" fill="url(#${id})"/>`;

/** The pen's own drawing, tinted with colour c. `u` makes gradient ids unique. */
export function penBody(pen: RealPen, c: string, id: string, lead = c): string {
  const u = `${id}P`;
  const L = PEN_LEN[pen];
  const w = PEN_W[pen];
  const dark = shade(c, -0.35);
  switch (pen) {
    case 'pencil':
      return (
        // sharpened wood cone, lead in the colour
        `<linearGradient id="${u}w" x1="0" y1="-8" x2="0" y2="8" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#c99b6d"/><stop offset="0.35" stop-color="#f6d7b0"/><stop offset="1" stop-color="#b88655"/></linearGradient>` +
        `<path d="M0 0 L26 -${w} L26 ${w} Z" fill="url(#${u}w)"/><path d="M0 0 L8 -2.6 L8 2.6 Z" fill="${lead === c ? dark : lead}"/>` +
        `<path d="M26 -${w} L22 -5 L26 -2 L22 1 L26 4 L22 6 L26 ${w}" fill="none" stroke="${c}" stroke-width="1.2" stroke-opacity="0.8"/>` +
        tube(26, L - 34, w, c, `${u}b`) +
        `<rect x="26" y="-2.6" width="${L - 60}" height="1.2" fill="#ffffff" opacity="0.35"/><rect x="26" y="3" width="${L - 60}" height="1" fill="#000000" opacity="0.18"/>` +
        tube(L - 34, L - 14, w + 0.5, '#c7c9cf', `${u}m`) +
        `<path d="M${L - 30} -${w + 0.5}v${2 * w + 1}M${L - 25} -${w + 0.5}v${2 * w + 1}M${L - 20} -${w + 0.5}v${2 * w + 1}" stroke="#8d9099" stroke-width="1"/>` +
        tube(L - 14, L, w, '#f28da0', `${u}e`, 4)
      );
    case 'marker':
      return (
        `<path d="M0 0 C2 -3 6 -4.5 12 -4.5 L12 4.5 C6 4.5 2 3 0 0 Z" fill="${c}"/>` +
        tube(12, 24, 7.5, '#2b2b2e', `${u}n`, 2) +
        tube(24, L - 54, w, '#f1f0ec', `${u}b`) +
        `<rect x="44" y="-${w - 2}" width="${L - 130}" height="${2 * w - 4}" rx="3" fill="${c}" opacity="0.9"/>` +
        `<rect x="48" y="-3" width="${L - 140}" height="2" rx="1" fill="#ffffff" opacity="0.45"/>` +
        tube(L - 56, L, w + 1.5, c, `${u}c`, 8) +
        `<rect x="${L - 50}" y="-${w + 4}" width="40" height="5" rx="2.5" fill="${dark}"/>`
      );
    case 'felt':
      return (
        `<path d="M0 0 L14 -3.5 L14 3.5 Z" fill="${c}"/><path d="M0 0 L14 -3.5 L14 -1 Z" fill="#ffffff" opacity="0.3"/>` +
        `<path d="M14 -4 L30 -${w} L30 ${w} L14 4 Z" fill="${shade(c, 0.55)}"/>` +
        tube(30, L, w, c, `${u}b`, 6) +
        `<rect x="70" y="-${w - 3}" width="70" height="${2 * w - 6}" rx="2" fill="#ffffff" opacity="0.92"/>` +
        `<rect x="78" y="-2" width="54" height="1.6" fill="${c}"/><rect x="78" y="1.5" width="38" height="1.4" fill="${c}" opacity="0.7"/>`
      );
    case 'crayon':
      return (
        `<path d="M0 -1 C3 -5 10 -${w} 20 -${w} L20 ${w} C10 ${w} 3 4 0 1 Z" fill="${c}"/><path d="M2 -2 C6 -5 12 -${w - 1} 20 -${w - 1}" fill="none" stroke="#ffffff" stroke-opacity="0.35" stroke-width="2"/>` +
        tube(20, L, w, c, `${u}b`, 2) +
        `<rect x="34" y="-${w}" width="${L - 58}" height="${2 * w}" fill="${shade(c, -0.12)}" opacity="0.6"/>` +
        `<path d="M40 -${w}v${2 * w}M${L - 30} -${w}v${2 * w}" stroke="${dark}" stroke-width="1.6"/>` +
        `<path d="M48 -5 l8 5 l8 -5 l8 5 l8 -5 l8 5 l8 -5 l8 5 l8 -5" fill="none" stroke="${dark}" stroke-width="1.4"/>` +
        `<rect x="${L - 74}" y="-3" width="30" height="6" rx="1" fill="#000000" opacity="0.22"/>`
      );
    case 'brush':
      return (
        `<linearGradient id="${u}h" x1="0" y1="-7" x2="0" y2="7" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${shade(c, -0.3)}"/><stop offset="0.3" stop-color="${shade(c, 0.35)}"/><stop offset="1" stop-color="${shade(c, -0.45)}"/></linearGradient>` +
        `<path d="M0 0 C3 -7 12 -9.5 26 -8 L26 8 C12 9.5 3 7 0 0 Z" fill="url(#${u}h)"/>` +
        `<path d="M6 -2 C12 -5 18 -6 26 -6 M8 2 C14 4 20 5 26 5" fill="none" stroke="#000000" stroke-opacity="0.18" stroke-width="0.8"/>` +
        tube(26, 44, 8, '#c7c9cf', `${u}m`, 1.5) +
        `<path d="M44 -7 L${L - 6} -${w - 1} Q${L + 2} 0 ${L - 6} ${w - 1} L44 7 Z" fill="url(#${u}w)"/>` +
        `<linearGradient id="${u}w" x1="0" y1="-7" x2="0" y2="7" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#5a3a24"/><stop offset="0.3" stop-color="#b9845a"/><stop offset="1" stop-color="#3f2817"/></linearGradient>` +
        `<path d="M${L - 50} -${w} L${L - 6} -${w - 1} Q${L + 2} 0 ${L - 6} ${w - 1} L${L - 50} ${w} Z" fill="${c}" opacity="0.85"/>`
      );
    case 'gel':
      return (
        `<circle cx="1.5" cy="0" r="1.5" fill="#55565c"/><path d="M1.5 -1.5 L12 -3.5 L12 3.5 L1.5 1.5 Z" fill="#b8bac2"/>` +
        tube(12, 40, 6.5, '#3b3c42', `${u}g`, 2) +
        `<path d="M14 -6.5v13M18 -6.5v13M22 -6.5v13M26 -6.5v13M30 -6.5v13M34 -6.5v13" stroke="#000000" stroke-opacity="0.4" stroke-width="1"/>` +
        `<rect x="40" y="-${w}" width="${L - 70}" height="${2 * w}" fill="#e8f2f8" opacity="0.55"/>` +
        `<rect x="38" y="-1.8" width="${L - 70}" height="3.6" fill="${c}"/>` +
        `<rect x="40" y="-${w}" width="${L - 70}" height="2" fill="#ffffff" opacity="0.8"/>` +
        tube(L - 32, L, w + 1, c, `${u}c`, 4) +
        `<path d="M${L - 28} -${w + 1} L${L - 80} -${w + 3} Q${L - 84} -${w + 1} ${L - 80} -${w}" fill="none" stroke="${dark}" stroke-width="3" stroke-linecap="round"/>`
      );
  }
}

// ---------------------------------------------------------------- the hand

/** The pen leans up and to the right at this angle (degrees). */
const PEN_ANGLE = -50;
const DIR = { x: Math.cos((PEN_ANGLE * Math.PI) / 180), y: Math.sin((PEN_ANGLE * Math.PI) / 180) };
const NRM = { x: -DIR.y, y: DIR.x };
/** A point `s` along the pen from its tip and `o` to the right of it (towards the hand). */
const at = (s: number, o: number): Vec2 => ({ x: s * DIR.x + o * NRM.x, y: s * DIR.y + o * NRM.y });
const f1 = (v: number) => v.toFixed(1);

interface Tone {
  lit: string;
  mid: string;
  dk: string;
  edge: string;
  nail: string;
}

/**
 * One round piece of a finger from a to b (radius ra to rb), shaded like a
 * cylinder lit from the top left.
 */
function bone(a: Vec2, b: Vec2, ra: number, rb: number, tone: Tone, id: string): string {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy) || 1;
  let nx = -dy / d;
  let ny = dx / d;
  // the lit side faces up and left
  if (nx + ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const r = (ra + rb) / 2;
  const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const g =
    `<linearGradient id="${id}" x1="${f1(m.x + nx * r)}" y1="${f1(m.y + ny * r)}" x2="${f1(m.x - nx * r)}" y2="${f1(m.y - ny * r)}" gradientUnits="userSpaceOnUse">` +
    `<stop offset="0" stop-color="${tone.mid}"/><stop offset="0.25" stop-color="${tone.lit}"/><stop offset="0.6" stop-color="${tone.mid}"/><stop offset="1" stop-color="${tone.dk}"/></linearGradient>`;
  const p1 = { x: a.x + nx * ra, y: a.y + ny * ra };
  const p2 = { x: b.x + nx * rb, y: b.y + ny * rb };
  const p3 = { x: b.x - nx * rb, y: b.y - ny * rb };
  const p4 = { x: a.x - nx * ra, y: a.y - ny * ra };
  const sweepB = nx * dy - ny * dx > 0 ? 1 : 0;
  return (
    `<defs>${g}</defs><path d="M${f1(p1.x)} ${f1(p1.y)} L${f1(p2.x)} ${f1(p2.y)} A${f1(rb)} ${f1(rb)} 0 0 ${sweepB} ${f1(p3.x)} ${f1(p3.y)} L${f1(p4.x)} ${f1(p4.y)} A${f1(ra)} ${f1(ra)} 0 0 ${sweepB} ${f1(p1.x)} ${f1(p1.y)} Z" ` +
    `fill="url(#${id})" stroke="${tone.edge}" stroke-width="0.9" stroke-opacity="0.45"/>`
  );
}

/** A finger: joints from the tip to the knuckle, radii at each joint, a nail at the tip, creases at the joints. */
function finger(pts: Vec2[], rs: number[], tone: Tone, id: string, nail = true): string {
  let out = '';
  // knuckle first, so the tip end is on top
  for (let i = pts.length - 2; i >= 0; i--) out += bone(pts[i + 1], pts[i], rs[i + 1], rs[i], tone, `${id}${i}`);
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1];
    const b = pts[i + 1];
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / d;
    const ny = (b.x - a.x) / d;
    const r = rs[i] * 0.75;
    const p = pts[i];
    out += `<path d="M${f1(p.x + nx * r)} ${f1(p.y + ny * r)} Q${f1(p.x + (b.x - a.x) / d * 2.5)} ${f1(p.y + (b.y - a.y) / d * 2.5)} ${f1(p.x - nx * r)} ${f1(p.y - ny * r)}" fill="none" stroke="${tone.edge}" stroke-width="0.8" opacity="0.3"/>`;
  }
  if (nail) {
    const a = pts[0];
    const b = pts[1];
    const d = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ux = (b.x - a.x) / d;
    const uy = (b.y - a.y) / d;
    const r = rs[0];
    const c = { x: a.x + ux * r * 0.75, y: a.y + uy * r * 0.75 };
    const ang = (Math.atan2(uy, ux) * 180) / Math.PI;
    out +=
      `<ellipse cx="${f1(c.x)}" cy="${f1(c.y)}" rx="${f1(r * 0.95)}" ry="${f1(r * 0.62)}" transform="rotate(${ang.toFixed(1)} ${f1(c.x)} ${f1(c.y)})" fill="${tone.nail}" stroke="${tone.edge}" stroke-width="0.7" stroke-opacity="0.55"/>` +
      `<ellipse cx="${f1(c.x - ux * 1.5 - 1.5)}" cy="${f1(c.y - uy * 1.5 - 1.5)}" rx="${f1(r * 0.45)}" ry="${f1(r * 0.18)}" transform="rotate(${ang.toFixed(1)} ${f1(c.x)} ${f1(c.y)})" fill="#ffffff" opacity="0.6"/>`;
  }
  return out;
}

/** Bends a list of finger joints about the knuckle (last point) by `deg`. */
function bend(pts: Vec2[], deg: number): Vec2[] {
  const k = pts[pts.length - 1];
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return pts.map((p) => ({ x: k.x + (p.x - k.x) * c - (p.y - k.y) * s, y: k.y + (p.x - k.x) * s + (p.y - k.y) * c }));
}

const smooth = (pts: Vec2[]) => {
  // closed Catmull-Rom curve through the points
  let d = `M${f1(pts[0].x)} ${f1(pts[0].y)}`;
  for (let i = 0; i < pts.length; i++) {
    const p0 = pts[(i - 1 + pts.length) % pts.length];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % pts.length];
    const p3 = pts[(i + 2) % pts.length];
    d += ` C${f1(p1.x + (p2.x - p0.x) / 6)} ${f1(p1.y + (p2.y - p0.y) / 6)} ${f1(p2.x - (p3.x - p1.x) / 6)} ${f1(p2.y - (p3.y - p1.y) / 6)} ${f1(p2.x)} ${f1(p2.y)}`;
  }
  return d + 'Z';
};

/**
 * The hand, around a pen that leans up and to the right (tip at 0,0): index
 * finger on the pen, thumb in front, middle finger under it, ring and little
 * finger curled, the back of the hand and the arm going down and to the right.
 * `press` (0..1) moves the fingers a little.
 */
function handParts(skin: string, u: string, press: number): { back: string; under: string; front: string } {
  const tone: Tone = { lit: shade(skin, 0.3), mid: skin, dk: shade(skin, -0.28), edge: shade(skin, -0.5), nail: shade(skin, 0.5) };
  const ptone: Tone = { ...tone, lit: shade(skin, 0.12), mid: shade(skin, -0.08), dk: shade(skin, -0.36) };
  const pr = press * 1.6;
  // Arm and wrist: down and to the right, out of the picture.
  const wristA = { x: 244, y: -128 };
  const wristB = { x: 182, y: -46 };
  const armDir = { x: 0.78, y: 0.62 };
  const far = 1400;
  const armA2 = { x: wristA.x + armDir.x * far + 20, y: wristA.y + armDir.y * far - 30 };
  const armB2 = { x: wristB.x + armDir.x * far - 20, y: wristB.y + armDir.y * far + 30 };
  const sx = (wristA.x + wristB.x) / 2;
  const sy = (wristA.y + wristB.y) / 2;
  const defs =
    `<linearGradient id="${u}a" x1="${f1(wristB.x)}" y1="${f1(wristB.y)}" x2="${f1(wristA.x)}" y2="${f1(wristA.y)}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${tone.dk}"/><stop offset="0.3" stop-color="${tone.mid}"/><stop offset="0.62" stop-color="${tone.lit}"/><stop offset="1" stop-color="${tone.dk}"/></linearGradient>` +
    `<radialGradient id="${u}k" cx="130" cy="-130" r="140" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${tone.lit}"/><stop offset="0.5" stop-color="${tone.mid}"/><stop offset="1" stop-color="${tone.dk}"/></radialGradient>` +
    `<filter id="${u}s" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="10"/></filter>` +
    `<filter id="${u}b" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3"/></filter>`;
  const backPts = [{ x: 60, y: -98 }, { x: 96, y: -128 }, { x: 150, y: -146 }, { x: 210, y: -146 }, wristA, { x: 226, y: -84 }, wristB, { x: 150, y: -28 }, { x: 112, y: -38 }, { x: 80, y: -62 }];
  const armPath = `M${f1(wristA.x)} ${f1(wristA.y)} L${f1(armA2.x)} ${f1(armA2.y)} L${f1(armB2.x)} ${f1(armB2.y)} L${f1(wristB.x)} ${f1(wristB.y)} Z`;
  const shadow = `<g transform="translate(22 26)" filter="url(#${u}s)" opacity="0.25"><path d="${armPath}" fill="#000"/><path d="${smooth(backPts)}" fill="#000"/></g>`;
  const arm = `<path d="${armPath}" fill="url(#${u}a)" stroke="${tone.edge}" stroke-width="1" stroke-opacity="0.4"/>`;
  const back =
    `<path d="${smooth(backPts)}" fill="url(#${u}k)" stroke="${tone.edge}" stroke-width="1" stroke-opacity="0.4"/>` +
    // soft blend where the hand meets the arm, tendons and knuckle shine
    `<ellipse cx="${f1(sx)}" cy="${f1(sy)}" rx="56" ry="26" transform="rotate(${f1(Math.atan2(wristA.y - wristB.y, wristA.x - wristB.x) * 180 / Math.PI)} ${f1(sx)} ${f1(sy)})" fill="${tone.mid}" filter="url(#${u}b)"/>` +
    `<path d="M84 -104 L196 -136 M104 -70 L200 -100 M130 -46 L204 -72" stroke="${tone.lit}" stroke-width="5" stroke-linecap="round" opacity="0.35" filter="url(#${u}b)"/>`;
  // Curled little and ring fingers (seen from the side, under the hand).
  const pinky = finger(bend([at(130, 108), at(116, 104), at(118, 90), at(142, 78)], -pr), [7.5, 8, 8.5, 9], ptone, `${u}p`, false);
  const ring = finger(bend([at(106, 94), at(90, 86), at(94, 70), at(126, 58)], -pr), [8.5, 9, 9.5, 10.5], ptone, `${u}r`, false);
  // Middle finger: under the pen, near the tip, holding it up.
  const middle = finger(bend([at(14, 12), at(36, 30), at(70, 44), at(112, 50)], pr * 0.6), [9, 9.5, 10.5, 11.5], ptone, `${u}m`);
  // Thumb: in front of the pen, tip near the index tip.
  const thumb = finger(bend([at(34, 18), at(64, 34), at(104, 58), at(150, 82)], -pr * 1.2), [10.5, 12, 14, 17], tone, `${u}t`);
  // Index finger: lies on the pen, pressing on it.
  const index = finger(bend([at(16, -9), at(42, -13), at(74, -14), at(114, -4)], pr), [9.5, 10.5, 11.5, 13], tone, `${u}i`);
  // The knuckle of the index finger and the ball of the thumb cover the finger ends (same shading as the back).
  const cover =
    `<path d="${smooth([{ x: 56, y: -100 }, { x: 80, y: -114 }, { x: 104, y: -104 }, { x: 102, y: -82 }, { x: 80, y: -72 }, { x: 62, y: -82 }])}" fill="url(#${u}k)"/>` +
    `<path d="${smooth([{ x: 140, y: -70 }, { x: 170, y: -84 }, { x: 196, y: -72 }, { x: 190, y: -50 }, { x: 162, y: -44 }, { x: 144, y: -54 }])}" fill="url(#${u}k)"/>` +
    `<path d="M66 -104 C76 -110 88 -110 98 -104" fill="none" stroke="${tone.lit}" stroke-width="3" stroke-linecap="round" opacity="0.6" filter="url(#${u}b)"/>`;
  return { back: `<defs>${defs}</defs>${shadow}${arm}${back}${pinky}${ring}`, under: middle, front: thumb + index + cover };
}

/** A picture placed on the far end of the pen (a topper), standing up from the end. */
function topperMarkup(h: RealHand, L: number): string {
  if (!h.topper) return '';
  const s = 70 * (h.topperSize ?? 1);
  const w = s * (h.topperAspect || 1);
  // The picture's bottom sits on the pen's end and its top points away from the tip.
  return `<g transform="translate(${L - 6} 0) rotate(90)"><image href="${h.topper}" x="${(-w / 2).toFixed(1)}" y="${(-s).toFixed(1)}" width="${w.toFixed(1)}" height="${s.toFixed(1)}" preserveAspectRatio="xMidYMax meet"/></g>`;
}

/** Your own picture as the whole pen: its tip on 0,0 and its far end along +x. */
function penPictureMarkup(h: RealHand): { body: string; len: number } | null {
  const pp = h.penPicture;
  if (!pp) return null;
  const dx = (pp.end.x - pp.tip.x) * pp.width;
  const dy = (pp.end.y - pp.tip.y) * pp.height;
  const d = Math.hypot(dx, dy) || 1;
  const len = 250;
  const k = len / d;
  const ang = (-Math.atan2(dy, dx) * 180) / Math.PI;
  return {
    body: `<g transform="rotate(${ang.toFixed(2)}) scale(${k.toFixed(4)}) translate(${(-pp.tip.x * pp.width).toFixed(1)} ${(-pp.tip.y * pp.height).toFixed(1)})"><image href="${pp.src}" width="${pp.width}" height="${pp.height}"/></g>`,
    len,
  };
}

/**
 * The real hand at point p holding `pen` in colour `paint`. `size` is the
 * normal tool size of the canvas, `t` is the time (the hand moves a little),
 * `lines`: the pen draws the lines (a pencil is then a normal yellow pencil).
 */
export function realHandMarkup(h: RealHand, p: Vec2, size: number, pen: RealPen, paint: string | null, t: number, lines = false): string {
  const c = hex(paint, pen === 'pencil' ? '#3a3a40' : '#c9c9c9');
  // Ids for the shading, the same for the same frame so every render is identical.
  const u = `rh${Math.round(p.x)}x${Math.round(p.y)}${pen}${c.slice(1)}${lines ? 'l' : ''}`;
  // A pencil drawing dark lines is a normal yellow pencil with a dark lead.
  const own = penPictureMarkup(h);
  const L = own ? own.len : PEN_LEN[pen];
  const press = 0.5 + 0.5 * Math.sin(t * 7.3);
  const rock = Math.sin(t * 2.1) * 1.6 + Math.sin(t * 5.7) * 0.6;
  const { back, under, front } = handParts(hex(h.skin, SKINS[1][0]), u, press);
  const body = own ? own.body : lines && pen === 'pencil' ? penBody(pen, '#f6b42c', u, c) : penBody(pen, c, u);
  const scale = (size / 100) * 1.5 * Math.max(0.3, h.size || 1);
  return (
    `<g transform="translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) rotate(${rock.toFixed(2)}) scale(${scale.toFixed(4)})" pointer-events="none" data-real-hand="${pen}">` +
    back +
    under +
    `<g transform="rotate(${PEN_ANGLE})">${body}${topperMarkup(h, L)}</g>` +
    front +
    `</g>`
  );
}
