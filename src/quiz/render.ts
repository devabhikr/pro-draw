/**
 * Draws one frame of the quiz video (game "4-option GK") at any time.
 *
 * Everything moves by the time alone, so play, scrub and export match:
 * the picture pops in, the options slide in one by one, the timer drains,
 * the right answer pops green with a tick while the wrong ones fade with a
 * red cross, and the mascot talks, waves, jumps and gives a thumbs-up.
 * Questions change with a quick slide; rounds, the intro and the outro with a
 * paint splash. The page is 1920 × 1080; `scale` sets the real size.
 *
 * It uses only the canvas 2D drawing calls, so it also runs outside the
 * browser (for test pictures).
 */
import { OPTION_LETTERS, wordsFor, type MascotPart, type QuizProject, type Round } from './model';
import { drawMascot, star, type Img, type MakeCanvas } from './mascot';
import { INTRO_CLICK, sceneAt, talking, TRANS, voiceLevel, type QuizTimeline, type Scene } from './timeline';

export const W = 1920;
export const H = 1080;

export interface Assets {
  /** Loaded pictures by their data URL (question pictures and the background). */
  images: Map<string, Img>;
  mascot: Record<MascotPart, Img>;
  makeCanvas: MakeCanvas;
}

type Ctx = CanvasRenderingContext2D;

export const FONT = `"Baloo 2","Nunito","Comic Sans MS","Chalkboard SE","Nirmala UI","Mangal","Noto Sans Devanagari","Noto Color Emoji","Segoe UI Emoji",sans-serif`;
const font = (size: number, weight = 800) => `${weight} ${Math.round(size)}px ${FONT}`;

const INK = '#1d2b53';
const OPTION_COLOURS = ['#ff7a59', '#3fa9f5', '#9b5de5', '#f5a524'];
const RIGHT = '#22c55e';
const WRONG = '#ef4444';
const ROUND_COLOURS: Record<Round, [string, string]> = {
  easy: ['#16c172', '#0ea5e9'],
  medium: ['#ff9f1c', '#ff4e6a'],
  hard: ['#e5383b', '#7b2ff7'],
};

// ------------------------------------------------------------- small helpers

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** 0 → 1 over `len` seconds starting at `at`. */
const prog = (t: number, at: number, len: number) => clamp01((t - at) / len);
const easeOutCubic = (k: number) => 1 - (1 - k) ** 3;
const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
/** Overshoots a little, then settles: a "pop". */
const easeOutBack = (k: number) => {
  const c1 = 1.9;
  const c3 = c1 + 1;
  return k <= 0 ? 0 : k >= 1 ? 1 : 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2;
};
/** A quick bump: 0 → 1 → 0. */
const bump = (k: number) => (k <= 0 || k >= 1 ? 0 : Math.sin(k * Math.PI));

function rand(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const q = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + q, y);
  c.arcTo(x + w, y, x + w, y + h, q);
  c.arcTo(x + w, y + h, x, y + h, q);
  c.arcTo(x, y + h, x, y, q);
  c.arcTo(x, y, x + w, y, q);
  c.closePath();
}

function mix(a: string, b: string, k: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

/** Splits text into lines that fit `maxW`, shrinking the size until it fits in `maxLines`. */
export function fitText(c: Ctx, text: string, maxW: number, maxLines: number, size: number, min: number, weight = 800): { lines: string[]; size: number } {
  for (let s = size; ; s -= 2) {
    c.font = font(s, weight);
    const words = text.split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let cur = '';
    for (const w of words) {
      const next = cur ? `${cur} ${w}` : w;
      if (c.measureText(next).width <= maxW || !cur) cur = next;
      else {
        lines.push(cur);
        cur = w;
      }
    }
    if (cur) lines.push(cur);
    const fits = lines.length <= maxLines && lines.every((l) => c.measureText(l).width <= maxW);
    if (fits || s <= min) return { lines: lines.slice(0, Math.max(maxLines, 1)), size: s };
  }
}

/** Centred lines of text with an optional outline. */
function textBlock(c: Ctx, lines: string[], size: number, x: number, y: number, fill: string, outline?: string, weight = 800) {
  c.font = font(size, weight);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const lh = size * 1.12;
  const top = y - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => {
    if (outline) {
      c.lineWidth = size * 0.16;
      c.strokeStyle = outline;
      c.lineJoin = 'round';
      c.strokeText(l, x, top + i * lh);
    }
    c.fillStyle = fill;
    c.fillText(l, x, top + i * lh);
  });
}

/** A rounded box with a darker "3D" edge under it. */
function chunkyBox(c: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string, edge = 'rgba(0,0,0,0.22)', depth = 10) {
  rr(c, x, y + depth, w, h, r);
  c.fillStyle = edge;
  c.fill();
  rr(c, x, y, w, h, r);
  c.fillStyle = fill;
  c.fill();
}

function withScale(c: Ctx, cx: number, cy: number, s: number, f: () => void) {
  if (s <= 0.001) return;
  c.save();
  c.translate(cx, cy);
  c.scale(s, s);
  c.translate(-cx, -cy);
  f();
  c.restore();
}

function tick(c: Ctx, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = '#ffffff';
  c.fill();
  c.lineWidth = r * 0.12;
  c.strokeStyle = RIGHT;
  c.stroke();
  c.beginPath();
  c.moveTo(x - r * 0.45, y + r * 0.02);
  c.lineTo(x - r * 0.12, y + r * 0.35);
  c.lineTo(x + r * 0.5, y - r * 0.35);
  c.lineWidth = r * 0.24;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = RIGHT;
  c.stroke();
}

function cross(c: Ctx, x: number, y: number, r: number) {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = WRONG;
  c.fill();
  c.lineWidth = r * 0.12;
  c.strokeStyle = '#ffffff';
  c.stroke();
  c.beginPath();
  const d = r * 0.38;
  c.moveTo(x - d, y - d);
  c.lineTo(x + d, y + d);
  c.moveTo(x + d, y - d);
  c.lineTo(x - d, y + d);
  c.lineWidth = r * 0.22;
  c.lineCap = 'round';
  c.strokeStyle = '#ffffff';
  c.stroke();
}

function coverImage(c: Ctx, img: Img, x: number, y: number, w: number, h: number) {
  const k = Math.max(w / img.width, h / img.height);
  const iw = img.width * k;
  const ih = img.height * k;
  c.drawImage(img, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
}

// ------------------------------------------------------------- background

function background(c: Ctx, p: QuizProject, a: Assets, t: number, colours: [string, string] = p.colours) {
  const img = p.background ? a.images.get(p.background) : undefined;
  if (img) {
    // Slow zoom so the background is never quite still.
    const z = 1.04 + Math.sin(t * 0.15) * 0.03;
    withScale(c, W / 2, H / 2, z, () => coverImage(c, img, 0, 0, W, H));
    c.fillStyle = 'rgba(0,0,0,0.12)';
    c.fillRect(0, 0, W, H);
    return;
  }
  const g = c.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, colours[0]);
  g.addColorStop(1, colours[1]);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  // Soft bubbles floating up, and a few twinkling stars.
  const r = rand(7);
  for (let i = 0; i < 16; i++) {
    const x = r() * W;
    const size = 30 + r() * 110;
    const speed = 18 + r() * 40;
    const y = H + size - ((r() * (H + size * 2) + t * speed) % (H + size * 2));
    c.beginPath();
    c.arc(x + Math.sin(t * 0.6 + i) * 20, y, size, 0, Math.PI * 2);
    c.fillStyle = 'rgba(255,255,255,0.08)';
    c.fill();
  }
  for (let i = 0; i < 10; i++) {
    const x = r() * W;
    const y = r() * H;
    const tw = 0.5 + 0.5 * Math.sin(t * 2.2 + i * 1.7);
    c.globalAlpha = 0.25 + tw * 0.45;
    star(c, x, y, 8 + tw * 6, '#ffffff', '#ffffff', 0);
    c.globalAlpha = 1;
  }
}

// ------------------------------------------------------------- mascot

function mascotAt(c: Ctx, p: QuizProject, tl: QuizTimeline, a: Assets, t: number, x: number, y: number, size: number, thumbs: boolean, jump: number) {
  if (!p.mascot.on) return;
  drawMascot(c, a.mascot, p.mascot, x, y, size, { t, level: voiceLevel(tl, t), talking: talking(tl, t), thumbs, jump });
}

// ------------------------------------------------------------- question

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Where the options go: a column beside the picture, or a grid when there is no picture. */
export function optionBoxes(n: number, picture: boolean): Box[] {
  if (picture) {
    const h = n > 3 ? 120 : 140;
    const gap = n > 3 ? 26 : 34;
    const top = 360 + (4 * 120 + 3 * 26 - (n * h + (n - 1) * gap)) / 2;
    return Array.from({ length: n }, (_, i) => ({ x: 1000, y: top + i * (h + gap), w: 820, h }));
  }
  const cols = n === 2 ? 2 : 2;
  const rows = Math.ceil(n / cols);
  const w = 690;
  const h = 170;
  const gx = 40;
  const gy = 50;
  const left = 380 + (1500 - (cols * w + gx)) / 2;
  const top = 380 + (2 * h + gy - (rows * h + (rows - 1) * gy)) / 2;
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / cols);
    const inRow = Math.min(cols, n - row * cols);
    const offset = inRow < cols ? (w + gx) / 2 : 0;
    return { x: left + offset + (i % cols) * (w + gx), y: top + row * (h + gy), w, h };
  });
}

const PIC: Box = { x: 360, y: 360, w: 580, h: 520 };

function drawQuestion(c: Ctx, p: QuizProject, tl: QuizTimeline, a: Assets, s: Extract<Scene, { kind: 'question' }>, t: number) {
  const lt = t - s.start;
  const { times: tm, q } = s;
  const w = wordsFor(p.voice.lang);
  background(c, p, a, t);

  // Top: question number and level.
  const topIn = easeOutBack(prog(lt, tm.card, 0.4));
  withScale(c, 210, 75, topIn, () => {
    chunkyBox(c, 50, 40, 320, 72, 36, '#ffffff', 'rgba(0,0,0,0.25)', 7);
    const label = fitText(c, w.question(s.n, s.total), 290, 1, 40, 24);
    textBlock(c, label.lines, label.size, 210, 77, INK);
  });
  const rc = ROUND_COLOURS[q.round][0];
  withScale(c, 1710, 75, topIn, () => {
    chunkyBox(c, 1550, 40, 320, 72, 36, rc, 'rgba(0,0,0,0.25)', 7);
    const label = fitText(c, w.round[q.round].toUpperCase(), 280, 1, 42, 24);
    textBlock(c, label.lines, label.size, 1710, 77, '#ffffff');
  });

  // Timer bar: full until the timer starts, drains, gone after the reveal.
  const think = tm.reveal - tm.think;
  const left = clamp01(1 - (lt - tm.think) / think);
  const tin = easeOutBack(prog(lt, tm.card + 0.1, 0.4));
  const tout = 1 - prog(lt, tm.reveal + 0.2, 0.35);
  const secs = Math.ceil(left * think - 1e-6);
  const hurry = lt >= tm.think && lt < tm.reveal && secs <= 3;
  const shake = hurry ? Math.sin(lt * 50) * 4 : 0;
  withScale(c, 960, 76, tin * tout, () => {
    c.save();
    c.translate(shake, 0);
    rr(c, 500, 52, 920, 48, 24);
    c.fillStyle = 'rgba(0,0,0,0.25)';
    c.fill();
    const col = left > 0.5 ? mix('#2ecc71', '#f1c40f', (1 - left) * 2) : mix('#f1c40f', '#e74c3c', (0.5 - left) * 2);
    if (left > 0) {
      rr(c, 506, 58, Math.max(36, 908 * left), 36, 18);
      c.fillStyle = col;
      c.fill();
      rr(c, 514, 62, Math.max(20, 892 * left), 10, 5);
      c.fillStyle = 'rgba(255,255,255,0.35)';
      c.fill();
    }
    // Stopwatch with the seconds left.
    const pulse = hurry ? 1 + bump((lt - tm.think) % 1) * 0.18 : 1;
    withScale(c, 500, 76, pulse, () => {
      c.beginPath();
      c.arc(500, 76, 46, 0, Math.PI * 2);
      c.fillStyle = '#ffffff';
      c.fill();
      c.lineWidth = 8;
      c.strokeStyle = lt >= tm.think ? col : '#2ecc71';
      c.stroke();
      textBlock(c, [String(lt < tm.think ? Math.round(think) : Math.max(0, secs))], 44, 500, 79, INK);
    });
    c.restore();
  });

  // Question card drops in.
  const cardK = easeOutBack(prog(lt, tm.card, 0.5));
  if (cardK > 0) {
    c.save();
    c.translate(0, (1 - cardK) * -420);
    chunkyBox(c, 120, 140, 1680, 180, 40, '#ffffff', 'rgba(0,0,0,0.25)', 12);
    const qt = fitText(c, q.question, 1580, 2, 66, 34);
    textBlock(c, qt.lines, qt.size, 960, 230, INK);
    c.restore();
  }

  // Picture pops in with a little turn.
  const img = s.picture ? a.images.get(s.picture) : undefined;
  const reveal = lt - tm.reveal;
  if (img) {
    const k = prog(lt, tm.picture, 0.55);
    const sc = easeOutBack(k) * (1 + bump(prog(reveal, 0, 0.5)) * 0.04);
    const rot = (1 - easeOutCubic(k)) * -0.18 + Math.sin(lt * 1.3) * 0.012;
    const cx = PIC.x + PIC.w / 2;
    const cy = PIC.y + PIC.h / 2;
    if (sc > 0) {
      c.save();
      c.translate(cx, cy);
      c.rotate(rot);
      c.scale(sc, sc);
      c.translate(-cx, -cy);
      chunkyBox(c, PIC.x - 14, PIC.y - 14, PIC.w + 28, PIC.h + 28, 40, '#ffffff', 'rgba(0,0,0,0.25)', 12);
      c.save();
      rr(c, PIC.x, PIC.y, PIC.w, PIC.h, 28);
      c.clip();
      coverImage(c, img, PIC.x, PIC.y, PIC.w, PIC.h);
      c.restore();
      c.restore();
    }
  }

  // Options slide in one by one; at the reveal the right one pops green, the rest fade.
  const boxes = optionBoxes(q.options.length, !!img);
  q.options.forEach((text, i) => {
    const b = boxes[i];
    const k = prog(lt, tm.options[i], 0.45);
    if (k <= 0) return;
    const e = easeOutBack(k);
    const right = i === q.answer;
    const rk = prog(reveal, 0, 0.35);
    c.save();
    c.translate((1 - e) * 1100, 0);
    c.globalAlpha = clamp01(k * 3) * (right ? 1 : 1 - rk * 0.55);
    const pop = right ? 1 + bump(prog(reveal, 0, 0.5)) * 0.14 + (reveal > 0 ? 0.03 : 0) : 1 - rk * 0.04;
    const wobble = !right && reveal > 0 ? Math.sin(reveal * 40) * Math.exp(-reveal * 6) * 10 : 0;
    withScale(c, b.x + b.w / 2, b.y + b.h / 2, pop, () => {
      c.translate(wobble, 0);
      const base = OPTION_COLOURS[i % OPTION_COLOURS.length];
      const fill = right ? mix(base, RIGHT, rk) : mix(base, '#9aa0a6', rk);
      chunkyBox(c, b.x, b.y, b.w, b.h, 34, fill, 'rgba(0,0,0,0.25)', 10);
      // Letter in a white circle.
      const r = Math.min(46, b.h * 0.36);
      const lx = b.x + 24 + r;
      const ly = b.y + b.h / 2;
      c.beginPath();
      c.arc(lx, ly, r, 0, Math.PI * 2);
      c.fillStyle = '#ffffff';
      c.fill();
      textBlock(c, [OPTION_LETTERS[i]], r * 1.2, lx, ly + 3, fill);
      const tw = b.w - (r * 2 + 60) - 70;
      const ft = fitText(c, text, tw, 2, b.h * 0.4, 26);
      textBlock(c, ft.lines, ft.size, lx + r + 30 + tw / 2, ly + 3, '#ffffff', 'rgba(0,0,0,0.18)');
      // Tick or cross.
      const bk = easeOutBack(prog(reveal, 0.1, 0.4));
      if (bk > 0) withScale(c, b.x + b.w - 10, b.y + 10, bk, () => (right ? tick(c, b.x + b.w - 10, b.y + 10, 40) : cross(c, b.x + b.w - 10, b.y + 10, 28)));
    });
    c.restore();
  });

  // Confetti from the right answer.
  if (reveal > 0 && reveal < 2) {
    const b = boxes[q.answer];
    const g = img ? b : b;
    const r = rand(s.n * 101);
    const cols = ['#ffd23f', '#ff6b8b', '#4cc9f0', '#22c55e', '#9b5de5', '#ffffff'];
    for (let i = 0; i < 46; i++) {
      const ang = r() * Math.PI * 2;
      const sp = 380 + r() * 620;
      const x = g.x + g.w / 2 + Math.cos(ang) * sp * reveal;
      const y = g.y + g.h / 2 + Math.sin(ang) * sp * reveal * 0.7 + 900 * reveal * reveal;
      c.save();
      c.globalAlpha = 1 - clamp01((reveal - 1.1) / 0.9);
      c.translate(x, y);
      c.rotate(reveal * (6 + r() * 10));
      c.fillStyle = cols[i % cols.length];
      c.fillRect(-9, -5, 18, 10);
      c.restore();
    }
  }

  // The mascot: talks, jumps at the reveal and gives a thumbs-up.
  const jump = reveal > 0 ? bump(prog(reveal, 0, 0.6)) * 0.22 : 0;
  mascotAt(c, p, tl, a, t, img ? 20 : 40, 770, 290, reveal > 0.05, jump);
}

// ------------------------------------------------------------- round card

function drawRound(c: Ctx, p: QuizProject, tl: QuizTimeline, a: Assets, s: Extract<Scene, { kind: 'round' }>, t: number) {
  const lt = t - s.start;
  const w = wordsFor(p.voice.lang);
  const [c1, c2] = ROUND_COLOURS[s.round];
  const g = c.createRadialGradient(W / 2, H / 2, 50, W / 2, H / 2, W * 0.7);
  g.addColorStop(0, c1);
  g.addColorStop(1, c2);
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  // Turning sun rays.
  c.save();
  c.translate(W / 2 + 230, H / 2);
  c.rotate(lt * 0.35);
  c.fillStyle = 'rgba(255,255,255,0.1)';
  for (let i = 0; i < 16; i++) {
    c.rotate((Math.PI * 2) / 16);
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(1400, -150);
    c.lineTo(1400, 150);
    c.closePath();
    if (i % 2) c.fill();
  }
  c.restore();
  const cx = W / 2 + 230;
  // "Level 2" pops, then the round's name zooms in.
  const lk = easeOutBack(prog(lt, 0.35, 0.4));
  withScale(c, cx, 330, lk, () => {
    chunkyBox(c, cx - 180, 285, 360, 90, 45, '#ffffff', 'rgba(0,0,0,0.25)', 8);
    textBlock(c, [w.level(s.level)], 54, cx, 333, c2);
  });
  const zk = prog(lt, 0.55, 0.5);
  if (zk > 0) {
    const z = 1 + (1 - easeOutBack(zk)) * 1.6;
    c.save();
    c.globalAlpha = clamp01(zk * 2.5);
    const title = fitText(c, w.roundTitle(s.round).toUpperCase(), 1120, 1, 170, 80, 900);
    withScale(c, cx, 520, z, () => textBlock(c, title.lines, title.size, cx, 520, '#ffffff', INK, 900));
    c.restore();
  }
  // Stars for how hard it is.
  const filled = s.round === 'easy' ? 1 : s.round === 'medium' ? 2 : 3;
  for (let i = 0; i < 3; i++) {
    const k = easeOutBack(prog(lt, 1 + i * 0.18, 0.35));
    withScale(c, cx - 150 + i * 150, 720, k, () => star(c, cx - 150 + i * 150, 720 + (i === 1 ? -20 : 0), 62, i < filled ? '#ffd23f' : 'rgba(255,255,255,0.35)', INK, 9));
  }
  const jump = bump(prog(lt, 0.5, 0.6)) * 0.18;
  mascotAt(c, p, tl, a, t, 90, 420, 520, lt > 1 && lt < 1.8, jump);
}

// ------------------------------------------------------------- intro

function bell(c: Ctx, x: number, y: number, r: number, swing: number) {
  c.save();
  c.translate(x, y - r * 0.6);
  c.rotate(swing);
  c.translate(0, r * 0.6);
  c.beginPath();
  c.moveTo(-r * 0.7, r * 0.45);
  c.quadraticCurveTo(-r * 0.6, -r * 0.9, 0, -r * 0.9);
  c.quadraticCurveTo(r * 0.6, -r * 0.9, r * 0.7, r * 0.45);
  c.closePath();
  c.fillStyle = '#ffffff';
  c.fill();
  c.beginPath();
  c.arc(0, r * 0.62, r * 0.18, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

function hand(c: Ctx, x: number, y: number, press: number) {
  c.save();
  c.translate(x, y);
  c.scale(1 - press * 0.12, 1 - press * 0.12);
  c.rotate(-0.35);
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(0, 92);
  c.lineTo(24, 70);
  c.lineTo(42, 112);
  c.lineTo(60, 104);
  c.lineTo(42, 64);
  c.lineTo(74, 62);
  c.closePath();
  c.fillStyle = '#ffffff';
  c.fill();
  c.lineWidth = 7;
  c.lineJoin = 'round';
  c.strokeStyle = INK;
  c.stroke();
  c.restore();
}

function drawIntro(c: Ctx, p: QuizProject, tl: QuizTimeline, a: Assets, s: Scene, t: number) {
  const lt = t - s.start;
  const w = wordsFor(p.voice.lang);
  background(c, p, a, t);
  const cx = 1130;
  const tk = prog(lt, 0.3, 0.6);
  if (tk > 0) {
    const title = fitText(c, (p.title.trim() || 'Quiz').toUpperCase(), 1250, 2, 140, 60, 900);
    withScale(c, cx, 300, 0.4 + easeOutBack(tk) * 0.6, () => {
      c.save();
      c.globalAlpha = clamp01(tk * 3);
      c.translate(0, Math.sin(lt * 2) * 6);
      textBlock(c, title.lines, title.size, cx, 300, '#ffffff', INK, 900);
      c.restore();
    });
  }
  const sk = prog(lt, 0.9, 0.5);
  if (sk > 0) {
    c.save();
    c.globalAlpha = sk;
    c.translate(0, (1 - easeOutCubic(sk)) * 40);
    const sub = fitText(c, w.canYou(tl.questions.length), 1200, 2, 60, 34);
    chunkyBox(c, cx - 640, 470, 1280, sub.lines.length > 1 ? 150 : 100, 50, '#ffffff', 'rgba(0,0,0,0.25)', 9);
    textBlock(c, sub.lines, sub.size, cx, sub.lines.length > 1 ? 545 : 520, INK);
    c.restore();
  }
  // Subscribe button: the hand comes in and clicks it.
  const bk = easeOutBack(prog(lt, 1.2, 0.45));
  const clicked = lt >= INTRO_CLICK;
  const press = bump(prog(lt, INTRO_CLICK - 0.08, 0.25));
  withScale(c, cx, 780, bk * (1 - press * 0.08), () => {
    chunkyBox(c, cx - 290, 720, 580, 120, 60, clicked ? '#606060' : '#ff0033', 'rgba(0,0,0,0.3)', 10);
    textBlock(c, [clicked ? 'SUBSCRIBED' : 'SUBSCRIBE'], 58, cx - 30, 783, '#ffffff', undefined, 900);
    bell(c, cx + 230, 780, 34, clicked ? Math.sin((lt - INTRO_CLICK) * 22) * Math.exp(-(lt - INTRO_CLICK) * 2.5) * 0.6 : 0);
  });
  if (clicked) {
    // Little rays around the button.
    const rk = prog(lt, INTRO_CLICK, 0.5);
    if (rk < 1) {
      c.save();
      c.globalAlpha = 1 - rk;
      c.strokeStyle = '#ffd23f';
      c.lineWidth = 10;
      c.lineCap = 'round';
      for (let i = 0; i < 10; i++) {
        const an = (i / 10) * Math.PI * 2;
        const r1 = 330 + rk * 60;
        c.beginPath();
        c.moveTo(cx + Math.cos(an) * r1, 780 + Math.sin(an) * r1 * 0.45);
        c.lineTo(cx + Math.cos(an) * (r1 + 50), 780 + Math.sin(an) * (r1 + 50) * 0.45);
        c.stroke();
      }
      c.restore();
    }
  }
  const hk = easeInOut(prog(lt, 1.5, INTRO_CLICK - 1.5));
  const out = prog(lt, INTRO_CLICK + 0.5, 0.6);
  if (hk > 0 && out < 1) {
    const hx = cx + 120 + (1 - hk) * 600 + out * 700;
    const hy = 790 + (1 - hk) * 300 + out * 300;
    hand(c, hx, hy, press);
  }
  mascotAt(c, p, tl, a, t, 60, 440, 520, false, bump(prog(lt, INTRO_CLICK, 0.5)) * 0.15);
}

// ------------------------------------------------------------- outro

const COMMENTS = ['10/10 🎉', '8/10 😀', '9/10!', '7/10 🤔', '10/10 💯', '6/10 😅', '9/10 🔥', 'Again! 👏', '10/10 ⭐', '8/10 👍'];
const AVATARS = ['#ff7a59', '#3fa9f5', '#9b5de5', '#f5a524', '#22c55e', '#ff6b8b'];

function drawOutro(c: Ctx, p: QuizProject, tl: QuizTimeline, a: Assets, s: Scene, t: number) {
  const lt = t - s.start;
  const w = wordsFor(p.voice.lang);
  background(c, p, a, t, [p.colours[1], p.colours[0]]);
  // Comment bubbles float up (the comment wall).
  const lanes = [70, 470, 870];
  for (let i = 0; i < 16; i++) {
    const at = 0.4 + i * 0.34;
    const k = lt - at;
    if (k < 0) continue;
    const x = lanes[i % 3] + ((i * 37) % 50);
    const y = 1150 - k * 150;
    const text = COMMENTS[i % COMMENTS.length];
    const sc = easeOutBack(clamp01(k / 0.35));
    if (y < -150) continue;
    withScale(c, x + 170, y + 45, sc, () => {
      chunkyBox(c, x, y, 340, 90, 45, '#ffffff', 'rgba(0,0,0,0.2)', 7);
      c.beginPath();
      c.arc(x + 46, y + 45, 30, 0, Math.PI * 2);
      c.fillStyle = AVATARS[i % AVATARS.length];
      c.fill();
      c.font = font(40);
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      c.fillStyle = INK;
      c.fillText(text, x + 92, y + 48);
    });
  }
  const tk = easeOutBack(prog(lt, 0.3, 0.5));
  const title = fitText(c, w.outroTitle, 1300, 2, 110, 56, 900);
  withScale(c, 760, 300, tk, () => textBlock(c, title.lines, title.size, 760, 300, '#ffffff', INK, 900));
  const sk = prog(lt, 0.8, 0.5);
  if (sk > 0) {
    c.save();
    c.globalAlpha = sk;
    c.translate(0, (1 - easeOutCubic(sk)) * 40);
    const sub = fitText(c, w.outroSub, 1100, 2, 60, 34);
    chunkyBox(c, 760 - 620, 470, 1240, sub.lines.length > 1 ? 150 : 104, 52, '#ffd23f', 'rgba(0,0,0,0.25)', 9);
    textBlock(c, sub.lines, sub.size, 760, sub.lines.length > 1 ? 545 : 522, INK);
    c.restore();
  }
  mascotAt(c, p, tl, a, t, 1380, 440, 500, false, bump(prog(lt, 0.4, 0.6)) * 0.15);
}

// ------------------------------------------------------------- scenes and transitions

function drawScene(c: Ctx, p: QuizProject, tl: QuizTimeline, a: Assets, s: Scene, t: number) {
  c.save();
  if (s.kind === 'question') drawQuestion(c, p, tl, a, s, t);
  else if (s.kind === 'round') drawRound(c, p, tl, a, s, t);
  else if (s.kind === 'intro') drawIntro(c, p, tl, a, s, t);
  else drawOutro(c, p, tl, a, s, t);
  c.restore();
}

/** The paint colour of a splash going into scene s. */
const splashColour = (p: QuizProject, s: Scene) => (s.kind === 'round' ? ROUND_COLOURS[s.round][0] : s.kind === 'outro' ? '#ffd23f' : p.colours[0]);

/** Paint blobs that grow to cover the screen (cover 0..1). */
function splash(c: Ctx, cover: number, colour: string, seed: number) {
  if (cover <= 0) return;
  if (cover > 0.96) {
    c.fillStyle = colour;
    c.fillRect(0, 0, W, H);
    return;
  }
  const r = rand(seed);
  c.fillStyle = colour;
  for (let i = 0; i < 14; i++) {
    const x = r() * W;
    const y = r() * H;
    const lag = r() * 0.35;
    const k = clamp01((cover - lag) / (1 - lag));
    const rad = easeOutCubic(k) * (420 + r() * 300);
    if (rad <= 0) continue;
    c.beginPath();
    c.arc(x, y, rad, 0, Math.PI * 2);
    c.fill();
    // Drops around the blob.
    for (let j = 0; j < 5; j++) {
      const an = r() * Math.PI * 2;
      const d = rad * (1.05 + r() * 0.35);
      c.beginPath();
      c.arc(x + Math.cos(an) * d, y + Math.sin(an) * d, rad * (0.06 + r() * 0.08), 0, Math.PI * 2);
      c.fill();
    }
  }
}

/** The kind of change into scene i: a quick slide between questions, else a paint splash. */
export const transitionKind = (tl: QuizTimeline, i: number): 'slide' | 'splash' | null =>
  i <= 0 ? null : tl.scenes[i - 1].kind === 'question' && tl.scenes[i].kind === 'question' ? 'slide' : 'splash';

/**
 * Draws the video at time t onto `c`, whose canvas is `scale` × 1920 × 1080.
 * `scratch` gives two spare canvases of the same size (for slides).
 */
export function drawFrame(c: Ctx, p: QuizProject, tl: QuizTimeline, a: Assets, t: number, scale: number, scratch?: () => [HTMLCanvasElement, HTMLCanvasElement]) {
  c.setTransform(scale, 0, 0, scale, 0, 0);
  if (!tl.scenes.length) {
    c.fillStyle = '#222';
    c.fillRect(0, 0, W, H);
    return;
  }
  const i = sceneAt(tl, t);
  const s = tl.scenes[i];
  const lt = t - s.start;
  const kind = lt < TRANS ? transitionKind(tl, i) : null;
  if (!kind) {
    drawScene(c, p, tl, a, s, t);
    return;
  }
  const prev = tl.scenes[i - 1];
  const k = lt / TRANS;
  if (kind === 'slide' && scratch) {
    const [ca, cb] = scratch();
    const xa = ca.getContext('2d')!;
    const xb = cb.getContext('2d')!;
    xa.setTransform(scale, 0, 0, scale, 0, 0);
    xb.setTransform(scale, 0, 0, scale, 0, 0);
    drawScene(xa, p, tl, a, prev, prev.end - 1e-3);
    drawScene(xb, p, tl, a, s, t);
    const e = easeInOut(k);
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(ca, -e * W * scale, 0);
    c.drawImage(cb, (1 - e) * W * scale, 0);
    // A soft shadow on the edge between them.
    c.setTransform(scale, 0, 0, scale, 0, 0);
    const edge = (1 - e) * W;
    const g = c.createLinearGradient(edge - 40, 0, edge, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.25)');
    c.fillStyle = g;
    c.fillRect(edge - 40, 0, 40, H);
    return;
  }
  // Paint splash: cover the old scene, then uncover the new one.
  if (k < 0.5) drawScene(c, p, tl, a, prev, prev.end - 1e-3);
  else drawScene(c, p, tl, a, s, t);
  const cover = k < 0.5 ? easeInOut(k / 0.5) : 1 - easeInOut((k - 0.5) / 0.5);
  c.setTransform(scale, 0, 0, scale, 0, 0);
  splash(c, cover, splashColour(p, s), i * 31 + 5);
}
