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
export const PEN_LEN: Record<RealPen, number> = { pencil: 250, marker: 236, felt: 226, crayon: 205, brush: 285, gel: 240 };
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
/** A point `s` along the pen from its tip and `o` to the lower right of it. */
const at = (s: number, o: number): Vec2 => ({ x: s * DIR.x + o * NRM.x, y: s * DIR.y + o * NRM.y });
const f1 = (v: number) => v.toFixed(1);
const P = (x: number, y: number): Vec2 => ({ x, y });

/** A smooth curve through the points (closed, or open when `open`). */
function curve(pts: Vec2[], open = false): string {
  const n = pts.length;
  const get = (i: number) => (open ? pts[Math.max(0, Math.min(n - 1, i))] : pts[(i + n) % n]);
  let d = `M${f1(pts[0].x)} ${f1(pts[0].y)}`;
  for (let i = 0; i < (open ? n - 1 : n); i++) {
    const p0 = get(i - 1);
    const p1 = get(i);
    const p2 = get(i + 1);
    const p3 = get(i + 2);
    d += ` C${f1(p1.x + (p2.x - p0.x) / 6)} ${f1(p1.y + (p2.y - p0.y) / 6)} ${f1(p2.x - (p3.x - p1.x) / 6)} ${f1(p2.y - (p3.y - p1.y) / 6)} ${f1(p2.x)} ${f1(p2.y)}`;
  }
  return open ? d : d + 'Z';
}

const ellipse = (c: Vec2, rx: number, ry: number, deg: number, attrs: string) =>
  `<ellipse cx="${f1(c.x)}" cy="${f1(c.y)}" rx="${f1(rx)}" ry="${f1(ry)}" transform="rotate(${deg} ${f1(c.x)} ${f1(c.y)})" ${attrs}/>`;

/** How far up the pen the fingers hold it (a brush is held on its handle, above the bristles). */
const GRIP: Record<RealPen, number> = { pencil: 0, marker: 12, felt: 10, crayon: 0, brush: 40, gel: 6 };

/**
 * A right hand holding a pen that leans up and to the right (tip at 0,0), seen
 * from the thumb side: the index finger lies on the pen, the thumb pinches it
 * from the front, the middle finger holds it from below, the ring and little
 * fingers curl under, and the wrist and arm go off to the right.
 * `press` (0..1) moves the thumb and finger a little.
 */
function handParts(skin: string, u: string, press: number): { back: string; front: string } {
  const lit = shade(skin, 0.32);
  const mid = skin;
  const dk = shade(skin, -0.22);
  const line = shade(skin, -0.55);
  const nail = shade(shade(skin, 0.55), -0.04);
  const pr = press * 1.4;
  const defs =
    `<linearGradient id="${u}a" x1="262" y1="-130" x2="228" y2="-20" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${lit}"/><stop offset="0.45" stop-color="${mid}"/><stop offset="1" stop-color="${dk}"/></linearGradient>` +
    `<linearGradient id="${u}h" x1="0" y1="-150" x2="0" y2="12" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${lit}"/><stop offset="0.45" stop-color="${mid}"/><stop offset="1" stop-color="${dk}"/></linearGradient>` +
    `<linearGradient id="${u}t" x1="0" y1="-64" x2="0" y2="-12" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${lit}"/><stop offset="0.5" stop-color="${mid}"/><stop offset="1" stop-color="${dk}"/></linearGradient>` +
    `<linearGradient id="${u}i" x1="${f1(at(90, -20).x)}" y1="${f1(at(90, -20).y)}" x2="${f1(at(90, 12).x)}" y2="${f1(at(90, 12).y)}" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${mid}"/><stop offset="0.3" stop-color="${lit}"/><stop offset="0.7" stop-color="${mid}"/><stop offset="1" stop-color="${dk}"/></linearGradient>` +
    `<filter id="${u}s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="7"/></filter>` +
    `<filter id="${u}b" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.5"/></filter>`;
  const arm = `M206 -124 C380 -100 560 -60 2200 470 L2150 620 C560 90 400 12 232 -22 Z`;
  const handPts = [P(96, -140), P(132, -144), P(174, -136), P(214, -126), P(244, -108), P(254, -70), P(244, -30), P(214, -14), P(188, -2), P(164, 6), P(140, 9), P(114, 11), P(88, 9), P(58, 5), P(32, 1), P(16, -4), P(12, -13), P(24, -24), P(52, -52), P(74, -92)];
  const hand = curve(handPts);
  // outline of the hand, but not across the wrist (the hand and arm are one piece of skin)
  const handEdge = curve([...handPts.slice(7), ...handPts.slice(0, 4), P(236, -120)], true);
  const edge = `stroke="${line}" stroke-width="1.2" stroke-opacity="0.45"`;
  const back =
    `<defs>${defs}</defs>` +
    // soft shadow on the paper
    `<g transform="translate(10 16)" opacity="0.2" filter="url(#${u}s)"><path d="${arm}" fill="#000"/><path d="${hand}" fill="#000"/></g>` +
    `<path d="${arm}" fill="url(#${u}a)" ${edge}/>` +
    `<path d="${hand}" fill="url(#${u}h)"/>` +
    `<path d="${handEdge}" fill="none" ${edge}/>` +
    // the wrist bends: a soft crease and the light along the back of the hand
    `<path d="M236 -112 C244 -90 246 -60 240 -34" fill="none" stroke="${dk}" stroke-width="4" opacity="0.35" filter="url(#${u}b)"/>` +
    `<path d="M120 -136 C160 -134 200 -124 236 -108" fill="none" stroke="${lit}" stroke-width="6" stroke-linecap="round" opacity="0.55" filter="url(#${u}b)"/>` +
    // curled little and ring fingers: their folds along the bottom
    `<path d="M186 -2 C182 -12 172 -16 160 -14 M162 6 C160 -4 150 -8 138 -6 M114 10 C112 2 104 -2 92 0" fill="none" stroke="${line}" stroke-width="1.1" opacity="0.45"/>` +
    `<path d="M150 4 C156 0 166 0 172 2 M124 8 C130 4 140 4 146 6" fill="none" stroke="${lit}" stroke-width="2.5" stroke-linecap="round" opacity="0.5" filter="url(#${u}b)"/>` +
    // middle finger under the pen, with its nail near the tip
    ellipse(P(22, -8), 7, 3.2, -22, `fill="${nail}" stroke="${line}" stroke-width="0.7" stroke-opacity="0.5"`) +
    `<path d="M30 -2 C50 0 70 2 92 0" fill="none" stroke="${dk}" stroke-width="3" opacity="0.4" filter="url(#${u}b)"/>`;
  // Index finger: lies along the pen, its big knuckle over the pen.
  const idx = curve([at(22, -3), at(28, -10), at(45, -13), at(70, -15.5), at(92, -14), at(112, -18), at(138, -17), at(160, -13), P(128, -143), P(122, -126), at(160, 12), at(140, 12), at(115, 8.5), at(85, 6.5), at(55, 5.5), at(32, 4.5), at(24, 1.5)]);
  const crease = (s0: number) => `M${f1(at(s0, -15).x)} ${f1(at(s0, -15).y)} Q${f1(at(s0 + 3, -5).x)} ${f1(at(s0 + 3, -5).y)} ${f1(at(s0, 5).x)} ${f1(at(s0, 5).y)}`;
  const index =
    `<g transform="translate(${f1(NRM.x * pr)} ${f1(NRM.y * pr)})">` +
    // the finger's shadow on the pen and thumb
    `<path d="${curve([at(30, 8), at(80, 10), at(130, 14), at(160, 16)], true)}" fill="none" stroke="#000" stroke-width="5" opacity="0.22" filter="url(#${u}b)"/>` +
    `<path d="${idx}" fill="url(#${u}i)" ${edge}/>` +
    ellipse(at(31, -7.5), 8.5, 3.6, PEN_ANGLE, `fill="${nail}" stroke="${line}" stroke-width="0.7" stroke-opacity="0.5"`) +
    ellipse(at(32, -9), 5, 1.2, PEN_ANGLE, `fill="#ffffff" opacity="0.65"`) +
    `<path d="${crease(62)} ${crease(104)}" fill="none" stroke="${line}" stroke-width="1" opacity="0.4"/>` +
    ellipse(at(150, -6), 13, 8, PEN_ANGLE, `fill="${lit}" opacity="0.5" filter="url(#${u}b)"`) +
    `</g>`;
  // Thumb: pinches the pen from the front, its tip just behind the index tip.
  const th = [P(26, -26), P(36, -38), P(60, -47), P(84, -55), P(112, -61), P(144, -63), P(176, -59), P(206, -48), P(216, -30), P(190, -24), P(156, -22), P(120, -20), P(88, -16), P(58, -12), P(36, -12), P(26, -18)];
  const thumb =
    `<g transform="translate(${f1(-DIR.x * pr * 1.5)} ${f1(-DIR.y * pr * 1.5)})">` +
    `<path d="${curve(th)}" fill="url(#${u}t)"/>` +
    // outline only where the thumb is not joined to the hand
    `<path d="${curve([P(132, -21), P(120, -20), P(88, -16), P(58, -12), P(36, -12), P(26, -18), P(26, -26), P(36, -38), P(60, -47), P(84, -55), P(112, -61), P(144, -63), P(170, -60)], true)}" fill="none" ${edge}/>` +
    ellipse(P(39, -31), 9.5, 4.6, -24, `fill="${nail}" stroke="${line}" stroke-width="0.7" stroke-opacity="0.5"`) +
    ellipse(P(38, -33), 5.5, 1.3, -24, `fill="#ffffff" opacity="0.65"`) +
    `<path d="M86 -54 Q80 -38 88 -17" fill="none" stroke="${line}" stroke-width="1" opacity="0.35"/>` +
    `<path d="M50 -44 C80 -54 120 -60 160 -60" fill="none" stroke="${lit}" stroke-width="4" stroke-linecap="round" opacity="0.5" filter="url(#${u}b)"/>` +
    `</g>`;
  return { back, front: index + thumb };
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
  const { back, front } = handParts(hex(h.skin, SKINS[1][0]), u, press);
  // The hand holds a brush on its handle: move the hand up the pen.
  const g = own ? 0 : GRIP[pen];
  const hold = g ? `translate(${f1(DIR.x * g)} ${f1(DIR.y * g)})` : '';
  const body = own ? own.body : lines && pen === 'pencil' ? penBody(pen, '#f6b42c', u, c) : penBody(pen, c, u);
  const scale = (size / 100) * 1.5 * Math.max(0.3, h.size || 1);
  return (
    `<g transform="translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) rotate(${rock.toFixed(2)}) scale(${scale.toFixed(4)})" pointer-events="none" data-real-hand="${pen}">` +
    `<g transform="${hold}">${back}</g>` +
    `<g transform="rotate(${PEN_ANGLE})">${body}${topperMarkup(h, L)}</g>` +
    `<g transform="${hold}">${front}</g>` +
    `</g>`
  );
}
