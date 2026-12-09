/**
 * Video themes: the board the picture is drawn on (paper, notebook, chalkboard,
 * easel), a frame around it, the colour box the colours are picked from
 * (paint dishes, paint palette, crayons, pencils) and where it sits, and the
 * tool that colours the shapes in. Everything is plain SVG markup in document
 * coordinates, so the canvas, PNG export and video all look the same.
 */
import type { PathObject, ProjectDocument, Vec2, VideoTheme } from '@/types/document';

export const DEFAULT_THEME: VideoTheme = { board: 'none', frame: 'none', colourBox: 'dishes', boxPlace: 'bottom', brush: 'brush' };

export const themeOf = (doc: Pick<ProjectDocument, 'theme'>): VideoTheme => ({ ...DEFAULT_THEME, ...doc.theme });

const BOARD_COLOUR: Record<Exclude<VideoTheme['board'], 'none'>, string> = {
  paper: '#fbf7ee',
  notebook: '#fffef8',
  chalkboard: '#29463b',
  easel: '#ffffff',
};

/** Neon: glowing lines and colours on a dark night board. */
export const neonOn = (doc: Pick<ProjectDocument, 'theme'>) => !!doc.theme?.neon;
export const NEON_NIGHT = '#0b0820';
export const NEON_LINES: [string, string][] = [
  ['#3ef0ff', 'Blue'],
  ['#ff4fd8', 'Pink'],
  ['#7dff4f', 'Green'],
  ['#ffe94f', 'Yellow'],
  ['#ffffff', 'White'],
];
export const NEON_BOARDS: [NonNullable<VideoTheme['neonBoard']>, string][] = [
  ['night', 'Night sky'],
  ['black', 'Black'],
  ['blue', 'Dark blue'],
  ['purple', 'Purple'],
  ['board', 'Board above'],
];
const NEON_PLAIN: Record<string, string> = { black: '#050507', blue: '#071a3a', purple: '#24093d' };
/** Neon on a dark background of its own (not the normal board). */
const neonDark = (doc: Pick<ProjectDocument, 'theme'>) => neonOn(doc) && doc.theme?.neonBoard !== 'board';
export const neonLine = (doc: Pick<ProjectDocument, 'theme'>) => doc.theme?.neonLine ?? NEON_LINES[0][0];

/** Glow filter for neon (in document units: `u` is the short side of the canvas). */
export function neonDefs(u: number): string {
  return (
    `<defs><filter id="neon-glow" x="-25%" y="-25%" width="150%" height="150%" color-interpolation-filters="sRGB">` +
    `<feColorMatrix in="SourceGraphic" type="saturate" values="1.5" result="vivid"/>` +
    `<feGaussianBlur in="vivid" stdDeviation="${(u * 0.005).toFixed(2)}" result="near"/>` +
    `<feGaussianBlur in="vivid" stdDeviation="${(u * 0.016).toFixed(2)}" result="far"/>` +
    `<feMerge><feMergeNode in="far"/><feMergeNode in="near"/><feMergeNode in="near"/><feMergeNode in="vivid"/></feMerge></filter></defs>`
  );
}

/** A layer's markup with the neon glow on it (unchanged when neon is off). */
export function neonWrap(doc: Pick<ProjectDocument, 'theme' | 'canvas'>, inner: string): string {
  if (!neonOn(doc) || !inner) return inner;
  return `${neonDefs(Math.min(doc.canvas.width, doc.canvas.height))}<g filter="url(#neon-glow)">${inner}</g>`;
}

/** The colour behind the picture: the board's colour, or null for the page colour. */
export function boardColour(doc: Pick<ProjectDocument, 'theme'>): string | null {
  if (neonDark(doc)) return NEON_PLAIN[doc.theme?.neonBoard ?? ''] ?? NEON_NIGHT;
  const b = themeOf(doc).board;
  return b === 'none' ? null : BOARD_COLOUR[b];
}

const CHALK = '#f2f0e6';

const luminance = (c: string) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(c.trim());
  if (!m) return 1;
  const n = parseInt(m[1], 16);
  return (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255;
};

export const isChalk = (doc: Pick<ProjectDocument, 'theme'>) => themeOf(doc).board === 'chalkboard' && !neonOn(doc);

/** Dark lines change colour on this board (chalk, or neon). */
export const changesInk = (doc: Pick<ProjectDocument, 'theme'>) => isChalk(doc) || neonOn(doc);

/** On a chalkboard, black and very dark lines are drawn in white chalk; with neon, in the neon colour. */
export function inkColour(doc: Pick<ProjectDocument, 'theme'>, c: string): string {
  if (luminance(c) >= 0.25) return c;
  return neonOn(doc) ? neonLine(doc) : isChalk(doc) ? CHALK : c;
}

/** The shape with its line in chalk (on a chalkboard), else unchanged. */
export function chalkObject(doc: Pick<ProjectDocument, 'theme'>, o: PathObject): PathObject {
  const p = o.stroke.paint;
  if (!changesInk(doc) || p.kind !== 'solid') return o;
  const c = inkColour(doc, p.color);
  return c === p.color ? o : { ...o, stroke: { ...o.stroke, paint: { ...p, color: c } } };
}

/** Small deterministic random numbers, so every frame is the same. */
function rng(seed: number) {
  let h = seed >>> 0 || 1;
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

const n2 = (v: number) => v.toFixed(1);

/** Space the board and frame take at each edge, so the colour box sits inside them. */
export function themeInset(doc: Pick<ProjectDocument, 'theme' | 'canvas'>): { top: number; right: number; bottom: number; left: number } {
  const t = themeOf(doc);
  const { width: W, height: H } = doc.canvas;
  const u = Math.min(W, H);
  let e = 0;
  if (t.frame !== 'none') e = Math.max(e, frameWidth(u, t.frame));
  if (t.board === 'chalkboard') e = Math.max(e, u * 0.035);
  const out = { top: e, right: e, bottom: e, left: e };
  if (t.board === 'easel') {
    out.left = Math.max(e, W * 0.07);
    out.right = Math.max(e, W * 0.07);
    out.top = Math.max(e, H * 0.05);
    out.bottom = Math.max(e, H * 0.15);
  }
  if (t.board === 'notebook') out.left = Math.max(out.left, W * 0.09);
  return out;
}

const frameWidth = (u: number, f: VideoTheme['frame']) => (f === 'stars' ? u * 0.05 : f === 'crayon' ? u * 0.03 : u * 0.035);

/** Board drawn behind the picture. */
export function themeBackMarkup(doc: Pick<ProjectDocument, 'theme' | 'canvas'>): string {
  const t = themeOf(doc);
  const { width: W, height: H } = doc.canvas;
  const u = Math.min(W, H);
  const rand = rng(7);
  if (neonDark(doc) && doc.theme?.neonBoard && doc.theme.neonBoard !== 'night') return `<rect width="${W}" height="${H}" fill="${boardColour(doc)}"/>`;
  if (neonDark(doc)) {
    // Night sky: dark blue-purple with a soft light in the middle and tiny stars.
    let stars = '';
    for (let i = 0; i < 70; i++) stars += `<circle cx="${n2(rand() * W)}" cy="${n2(rand() * H)}" r="${n2(u * (0.0015 + rand() * 0.0025))}" opacity="${(0.25 + rand() * 0.5).toFixed(2)}"/>`;
    return (
      `<defs><radialGradient id="th-night" cx="50%" cy="45%" r="75%"><stop offset="0" stop-color="#1d1546"/><stop offset="1" stop-color="${NEON_NIGHT}"/></radialGradient></defs>` +
      `<rect width="${W}" height="${H}" fill="url(#th-night)"/><g fill="#ffffff">${stars}</g>`
    );
  }
  switch (t.board) {
    case 'none':
      return '';
    case 'paper':
      return (
        `<defs><filter id="th-grain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${(900 / u).toFixed(3)}" numOctaves="2" seed="4"/>` +
        `<feColorMatrix values="0 0 0 0 0.55  0 0 0 0 0.47  0 0 0 0 0.33  0 0 0 0.9 -0.35"/></filter>` +
        `<radialGradient id="th-vig" cx="50%" cy="50%" r="75%"><stop offset="0.6" stop-color="#e8dcc0" stop-opacity="0"/><stop offset="1" stop-color="#d9c79f" stop-opacity="0.55"/></radialGradient></defs>` +
        `<rect width="${W}" height="${H}" fill="${BOARD_COLOUR.paper}"/><rect width="${W}" height="${H}" filter="url(#th-grain)" opacity="0.5"/><rect width="${W}" height="${H}" fill="url(#th-vig)"/>`
      );
    case 'notebook': {
      const step = H / 16;
      let lines = '';
      for (let y = H * 0.16; y < H - step * 0.3; y += step) lines += `<line x1="0" x2="${W}" y1="${n2(y)}" y2="${n2(y)}"/>`;
      const holes = [0.2, 0.5, 0.8].map((f) => `<circle cx="${n2(W * 0.04)}" cy="${n2(H * f)}" r="${n2(u * 0.022)}"/>`).join('');
      return (
        `<rect width="${W}" height="${H}" fill="${BOARD_COLOUR.notebook}"/>` +
        `<g stroke="#a9c8ee" stroke-width="${(u * 0.0028).toFixed(2)}">${lines}</g>` +
        `<line x1="${n2(W * 0.09)}" x2="${n2(W * 0.09)}" y1="0" y2="${H}" stroke="#ef8e8e" stroke-width="${(u * 0.004).toFixed(2)}"/>` +
        `<g fill="#e7e3d8" stroke="#cfc9ba" stroke-width="${(u * 0.003).toFixed(2)}">${holes}</g>`
      );
    }
    case 'chalkboard': {
      let smudges = '';
      for (let i = 0; i < 16; i++)
        smudges += `<ellipse cx="${n2(rand() * W)}" cy="${n2(rand() * H)}" rx="${n2(u * (0.08 + rand() * 0.25))}" ry="${n2(u * (0.03 + rand() * 0.08))}" transform="rotate(${n2(rand() * 40 - 20)} ${n2(rand() * W)} ${n2(rand() * H)})" opacity="${(0.015 + rand() * 0.02).toFixed(3)}"/>`;
      return (
        `<defs><filter id="th-dust" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="${(700 / u).toFixed(3)}" numOctaves="2" seed="9"/>` +
        `<feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.8 -0.4"/></filter></defs>` +
        `<rect width="${W}" height="${H}" fill="${BOARD_COLOUR.chalkboard}"/><g fill="#ffffff">${smudges}</g><rect width="${W}" height="${H}" filter="url(#th-dust)" opacity="0.12"/>`
      );
    }
    case 'easel': {
      const cx = W / 2;
      const leg = (x1: number, x2: number, w: number, c: string) =>
        `<path d="M${n2(x1 - w / 2)} ${n2(H * 0.01)} L${n2(x1 + w / 2)} ${n2(H * 0.01)} L${n2(x2 + w / 2)} ${H} L${n2(x2 - w / 2)} ${H} Z" fill="${c}"/>`;
      const lw = u * 0.035;
      return (
        `<defs><linearGradient id="th-wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6e7cd"/><stop offset="1" stop-color="#ecd5ae"/></linearGradient></defs>` +
        `<rect width="${W}" height="${H}" fill="url(#th-wall)"/>` +
        leg(cx, cx, lw, '#8a5a30') +
        leg(cx - W * 0.05, W * 0.12, lw, '#a8713f') +
        leg(cx + W * 0.05, W * 0.88, lw, '#a8713f') +
        `<rect x="${n2(W * 0.07 + u * 0.01)}" y="${n2(H * 0.05 + u * 0.012)}" width="${n2(W * 0.86)}" height="${n2(H * 0.83)}" fill="#000" opacity="0.12"/>` +
        `<rect x="${n2(W * 0.07)}" y="${n2(H * 0.05)}" width="${n2(W * 0.86)}" height="${n2(H * 0.83)}" fill="#ffffff" stroke="#e2dacb" stroke-width="${(u * 0.003).toFixed(2)}"/>`
      );
    }
  }
}

export const STAR = (cx: number, cy: number, r: number, rot: number, fill: string) => {
  const pts: string[] = [];
  for (let i = 0; i < 10; i++) {
    const a = ((rot + i * 36 - 90) * Math.PI) / 180;
    const rr = i % 2 ? r * 0.45 : r;
    pts.push(`${n2(cx + Math.cos(a) * rr)},${n2(cy + Math.sin(a) * rr)}`);
  }
  return `<polygon points="${pts.join(' ')}" fill="${fill}"/>`;
};

export const KID_COLOURS = ['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#6a4c93', '#ff924c'];

/** Frame drawn over the edges of the picture (the chalkboard and easel bring their own wood). */
export function themeFrontMarkup(doc: Pick<ProjectDocument, 'theme' | 'canvas'>): string {
  const t = themeOf(doc);
  const { width: W, height: H } = doc.canvas;
  const u = Math.min(W, H);
  let out = '';
  const wood = (e: number) =>
    `<defs><linearGradient id="th-wood" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b57a43"/><stop offset="0.5" stop-color="#9a6332"/><stop offset="1" stop-color="#7c4d26"/></linearGradient></defs>` +
    `<path d="M0 0H${W}V${H}H0Z M${n2(e)} ${n2(e)}V${n2(H - e)}H${n2(W - e)}V${n2(e)}Z" fill="url(#th-wood)" fill-rule="evenodd"/>` +
    `<rect x="${n2(e)}" y="${n2(e)}" width="${n2(W - 2 * e)}" height="${n2(H - 2 * e)}" fill="none" stroke="#5a3519" stroke-opacity="0.55" stroke-width="${(e * 0.14).toFixed(2)}"/>` +
    `<rect x="${n2(e * 0.25)}" y="${n2(e * 0.25)}" width="${n2(W - e * 0.5)}" height="${n2(H - e * 0.5)}" fill="none" stroke="#d9a46c" stroke-opacity="0.6" stroke-width="${(e * 0.08).toFixed(2)}"/>`;
  if (t.board === 'chalkboard') {
    const e = u * 0.035;
    out += wood(e);
    // Chalk and a duster on the bottom ledge.
    const y = H - e * 0.62;
    out +=
      `<rect x="${n2(W * 0.72)}" y="${n2(y - e * 0.16)}" width="${n2(e * 1.6)}" height="${n2(e * 0.32)}" rx="${n2(e * 0.16)}" fill="#f4f2ea"/>` +
      `<rect x="${n2(W * 0.72 + e * 2)}" y="${n2(y - e * 0.16)}" width="${n2(e * 1.2)}" height="${n2(e * 0.32)}" rx="${n2(e * 0.16)}" fill="#ffe27a"/>` +
      `<rect x="${n2(W * 0.82)}" y="${n2(y - e * 0.3)}" width="${n2(e * 2.6)}" height="${n2(e * 0.6)}" rx="${n2(e * 0.1)}" fill="#3a5bb0"/><rect x="${n2(W * 0.82)}" y="${n2(y + e * 0.08)}" width="${n2(e * 2.6)}" height="${n2(e * 0.22)}" fill="#d8d3c4"/>`;
  }
  if (t.board === 'easel') {
    // The ledge the picture stands on and the clamp at the top.
    const y = H * 0.88;
    out +=
      `<rect x="${n2(W * 0.04)}" y="${n2(y)}" width="${n2(W * 0.92)}" height="${n2(H * 0.04)}" rx="${n2(u * 0.006)}" fill="#a8713f"/><rect x="${n2(W * 0.04)}" y="${n2(y)}" width="${n2(W * 0.92)}" height="${n2(H * 0.012)}" fill="#c48b52"/>` +
      `<rect x="${n2(W / 2 - u * 0.05)}" y="0" width="${n2(u * 0.1)}" height="${n2(H * 0.075)}" rx="${n2(u * 0.008)}" fill="#8a5a30"/>`;
  }
  if (t.frame === 'wood' && t.board !== 'chalkboard') out += wood(frameWidth(u, 'wood'));
  if (t.frame === 'crayon') {
    const e = frameWidth(u, 'crayon');
    const seg = u * 0.09;
    const sides: [number, number, number, number][] = [
      [0, e / 2, W, e / 2],
      [W - e / 2, 0, W - e / 2, H],
      [W, H - e / 2, 0, H - e / 2],
      [e / 2, H, e / 2, 0],
    ];
    let i = 0;
    for (const [x1, y1, x2, y2] of sides) {
      const len = Math.hypot(x2 - x1, y2 - y1);
      for (let d = 0; d < len; d += seg) {
        const f1 = d / len;
        const f2 = Math.min(1, (d + seg) / len);
        out += `<line x1="${n2(x1 + (x2 - x1) * f1)}" y1="${n2(y1 + (y2 - y1) * f1)}" x2="${n2(x1 + (x2 - x1) * f2)}" y2="${n2(y1 + (y2 - y1) * f2)}" stroke="${KID_COLOURS[i++ % KID_COLOURS.length]}" stroke-width="${n2(e)}"/>`;
      }
    }
    out += `<rect x="${n2(e)}" y="${n2(e)}" width="${n2(W - 2 * e)}" height="${n2(H - 2 * e)}" fill="none" stroke="#ffffff" stroke-width="${n2(e * 0.18)}"/>`;
  }
  if (t.frame === 'stars') {
    const e = frameWidth(u, 'stars');
    out += `<path d="M0 0H${W}V${H}H0Z M${n2(e)} ${n2(e)}V${n2(H - e)}H${n2(W - e)}V${n2(e)}Z" fill="#2b2d6e" fill-rule="evenodd"/>`;
    const r = e * 0.36;
    const step = e * 1.15;
    let i = 0;
    const along = (x1: number, y1: number, x2: number, y2: number) => {
      const len = Math.hypot(x2 - x1, y2 - y1);
      const n = Math.max(1, Math.round(len / step));
      for (let k = 0; k < n; k++) {
        const f = (k + 0.5) / n;
        out += STAR(x1 + (x2 - x1) * f, y1 + (y2 - y1) * f, r, (i * 17) % 72, KID_COLOURS[i++ % KID_COLOURS.length]);
      }
    };
    along(0, e / 2, W, e / 2);
    along(W - e / 2, e, W - e / 2, H - e);
    along(W, H - e / 2, 0, H - e / 2);
    along(e / 2, H - e, e / 2, e);
  }
  out += logoMarkup(doc);
  return out;
}

/** A whole SVG (for the canvas view and thumbnails). */
export function themeSvg(doc: Pick<ProjectDocument, 'theme' | 'canvas'>, part: 'back' | 'front', w?: number, h?: number): string {
  const body = part === 'back' ? themeBackMarkup(doc) : themeFrontMarkup(doc);
  if (!body) return '';
  const { width: W, height: H } = doc.canvas;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w ?? W}" height="${h ?? H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;
}

// ---------------------------------------------------------------- colour box

export interface ColourBox {
  /** Where the tool picks each colour (document coordinates). */
  pos: Map<string, Vec2>;
  /** Size unit of the box. */
  r: number;
  /** `wiggle`: degrees the picked colour is turned (it wiggles when picked). */
  markup: (active: string | null, wiggle?: number) => string;
}

/** Crayon along +x with its tip at 0,0 (14 wide, 90 long). */
export const CRAYON_BODY = (c: string) =>
  `<path d="M0 0 L14 -6 L14 6 Z" fill="${c}"/><path d="M0 0 L14 -6 L14 -2 Z" fill="#ffffff" opacity="0.25"/>` +
  `<rect x="14" y="-7" width="76" height="14" rx="2" fill="${c}"/><rect x="26" y="-7" width="46" height="14" fill="#000000" opacity="0.18"/>` +
  `<path d="M30 -7v14M68 -7v14" stroke="#ffffff" stroke-opacity="0.55" stroke-width="2"/><rect x="14" y="-7" width="76" height="4" fill="#ffffff" opacity="0.25"/>`;

/** Coloured pencil along +x with its tip at 0,0 (12 wide, 110 long). */
export const COLOUR_PENCIL_BODY = (c: string) =>
  `<path d="M0 0 L18 -6 L18 6 Z" fill="#f2c79a"/><path d="M0 0 L7 -2.4 L7 2.4 Z" fill="${c}"/>` +
  `<rect x="18" y="-6" width="92" height="12" fill="${c}"/><rect x="18" y="-6" width="92" height="4" fill="#ffffff" opacity="0.3"/><rect x="18" y="2" width="92" height="4" fill="#000000" opacity="0.15"/>`;

/** Felt marker along +x with its tip at 0,0, in a colour (cap end shows the colour). */
export const COLOUR_MARKER_BODY = (c: string) =>
  `<path d="M0 0 L9 -4.5 L9 4.5 Z" fill="${c}"/><rect x="8" y="-6.5" width="10" height="13" rx="2" fill="#2a2a2a"/>` +
  `<path d="M18 -8.5 L126 -9.5 Q136 -9.5 138 0 Q136 9.5 126 9.5 L18 8.5 Z" fill="#f1f0ec"/><path d="M18 4 L136 4 Q133 9 126 9.5 L18 8.5 Z" fill="#d9d6ce"/>` +
  `<rect x="96" y="-10" width="42" height="20" rx="6" fill="${c}"/><rect x="96" y="-10" width="42" height="6" rx="3" fill="#ffffff" opacity="0.3"/>`;

/**
 * The colour box: one spot per colour along the bottom, left or right edge
 * (inside the board and frame). `colors` are the distinct colours in paint order.
 */
export function colourBoxFor(doc: Pick<ProjectDocument, 'theme' | 'canvas'>, colors: string[]): ColourBox {
  const t = themeOf(doc);
  const { width: W, height: H } = doc.canvas;
  const inset = themeInset(doc);
  const side = t.boxPlace === 'left' || t.boxPlace === 'right';
  const axis = side ? H - inset.top - inset.bottom : W - inset.left - inset.right;
  const other = side ? W : H;
  const n = Math.max(1, colors.length);
  const markers = t.colourBox === 'markers';
  const sticks = t.colourBox === 'crayons' || t.colourBox === 'pencils' || markers;
  const r = Math.max(10, Math.min(axis / (n * (sticks ? 2 : 3.2)), other / 22, 34));
  const gap = r * (sticks ? 1.7 : 2.6);
  const trayW = n * gap + r * (t.colourBox === 'palette' ? 3.2 : 0.8);
  const trayH = r * 3;
  const margin = r * 0.6;
  // Local frame: the tray along +x from 0, its bottom edge at y = 0, the picture towards -y.
  const local = new Map<string, Vec2>();
  const start = t.colourBox === 'palette' ? r * 0.6 : r * 0.4;
  const slotX = (i: number) => start + gap * (i + 0.5);
  const stickOut = r * 2.2;
  colors.forEach((c, i) => local.set(c, sticks ? { x: slotX(i), y: -trayH - stickOut } : { x: slotX(i), y: -trayH / 2 }));
  // Local → document.
  let toDoc: (p: Vec2) => Vec2;
  let frame: string;
  if (t.boxPlace === 'left') {
    const ox = inset.left + margin;
    const oy = inset.top + (axis - trayW) / 2;
    toDoc = (p) => ({ x: ox - p.y, y: oy + p.x });
    frame = `translate(${n2(ox)} ${n2(oy)}) rotate(90)`;
  } else if (t.boxPlace === 'right') {
    const ox = W - inset.right - margin;
    const oy = inset.top + (axis + trayW) / 2;
    toDoc = (p) => ({ x: ox + p.y, y: oy - p.x });
    frame = `translate(${n2(ox)} ${n2(oy)}) rotate(-90)`;
  } else if (t.boxPlace === 'top') {
    // Along the top edge, tips pointing down at the picture.
    const ox = inset.left + (axis + trayW) / 2;
    const oy = inset.top + margin;
    toDoc = (p) => ({ x: ox - p.x, y: oy - p.y });
    frame = `translate(${n2(ox)} ${n2(oy)}) rotate(180)`;
  } else {
    const ox = inset.left + (axis - trayW) / 2;
    const oy = H - inset.bottom - margin;
    toDoc = (p) => ({ x: ox + p.x, y: oy + p.y });
    frame = `translate(${n2(ox)} ${n2(oy)})`;
  }
  const pos = new Map<string, Vec2>();
  for (const [c, p] of local) pos.set(c, toDoc(p));
  const sw = (k: number) => (r * k).toFixed(2);
  const markup = (active: string | null, wiggle = 0) => {
    let body = '';
    const wig = (on: boolean, x: number, y: number, el: string) => (on && wiggle ? `<g transform="rotate(${wiggle.toFixed(2)} ${n2(x)} ${n2(y)})">${el}</g>` : el);
    if (t.colourBox === 'dishes') {
      body += `<rect x="0" y="${n2(-trayH)}" width="${n2(trayW)}" height="${n2(trayH)}" rx="${n2(r * 0.9)}" fill="#ffffff" stroke="#d6d8e0" stroke-width="${sw(0.12)}"/>`;
      colors.forEach((c, i) => {
        const on = active === c;
        // A dish of paint: a wiggle squashes it a little.
        const sq = on && wiggle ? 1 + wiggle / 90 : 1;
        body += `<ellipse cx="${n2(slotX(i))}" cy="${n2(-trayH / 2)}" rx="${n2((on ? r * 1.12 : r) * sq)}" ry="${n2((on ? r * 1.12 : r) / sq)}" fill="${c}" stroke="${on ? '#1d1d24' : '#00000026'}" stroke-width="${sw(on ? 0.14 : 0.08)}"/>`;
      });
    } else if (t.colourBox === 'palette') {
      const h = trayH * 1.25;
      body +=
        `<ellipse cx="${n2(trayW / 2)}" cy="${n2(-h / 2)}" rx="${n2(trayW / 2)}" ry="${n2(h / 2)}" fill="#dcae74" stroke="#a87a45" stroke-width="${sw(0.12)}"/>` +
        `<ellipse cx="${n2(trayW / 2)}" cy="${n2(-h / 2 - r * 0.15)}" rx="${n2(trayW / 2 - r * 0.3)}" ry="${n2(h / 2 - r * 0.35)}" fill="#e8c08d" opacity="0.7"/>` +
        `<ellipse cx="${n2(trayW - r * 1.1)}" cy="${n2(-h * 0.36)}" rx="${n2(r * 0.55)}" ry="${n2(r * 0.42)}" fill="#ffffff" fill-opacity="0.85" stroke="#a87a45" stroke-width="${sw(0.1)}"/>`;
      colors.forEach((c, i) => {
        const on = active === c;
        const x = slotX(i);
        const y = -trayH / 2;
        const k = on ? 1.1 : 0.92;
        body += wig(
          on,
          x,
          y,
          `<path d="M${n2(x - r * k)} ${n2(y)} C${n2(x - r * k)} ${n2(y - r * 1.1 * k)} ${n2(x + r * 0.9 * k)} ${n2(y - r * 1.05 * k)} ${n2(x + r * k)} ${n2(y - r * 0.1)} C${n2(x + r * 1.05 * k)} ${n2(y + r * 0.8 * k)} ${n2(x - r * 0.7 * k)} ${n2(y + r * 1.0 * k)} ${n2(x - r * k)} ${n2(y)}Z" fill="${c}" stroke="${on ? '#1d1d24' : '#00000030'}" stroke-width="${sw(on ? 0.13 : 0.07)}"/>` +
            `<ellipse cx="${n2(x - r * 0.3)}" cy="${n2(y - r * 0.35)}" rx="${n2(r * 0.28)}" ry="${n2(r * 0.16)}" fill="#ffffff" opacity="0.45"/>`,
        );
      });
    } else if (markers) {
      // A row of felt markers with their caps off, tips towards the picture; the picked one comes forward.
      body += `<rect x="${n2(-r * 0.2)}" y="${n2(-r * 0.55)}" width="${n2(trayW + r * 0.4)}" height="${n2(r * 0.55)}" rx="${n2(r * 0.27)}" fill="#e9e4da" stroke="#00000022" stroke-width="${sw(0.06)}"/>`;
      colors.forEach((c) => {
        const lift = active === c ? r * 1.2 : 0;
        const p = local.get(c)!;
        const turn = active === c && wiggle ? ` rotate(${wiggle.toFixed(2)} ${n2(p.x)} ${n2(p.y - lift)})` : '';
        // Local: tip at (p.x, p.y - lift), the marker going down (+y) into the holder.
        const x = p.x;
        const y = p.y - lift;
        const w = r * 0.62;
        body +=
          `<g${turn ? ` transform="${turn.trim()}"` : ''}>` +
          `<rect x="${n2(x - w)}" y="${n2(y + r * 1.25)}" width="${n2(w * 2)}" height="${n2(-r * 0.3 - (y + r * 1.25))}" rx="${n2(w * 0.35)}" fill="${c}" stroke="#00000040" stroke-width="${sw(0.07)}"/>` +
          `<rect x="${n2(x - w * 0.55)}" y="${n2(y + r * 1.4)}" width="${n2(w * 0.35)}" height="${n2(-r * 0.6 - (y + r * 1.4))}" rx="${n2(w * 0.15)}" fill="#ffffff" opacity="0.35"/>` +
          `<rect x="${n2(x - w * 0.8)}" y="${n2(y + r * 0.8)}" width="${n2(w * 1.6)}" height="${n2(r * 0.5)}" rx="${n2(w * 0.2)}" fill="#d9d6ce" stroke="#00000030" stroke-width="${sw(0.05)}"/>` +
          `<path d="M${n2(x - w * 0.45)} ${n2(y + r * 0.8)} L${n2(x)} ${n2(y)} L${n2(x + w * 0.45)} ${n2(y + r * 0.8)} Z" fill="${c}" stroke="#00000055" stroke-width="${sw(0.05)}" stroke-linejoin="round"/>` +
          `</g>`;
      });
    } else {
      // Crayons or pencils standing in a box, tips up (towards the picture).
      const crayon = t.colourBox === 'crayons';
      const s = crayon ? (r * 1.15) / 14 : (r * 0.95) / 12;
      // Their ends stay hidden inside the box.
      body += `<clipPath id="th-box-clip"><rect x="${n2(-r)}" y="${n2(-trayH - r * 8)}" width="${n2(trayW + 2 * r)}" height="${n2(trayH + r * 8)}"/></clipPath><g clip-path="url(#th-box-clip)">`;
      colors.forEach((c) => {
        const lift = active === c ? r * 1.0 : 0;
        const p = local.get(c)!;
        const turn = active === c && wiggle ? ` rotate(${wiggle.toFixed(2)} ${n2(r * 2.5)} 0)` : '';
        body += `<g transform="translate(${n2(p.x)} ${n2(p.y - lift)}) rotate(90)${turn} scale(${s.toFixed(4)})">${crayon ? CRAYON_BODY(c) : COLOUR_PENCIL_BODY(c)}</g>`;
      });
      body += '</g>';
      const boxFill = crayon ? '#2f9e5a' : '#2f6fd0';
      body +=
        `<rect x="0" y="${n2(-trayH)}" width="${n2(trayW)}" height="${n2(trayH)}" rx="${n2(r * 0.25)}" fill="${boxFill}" stroke="#00000040" stroke-width="${sw(0.08)}"/>` +
        `<rect x="${n2(r * 0.4)}" y="${n2(-trayH * 0.72)}" width="${n2(trayW - r * 0.8)}" height="${n2(trayH * 0.42)}" rx="${n2(r * 0.2)}" fill="#ffd84a"/>` +
        `<path d="M${n2(r * 0.4)} ${n2(-trayH * 0.51)}h${n2(trayW - r * 0.8)}" stroke="${boxFill}" stroke-width="${sw(0.12)}" stroke-dasharray="${sw(0.5)} ${sw(0.35)}"/>`;
    }
    return `<g class="palette" pointer-events="none" transform="${frame}">${body}</g>`;
  };
  return { pos, r, markup };
}


/** The channel logo in its corner (inside any frame), or nothing. */
export function logoMarkup(doc: Pick<ProjectDocument, 'theme' | 'canvas'>): string {
  const logo = themeOf(doc).logo;
  if (!logo?.src || !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(logo.src)) return '';
  const { width: W, height: H } = doc.canvas;
  const inset = themeInset(doc);
  const s = Math.min(W, H) * Math.max(0.06, Math.min(0.35, logo.size ?? 0.16));
  const pad = Math.min(W, H) * 0.025;
  const x = logo.corner === 'tl' || logo.corner === 'bl' ? inset.left + pad : W - inset.right - pad - s;
  const y = logo.corner === 'tl' || logo.corner === 'tr' ? inset.top + pad : H - inset.bottom - pad - s;
  return `<image data-logo="" x="${n2(x)}" y="${n2(y)}" width="${n2(s)}" height="${n2(s)}" preserveAspectRatio="xMidYMid meet" href="${logo.src.replace(/"/g, '%22')}"/>`;
}