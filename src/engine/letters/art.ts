/** The drawn things every letter video shares: paper, pencil, brush, eyes and the talking mouth. */
import { at, lineOf, type Pt } from './path';

export type Ctx = CanvasRenderingContext2D;

export const INK = '#3b2a24';
export const BLUE = '#3b6cff';
export const PAPER = '#fffaf0';
export const RAINBOW = ['#ff5a6e', '#2fae5a', '#3b6cff', '#ff9433', '#9a5be0', '#12a5b8', '#e8438c'];
export const FONT = 'LetterBaloo, LetterBalooLatin, Inter, sans-serif';
export const PAGE_W = 1080;
export const PAGE_H = 1920;

export const clamp01 = (k: number) => Math.min(1, Math.max(0, k));
export const ease = (k: number) => {
  const x = clamp01(k);
  return x * x * (3 - 2 * x);
};
/** Goes a little too far and comes back (things that pop in). */
export const back = (k: number) => {
  const x = clamp01(k);
  return 1 + 2.7 * (x - 1) ** 3 + 1.7 * (x - 1) ** 2;
};
export const since = (t: number, from: number, length: number) => clamp01((t - from) / length);

const channel = (hex: string, i: number) => parseInt(hex.slice(1 + 2 * i, 3 + 2 * i), 16);
/** Between two #rrggbb colours. */
export const mix = (a: string, b: string, k: number) =>
  `#${[0, 1, 2]
    .map((i) =>
      Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * k)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

export function pen(c: Ctx, width: number, colour = INK) {
  c.strokeStyle = colour;
  c.lineWidth = width;
  c.lineCap = 'round';
  c.lineJoin = 'round';
}

export function trace(c: Ctx, pts: Pt[], close = false) {
  c.beginPath();
  pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
  if (close) c.closePath();
}

/** The first `k` (0..1) of a line. */
export function strokePart(c: Ctx, d: string, k: number) {
  const line = lineOf(d);
  if (k >= 1) return c.stroke(line.path());
  const m = k * (line.pts.length - 1);
  trace(c, [...line.pts.slice(0, Math.floor(m) + 1), at(line.pts, k)]);
  c.stroke();
}

const oval = (c: Ctx, x: number, y: number, rx: number, ry: number, turn = 0) => {
  c.beginPath();
  c.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
};

/** `open`: 1 = open, 0.3 = blinking, 'happy' = closed and smiling. Drawn around 0, 0. */
export function eye(c: Ctx, open: number | 'happy', look: Pt) {
  c.save();
  pen(c, 11);
  if (open === 'happy') {
    c.beginPath();
    c.moveTo(-48, 18);
    c.quadraticCurveTo(0, -62, 48, 18);
    c.stroke();
    c.restore();
    return;
  }
  const w = 62 * 1.3;
  const h = 74 * open;
  const shape = new Path2D(`M 0 ${-h} C ${-w} ${-h} ${-w} ${h} 0 ${h} C ${w} ${h} ${w} ${-h} 0 ${-h} Z`);
  c.fillStyle = '#fff';
  c.fill(shape);
  c.save();
  c.clip(shape);
  const x = look[0] * 26;
  const y = look[1] * 30;
  const r = 37.8;
  c.fillStyle = '#2a1a16';
  oval(c, x, y, r, r * 1.12);
  c.fill();
  c.fillStyle = '#fff';
  oval(c, x - r * 0.34, y - r * 0.4, r * 0.34, r * 0.34);
  c.fill();
  oval(c, x + r * 0.32, y + r * 0.36, r * 0.16, r * 0.16);
  c.fill();
  c.restore();
  c.stroke(shape);
  c.restore();
}

/** A smile that opens (0..1). Drawn around 0, 0, 140 wide. */
export function mouth(c: Ctx, open: number) {
  const w = 70;
  const curve = 46;
  c.save();
  pen(c, 11);
  if (open < 0.06) {
    c.beginPath();
    c.moveTo(-w, -curve * 0.45);
    c.quadraticCurveTo(0, curve * 1.5, w, -curve * 0.45);
    c.stroke();
    c.restore();
    return;
  }
  const h = open * 110;
  const low = h + curve * 0.2;
  const top = -curve * 0.4;
  const shape = new Path2D(`M ${-w} ${top} Q 0 ${-h * 0.35 + curve * 0.35} ${w} ${top} C ${w * 1.05} ${h * 0.75} ${w * 0.55} ${low} 0 ${low} C ${-w * 0.55} ${low} ${-w * 1.05} ${h * 0.75} ${-w} ${top} Z`);
  c.fillStyle = '#7a1f2b';
  c.fill(shape);
  c.save();
  c.clip(shape);
  c.fillStyle = '#ff7d86';
  oval(c, 0, low + 4, w * 0.68, h * 0.48);
  c.fill();
  if (h > 30) {
    c.fillStyle = '#fff';
    c.fillRect(-w * 0.5, -h, w, h * 0.88 + curve * 0.02 + 14);
  }
  c.restore();
  c.stroke(shape);
  c.restore();
}

/** The pencil (or the brush, with paint on it), its tip at x, y. */
export function tool(c: Ctx, x: number, y: number, paint?: string) {
  c.save();
  c.translate(x, y);
  c.rotate(0.62);
  pen(c, 9);
  c.lineCap = 'butt';
  const box = (bx: number, by: number, w: number, h: number, colour: string) => {
    c.fillStyle = colour;
    c.beginPath();
    c.roundRect(bx, by, w, h, 6);
    c.fill();
    c.stroke();
  };
  const shape = (d: string, colour: string, line = true) => {
    const p = new Path2D(d);
    c.fillStyle = colour;
    c.fill(p);
    if (line) c.stroke(p);
  };
  if (paint) {
    box(-20, -520, 40, 340, '#6d8bff');
    c.fillStyle = 'rgba(255,255,255,.4)';
    c.fillRect(-10, -508, 8, 316);
    box(-26, -190, 52, 72, '#d9dbe3');
    shape('M -26 -118 C -52 -70 -26 -30 0 2 C 26 -30 52 -70 26 -118 Z', '#8a5a36');
    shape('M -36 -72 Q -10 -60 8 -74 Q 24 -84 37 -72 C 34 -40 18 -20 0 2 C -18 -20 -34 -40 -36 -72 Z', paint);
  } else {
    box(-27, -470, 54, 370, '#ffc933');
    c.fillStyle = '#ffe08a';
    c.fillRect(-9, -462, 14, 356);
    shape('M -27 -102 L 0 0 L 27 -102 Z', '#f3cfa0');
    shape('M -9 -34 L 0 2 L 9 -34 Z', INK, false);
    box(-27, -506, 54, 38, '#c9ccd6');
    box(-27, -556, 54, 52, '#ff8fa6');
  }
  // It is a friend, so it has a tiny face.
  const fy = paint ? -300 : -330;
  c.fillStyle = '#2a1a16';
  for (const g of [-1, 1]) {
    oval(c, g * 11, fy, 5.5, 8);
    c.fill();
  }
  c.lineWidth = 5;
  c.beginPath();
  c.arc(0, fy + 14, 9, 0.2, Math.PI - 0.2);
  c.stroke();
  c.restore();
}

/** Always the same row of "random" numbers. */
export function randoms(seed: number) {
  let r = seed;
  return () => (r = (r * 16807) % 2147483647) / 2147483647;
}

let paperCache: { scale: number; canvas: HTMLCanvasElement } | null = null;
/** The sheet of paper on a blue table (kept, because it never changes). */
export function paper(c: Ctx, scale: number) {
  if (paperCache?.scale !== scale) {
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(PAGE_W * scale);
    canvas.height = Math.round(PAGE_H * scale);
    const g = canvas.getContext('2d')!;
    g.scale(scale, scale);
    const sky = g.createLinearGradient(0, 0, 0, PAGE_H);
    sky.addColorStop(0, '#bfe6ff');
    sky.addColorStop(1, '#93cdf2');
    g.fillStyle = sky;
    g.fillRect(0, 0, PAGE_W, PAGE_H);
    g.shadowColor = 'rgba(20,60,100,.35)';
    g.shadowBlur = 40 * scale;
    g.shadowOffsetY = 14 * scale;
    g.fillStyle = '#fffdf6';
    sheet(g);
    g.fill();
    g.shadowColor = 'transparent';
    const rnd = randoms(7);
    for (let i = 0; i < 5200; i++) {
      g.fillStyle = `rgba(150,120,70,${rnd() * 0.07})`;
      g.fillRect(60 + rnd() * 960, 68 + rnd() * 1784, 2 + rnd() * 3, 1 + rnd() * 2);
    }
    paperCache = { scale, canvas };
  }
  c.drawImage(paperCache.canvas, 0, 0, PAGE_W, PAGE_H);
}
export function sheet(c: Ctx) {
  c.beginPath();
  c.roundRect(48, 56, 984, 1808, 36);
}

export function confetti(c: Ctx, t: number) {
  const rnd = randoms(11);
  for (let i = 0; i < 80; i++) {
    const x = 70 + rnd() * 940;
    const v = 200 + rnd() * 260;
    const y = 70 + ((rnd() * 1780 + t * v) % 1780);
    const turn = rnd() * 6 + t * 4 * (rnd() - 0.5);
    c.save();
    c.translate(x, y);
    c.rotate(turn);
    c.fillStyle = RAINBOW[i % RAINBOW.length];
    c.fillRect(-12, -7, 24, 14);
    c.restore();
  }
}

/** Stars that fly out when a picture is done (`k` 0..1). */
export function burst(c: Ctx, k: number, x: number, y: number) {
  if (k <= 0 || k >= 1) return;
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    const r = 300 + ease(k) * (i % 2 ? 230 : 160);
    const size = (i % 2 ? 26 : 18) * Math.sin(k * Math.PI);
    c.save();
    c.translate(x + Math.cos(a) * r, y + Math.sin(a) * r * 1.05);
    c.rotate(k * 2);
    c.fillStyle = ['#ffc933', '#ff6fa3', '#4aa8ff'][i % 3];
    c.beginPath();
    for (let j = 0; j < 8; j++) {
      const q = (j * Math.PI) / 4;
      const z = j % 2 ? size * 0.38 : size * 1.3;
      c.lineTo(Math.cos(q) * z, Math.sin(q) * z);
    }
    c.fill();
    c.restore();
  }
}

/** Big words in the middle of the page; the first part has its own colour. */
export function heading(c: Ctx, first: string, rest: string, k: number, size: number, y: number) {
  if (k <= 0 || !(first + rest).trim()) return;
  c.save();
  c.font = `800 ${size}px ${FONT}`;
  const a = c.measureText(first).width;
  const b = c.measureText(rest).width;
  const zoom = back(k) * Math.min(1, 900 / (a + b));
  c.translate(PAGE_W / 2, y);
  c.scale(zoom, zoom);
  c.textAlign = 'left';
  c.lineJoin = 'round';
  c.strokeStyle = '#fff';
  c.lineWidth = 16;
  const words: [string, number, string][] = [
    [first, -(a + b) / 2, BLUE],
    [rest, (a - b) / 2, INK],
  ];
  for (const [text, x, colour] of words) {
    c.strokeText(text, x, 0);
    c.fillStyle = colour;
    c.fillText(text, x, 0);
  }
  c.restore();
}
