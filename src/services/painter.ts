/**
 * "Paint like a painter" on the page: plans the painting in a worker (once per picture and taps) and
 * draws any moment of it on a canvas as big as the page. The live view and the video export use the
 * same drawing, so they look the same. Projects without `painter` never come here.
 */
import type { PainterSettings, ProjectDocument } from '@/types/document';
import { layoutPainter, momentAt, showOf, type PainterLayout, type PainterShow } from '@/engine/painter/show';
import type { PaintPlan, PaintPart } from '@/engine/painter/plan';
import type { Rgb } from '@/engine/painter/grid';
import { boardColour, themeOf } from '@/engine/theme/theme';
import { peekSurface } from '@/engine/raster/surfaces';
import { contentBox, sourcePictureLayer } from './colourPicture';

/** Longest side the painting is planned at, px. */
const PLAN_SIDE = 1100;

export interface ReadyPainting {
  key: string;
  plan: PaintPlan;
  /** The exact picture, for the end. */
  picture: HTMLImageElement;
}

let ready: ReadyPainting | null = null;
let job: { key: string; done: Promise<ReadyPainting>; worker: Worker } | null = null;
const listeners = new Set<() => void>();
let version = 0;

export const subscribePainting = (f: () => void) => (listeners.add(f), () => void listeners.delete(f));
export const paintingVersion = () => version;

const keyOf = (p: Pick<PainterSettings, 'src' | 'eyes' | 'lips'>) => `${p.src.length}:${p.src.slice(-60)}:${JSON.stringify([p.eyes, p.lips ?? null])}`;

/** The plan, when it is ready for these settings. */
export const paintingFor = (p: PainterSettings | undefined): ReadyPainting | null => (p && ready?.key === keyOf(p) ? ready : null);

/** Plans the painting (or returns the one already made). */
export function preparePainting(p: Pick<PainterSettings, 'src' | 'eyes' | 'lips'>, onProgress?: (f: number) => void): Promise<ReadyPainting> {
  const key = keyOf(p);
  if (ready?.key === key) return Promise.resolve(ready);
  if (job?.key === key) return job.done;
  job?.worker.terminate();
  const worker = new Worker(new URL('../engine/painter/painter.worker.ts', import.meta.url), { type: 'module' });
  const done = (async () => {
    const picture = new Image();
    picture.src = p.src;
    await picture.decode().catch(() => {
      throw new Error('The picture could not be opened.');
    });
    const k = Math.min(1, PLAN_SIDE / Math.max(picture.naturalWidth, picture.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(picture.naturalWidth * k));
    c.height = Math.max(1, Math.round(picture.naturalHeight * k));
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(picture, 0, 0, c.width, c.height);
    const image = ctx.getImageData(0, 0, c.width, c.height);
    const plan = await new Promise<PaintPlan>((resolve, reject) => {
      worker.onmessage = (e: MessageEvent<{ progress?: number; plan?: PaintPlan; error?: string }>) => {
        if (e.data.progress !== undefined) onProgress?.(e.data.progress);
        else if (e.data.plan) resolve(e.data.plan);
        else reject(new Error(e.data.error));
      };
      worker.onerror = (e) => reject(new Error(e.message || 'The painting could not be planned.'));
      worker.postMessage({ id: 1, image: { data: image.data, width: image.width, height: image.height }, taps: { eyes: p.eyes, lips: p.lips ?? null } });
    });
    if (!plan.parts.length) throw new Error('No colours were found in this picture. Pick a coloured picture.');
    const made = { key, plan, picture };
    if (job?.key === key) {
      ready = made;
      version++;
      listeners.forEach((f) => f());
    }
    return made;
  })().finally(() => {
    worker.terminate();
    if (job?.key === key) job = null;
  });
  job = { key, done, worker };
  return done;
}

const css = (c: Rgb, k = 1) => `rgb(${c.map((v) => Math.round(v * k)).join(',')})`;
const lighter = (c: Rgb, f: number) => css(c.map((v) => v + (255 - v) * f) as Rgb);

/** Draws a painting at any time on its own canvas. */
export class PainterStage {
  readonly canvas = document.createElement('canvas');
  /** The painted picture so far, plan px. */
  private paper = document.createElement('canvas');
  private data: ImageData;
  /** The picture before the part being painted. */
  private before: Uint8ClampedArray;
  private part = 0;
  /** Pixels of the part that are fully painted. */
  private done = 0;
  private show: PainterShow;
  private withPots: boolean | null = null;
  private layout: PainterLayout | null = null;
  private layoutKey = '';

  constructor(readonly painting: ReadyPainting) {
    const { width, height } = painting.plan;
    this.paper.width = width;
    this.paper.height = height;
    this.data = new ImageData(width, height);
    this.data.data.fill(255);
    this.before = this.data.data.slice();
    this.paper.getContext('2d')!.putImageData(this.data, 0, 0);
    this.show = showOf(painting.plan, true);
  }

  /** Brings the paper to a moment. Going forward only touches the new pixels. */
  private paintTo(part: number, at: number) {
    const { parts, width, height } = this.painting.plan;
    const px = this.data.data;
    let x0 = width;
    let y0 = height;
    let x1 = -1;
    let y1 = -1;
    const lay = (p: PaintPart, from: number, to: number, time: number) => {
      let whole = from;
      for (let k = from; k < to; k++) {
        const soft = Math.min(1, (time - p.at[k]) / 0.05);
        if (soft >= 1 && whole === k) whole = k + 1;
        const a = (Math.max(0, soft) * p.cover[k]) / 255;
        const i = p.px[k];
        for (let c = 0; c < 3; c++) px[i * 4 + c] = this.before[i * 4 + c] * (1 - a) + p.rgb[k * 3 + c] * a + 0.5;
        const x = i % width;
        const y = (i / width) | 0;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      return whole;
    };
    const upTo = (p: PaintPart, t: number) => {
      let a = 0;
      let b = p.at.length;
      while (a < b) {
        const m = (a + b) >> 1;
        if (p.at[m] <= t) a = m + 1;
        else b = m;
      }
      return a;
    };
    const now = part < parts.length && at >= 0 ? upTo(parts[part], at) : 0;
    if (part < this.part || (part === this.part && now < this.done)) {
      px.fill(255);
      this.before = px.slice();
      this.part = 0;
      this.done = 0;
      x0 = y0 = 0;
      x1 = width - 1;
      y1 = height - 1;
    }
    while (this.part < Math.min(part, parts.length)) {
      const p = parts[this.part];
      lay(p, this.done, p.px.length, Infinity);
      this.before = px.slice();
      this.part++;
      this.done = 0;
    }
    if (now > this.done) this.done = lay(parts[part], this.done, now, at);
    if (x1 >= x0) this.paper.getContext('2d')!.putImageData(this.data, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
  }

  render(doc: ProjectDocument, time: number, width: number, height: number): HTMLCanvasElement {
    const s = doc.painter!;
    const { plan, picture } = this.painting;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    const pots = s.pots !== false;
    if (pots !== this.withPots) {
      this.withPots = pots;
      this.show = showOf(plan, pots);
    }
    const page = doc.canvas;
    const theme = themeOf(doc);
    const framed = theme.board === 'chalkboard' || theme.frame !== 'none';
    const key = `${page.width}x${page.height}:${pots}:${framed}`;
    if (key !== this.layoutKey) {
      this.layoutKey = key;
      this.layout = layoutPainter(page, plan, pots, framed);
    }
    const lay = this.layout!;
    const now = momentAt(plan, this.show, lay, s, time, page);
    this.paintTo(now.part, now.at);

    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const k = width / page.width;
    ctx.setTransform(k, 0, 0, height / page.height, 0, 0);
    // A plain page gets a soft warm table; a board from the theme stays.
    if (!boardColour(doc)) {
      ctx.fillStyle = '#fdf0d6';
      ctx.fillRect(0, 0, page.width, page.height);
    }
    const m = lay.margin * 0.4;
    const box = (x: number, y: number, w: number, h: number, r: number, fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fill();
    };
    box(lay.x - m + m * 0.3, lay.y - m + m * 0.9, lay.w + m * 2, lay.h + m * 2, m * 1.8, 'rgba(140,100,40,.28)');
    box(lay.x - m, lay.y - m, lay.w + m * 2, lay.h + m * 2, m * 1.8, '#fff');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(this.paper, lay.x, lay.y, lay.w, lay.h);
    if (now.blend > 0) {
      ctx.globalAlpha = now.blend;
      ctx.drawImage(picture, lay.x, lay.y, lay.w, lay.h);
      ctx.globalAlpha = 1;
    }
    if (lay.tray) {
      const t = lay.tray;
      const r = Math.min(t.w, t.h) / 2;
      box(t.x, t.y + r * 0.13, t.w, t.h, r, 'rgba(140,100,40,.28)');
      box(t.x, t.y, t.w, t.h, r, '#fffaf0');
      for (const p of lay.pots) {
        const dot = (x: number, y: number, rx: number, ry: number, fill: string) => {
          ctx.fillStyle = fill;
          ctx.beginPath();
          ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
        };
        dot(p.x, p.y, p.r * 1.14, p.r * 1.14, '#dcccb0');
        dot(p.x, p.y, p.r, p.r, css(p.colour));
        dot(p.x - p.r * 0.4, p.y - p.r * 0.55, p.r * 0.22, p.r * 0.14, lighter(p.colour, 0.4));
      }
    }
    if (now.brush) {
      const b = now.brush;
      const p = plan.parts[b.part];
      const unit = (Math.max(plan.width, plan.height) / 1365) * lay.scale * 1.15;
      this.brush(ctx, b.x, b.y, b.lift, b.lean, p.colour, p.size * unit, unit, k);
    }
    return this.canvas;
  }

  private brush(ctx: CanvasRenderingContext2D, x: number, y: number, lift: number, lean: number, colour: Rgb, size: number, unit: number, k: number) {
    ctx.save();
    ctx.translate(x, y - lift * 30 * unit);
    ctx.rotate((lean * Math.PI) / 180);
    const s = size * (1 + 0.07 * lift);
    ctx.scale(s, s);
    // The middle of the brush hair is on the stroke, so the tip reaches a little past it.
    ctx.translate(0, 13);
    const shape = (pts: [number, number][], fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      pts.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b)));
      ctx.closePath();
      ctx.fill();
    };
    const hair = (grow: number, drop: number): [number, number][] => {
      const side: [number, number][] = [];
      for (let i = 0; i <= 16; i++) {
        const t = i / 16;
        side.push([18 * Math.pow(Math.sin(Math.PI * t * 0.62), 0.8) * grow, 2 - 64 * t + drop]);
      }
      return [...side, ...side.reverse().map(([a, b]): [number, number] => [-a, b])];
    };
    // The shadow comes from the whole brush: farther away when it is lifted.
    ctx.shadowColor = 'rgba(60,40,20,.32)';
    ctx.shadowBlur = (6 + 10 * lift) * unit * k;
    ctx.shadowOffsetX = (7 + 24 * lift) * unit * k;
    ctx.shadowOffsetY = (9 + 60 * lift) * unit * k;
    const body: [number, number][] = [[-15, -62], [-11, -108], [-15, -150], [-9, -215], [-5, -262], [5, -262], [9, -215], [15, -150], [11, -108], [15, -62]];
    const outline = hair(1.12, 0);
    ctx.fillStyle = '#d65c3c';
    ctx.beginPath();
    body.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b)));
    ctx.closePath();
    outline.forEach(([a, b], i) => (i ? ctx.lineTo(a, b) : ctx.moveTo(a, b)));
    ctx.closePath();
    ctx.fill();
    ctx.shadowColor = 'transparent';
    shape([[3, -104], [6, -150], [4, -215], [2, -262], [5, -262], [9, -215], [15, -150], [11, -104]], '#b24430');
    shape([[-15, -62], [-11, -108], [11, -108], [15, -62]], '#c4c8d0');
    shape([[-9, -62], [-7, -108], [-2, -108], [-3, -62]], '#eef1f5');
    for (const b of [-74, -96]) shape([[-14, b], [-14, b + 3], [14, b + 3], [14, b]], '#969aa4');
    shape(outline, colour[0] + colour[1] + colour[2] > 150 ? css(colour, 0.72) : 'rgb(70,70,74)');
    shape(hair(0.93, -2), css(colour));
    ctx.strokeStyle = lighter(colour, 0.3);
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-6, -16);
    ctx.quadraticCurveTo(-10, -34, -8, -52);
    ctx.stroke();
    ctx.restore();
  }
}

/** Longest side of the picture kept in the project, px. */
const KEEP_SIDE = 1400;

/** Empty white sides are cut down to a small margin, so the drawing is big on the page. */
function withoutEmptySides(src: CanvasImageSource, x: number, y: number, w: number, h: number) {
  const same = { x, y, w, h };
  const k = Math.min(1, 700 / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
  const px = ctx.getImageData(0, 0, c.width, c.height).data;
  const corners = [0, c.width - 1, (c.height - 1) * c.width, c.height * c.width - 1];
  if (corners.some((i) => Math.min(px[i * 4], px[i * 4 + 1], px[i * 4 + 2]) < 240)) return same;
  const b = contentBox(px, c.width, c.height);
  if (!b) return same;
  const pad = Math.max(b.w, b.h) * 0.05;
  const x0 = Math.max(0, b.x - pad) / k;
  const y0 = Math.max(0, b.y - pad) / k;
  return { x: x + x0, y: y + y0, w: Math.min(w, (b.x + b.w + pad) / k) - x0, h: Math.min(h, (b.y + b.h + pad) / k) - y0 };
}

/** The picture on white paper as a data URL. PNG keeps flat colours clean; big photos become JPEG. */
function onPaper(src: CanvasImageSource, ...area: [number, number, number, number]): string {
  const { x, y, w, h } = withoutEmptySides(src, ...area);
  const k = Math.min(1, KEEP_SIDE / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
  const png = c.toDataURL('image/png');
  return png.length < 2_000_000 ? png : c.toDataURL('image/jpeg', 0.95);
}

/** The project's imported picture (only its see-through sides are cut off), or null. */
export function painterPicture(doc: ProjectDocument): string | null {
  const id = sourcePictureLayer(doc);
  const c = id ? peekSurface(id) : null;
  if (!c) return null;
  const px = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
  let [x0, y0, x1, y1] = [c.width, c.height, -1, -1];
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++)
      if (px[(y * c.width + x) * 4 + 3] > 127) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  return x1 < x0 ? null : onPaper(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
}

/** A picture file from the person's device. */
export async function painterPictureFromFile(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image();
    im.src = url;
    await im.decode();
    return onPaper(im, 0, 0, im.naturalWidth, im.naturalHeight);
  } catch {
    throw new Error('This file could not be opened as a picture. Use a PNG or JPG.');
  } finally {
    URL.revokeObjectURL(url);
  }
}
