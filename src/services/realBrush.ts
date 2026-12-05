/**
 * Real brush painter: paints each shape's line and colour once with p5.brush
 * (MIT, bundled with the app, works offline; needs WebGL2) and hands the
 * pictures to the animation (engine/animation/realBrushArt.ts).
 *
 * p5.brush is only loaded when the Real brush option is switched on, so the
 * normal pen and brush are not changed or slowed down at all.
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { ProjectDocument } from '@/types/document';
import { hasDrawAnim, objectRings } from '@/engine/animation/drawAnim';
import { artVersion, missingArt, realBrushOf, setArt, type ArtJob } from '@/engine/animation/realBrushArt';

type Brush = typeof import('p5.brush/standalone');

let lib: Promise<Brush> | null = null;
const loadBrush = () => (lib ??= import('p5.brush/standalone'));

/** True when this browser can run the real brush (it needs WebGL2). */
let supported: boolean | null = null;
export function realBrushSupported(): boolean {
  // Checked once: every test makes a WebGL context, and browsers drop the
  // oldest ones (the brush's own!) when there are too many.
  if (supported === null) {
    try {
      const gl = document.createElement('canvas').getContext('webgl2');
      supported = !!gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
    } catch {
      supported = false;
    }
  }
  return supported;
}

/** Line tools: p5.brush brush name and how thick it is for a 1 px line. */
const LINE_BRUSH: Record<string, { name: string; k: number; passes: number; ink: number }> = {
  pencil: { name: '2B', k: 0.8, passes: 1, ink: 1 },
  charcoal: { name: 'charcoal', k: 0.38, passes: 1, ink: 1 },
  marker: { name: 'marker', k: 0.45, passes: 1, ink: 2.4 },
  pen: { name: 'rotring', k: 2.2, passes: 1, ink: 1.2 },
};

const rgb = (hex: string): [number, number, number] => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/**
 * Lines are painted on plain paper (white, or black for light chalk lines) and
 * then turned into ink with see-through paper: how far each pixel is from the
 * paper colour is how much ink is there. This keeps the brush grain and avoids
 * light edges around the line on any board colour.
 */
function inkOnly(ctx: CanvasRenderingContext2D, w: number, h: number, ink: [number, number, number], paper: number, strength: number) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  const span = Math.max(40, ...ink.map((c) => Math.abs(c - paper)));
  for (let i = 0; i < d.length; i += 4) {
    const diff = Math.max(Math.abs(d[i] - paper), Math.abs(d[i + 1] - paper), Math.abs(d[i + 2] - paper));
    d[i] = ink[0];
    d[i + 1] = ink[1];
    d[i + 2] = ink[2];
    d[i + 3] = Math.min(255, Math.round((diff / span) * 255 * strength));
  }
  ctx.putImageData(img, 0, 0);
}

let canvas: HTMLCanvasElement | null = null;
let out: HTMLCanvasElement | null = null;

/** Pixels per document px: sharp in a 1080p video, but not too big for a phone. */
const pxScale = (docW: number, docH: number) => Math.min(2, Math.max(0.5, 1920 / Math.max(docW, docH)));

/**
 * One WebGL canvas big enough for the whole page, made once: the brush does not
 * like switching to a new canvas part way (later strokes came out empty).
 */
function ensureCanvas(b: Brush, w: number, h: number) {
  if (!canvas || canvas.width < w || canvas.height < h) {
    const c = document.createElement('canvas');
    c.width = Math.max(w, canvas?.width ?? 0);
    c.height = Math.max(h, canvas?.height ?? 0);
    canvas = c;
    // If the browser drops this WebGL context, make a fresh canvas next time.
    c.addEventListener('webglcontextlost', () => {
      if (canvas === c) canvas = null;
    });
    b.load(c);
  }
  return canvas;
}

/** Fewer points for very long outlines (the brush is slow on thousands of points). */
function thin(pts: { x: number; y: number }[], max = 500): [number, number][] {
  const step = Math.max(1, Math.ceil(pts.length / max));
  const res: [number, number][] = [];
  for (let i = 0; i < pts.length; i += step) res.push([pts[i].x, pts[i].y]);
  const last = pts[pts.length - 1];
  if (res.length && (res[res.length - 1][0] !== last.x || res[res.length - 1][1] !== last.y)) res.push([last.x, last.y]);
  return res;
}

const toBlob = (c: HTMLCanvasElement) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Picture could not be saved.'))), 'image/webp', 0.9));

const toDataUrl = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });

/** Paints one shape's line or colour and stores the picture. */
async function paint(b: Brush, job: ArtJob, docW: number, docH: number) {
  if (!job.rings.length) return;
  // Pixels per document px: sharp in a 1080p video, but not too big for a phone.
  const k = pxScale(docW, docH);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const r of job.rings)
    for (const p of r) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
  const pad = job.kind === 'line' ? job.width * 2 + 6 : 4;
  minX = Math.max(-pad, minX - pad);
  minY = Math.max(-pad, minY - pad);
  maxX = Math.min(docW + pad, maxX + pad);
  maxY = Math.min(docH + pad, maxY + pad);
  if (maxX <= minX || maxY <= minY) return;
  const pw = Math.max(1, Math.ceil((maxX - minX) * k));
  const ph = Math.max(1, Math.ceil((maxY - minY) * k));
  const gl = ensureCanvas(b, pw, ph);

  b.seed(job.seed);
  b.noiseSeed(job.seed);
  const ink = rgb(job.colour);
  const paper = job.kind === 'line' && ink[0] + ink[1] + ink[2] > 384 ? 0 : 255;
  b.clear();
  b.push();
  b.translate(-gl.width / 2, -gl.height / 2);
  b.scale(k);
  b.translate(-minX, -minY);
  if (job.kind === 'line') {
    const tool = LINE_BRUSH[job.style] ?? LINE_BRUSH.pencil;
    b.noFill();
    b.set(tool.name, job.colour, Math.max(0.3, job.width * tool.k));
    for (let pass = 0; pass < tool.passes; pass++)
      for (const r of job.rings) {
        const pts = thin(r);
        if (job.closed && pts.length > 2) pts.push(pts[0]);
        if (pts.length > 1) b.spline(pts, 0);
      }
  } else {
    const outer = thin(job.rings[0]);
    if (outer.length > 2) {
      b.noStroke();
      if (job.style === 'pencil') {
        // Colour pencil: a light wash, then pencil strokes on top.
        b.wash(job.colour, 170);
        b.polygon(outer);
        b.noWash();
        b.hatch(Math.max(2.5, 4 / k), 45, { rand: 0.15 });
        b.hatchStyle('cpencil', job.colour, 1.4);
        b.polygon(outer);
        b.noHatch();
      } else {
        // Watercolour: a flat base so the colour stays true, then a textured wash
        // with a soft edge on top (cut to the shape below).
        b.wash(job.colour, 150);
        b.polygon(outer);
        b.noWash();
        b.fill(job.colour, 235);
        b.fillBleed(0.12, 'out');
        b.fillTexture(0.45, 0.35);
        b.polygon(outer);
        b.noFill();
      }
    }
  }
  b.pop();
  b.render();

  // Copy the painted part out (and cut colours exactly to the shape, holes too).
  out ??= document.createElement('canvas');
  out.width = pw;
  out.height = ph;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.clearRect(0, 0, pw, ph);
  ctx.save();
  // Lines go on plain paper first (see inkOnly).
  if (job.kind === 'line') {
    ctx.fillStyle = paper ? '#ffffff' : '#000000';
    ctx.fillRect(0, 0, pw, ph);
  }
  if (job.kind === 'colour') {
    const path = new Path2D();
    for (const r of job.rings) {
      r.forEach((p, i) => (i ? path.lineTo((p.x - minX) * k, (p.y - minY) * k) : path.moveTo((p.x - minX) * k, (p.y - minY) * k)));
      path.closePath();
    }
    ctx.clip(path, job.rings.length > 1 ? 'evenodd' : job.fillRule);
  }
  ctx.drawImage(gl, 0, 0, pw, ph, 0, 0, pw, ph);
  ctx.restore();
  if (job.kind === 'line') inkOnly(ctx, pw, ph, ink, paper, (LINE_BRUSH[job.style] ?? LINE_BRUSH.pencil).ink);
  const blob = await toBlob(out);
  setArt(job.key, { x: minX, y: minY, w: pw / k, h: ph / k, blob: URL.createObjectURL(blob), data: await toDataUrl(blob) });
}

const animLayers = (doc: ProjectDocument) => doc.layerOrder.map((id) => doc.layers[id]).filter(hasDrawAnim);

/** How many shapes still need their real brush picture. */
export const realBrushPending = (doc: ProjectDocument) => missingArt(doc, animLayers(doc), objectRings).length;

let running: Promise<void> = Promise.resolve();

/**
 * Paints every real brush picture the document still needs. Safe to call
 * often: calls run one after another and skip what is already painted.
 */
export function paintRealBrush(doc: ProjectDocument, onProgress?: (done: number, total: number) => void): Promise<void> {
  const next = running.then(async () => {
    if (!realBrushOf(doc)) return;
    const jobs = missingArt(doc, animLayers(doc), objectRings);
    if (!jobs.length) return;
    const b = await loadBrush();
    b.angleMode(b.DEGREES);
    const k = pxScale(doc.canvas.width, doc.canvas.height);
    ensureCanvas(b, Math.ceil((doc.canvas.width + 200) * k), Math.ceil((doc.canvas.height + 200) * k));
    let i = 0;
    for (const job of jobs) {
      await paint(b, job, doc.canvas.width, doc.canvas.height);
      onProgress?.(++i, jobs.length);
      emit();
      // Let the page breathe between shapes.
      await new Promise((r) => setTimeout(r, 0));
    }
  });
  running = next.catch(() => undefined);
  return next;
}

// ---------------------------------------------------------------- React

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

let warned = false;

/** Paints missing real brush pictures in the background and redraws when they are ready. */
export function useRealBrushArt(doc: ProjectDocument) {
  useSyncExternalStore(subscribe, artVersion);
  const on = !!realBrushOf(doc);
  useEffect(() => {
    if (!on) return;
    const id = setTimeout(() => {
      paintRealBrush(doc).catch((e) => {
        if (!warned) console.warn('Real brush could not paint:', e);
        warned = true;
      });
    }, 150);
    return () => clearTimeout(id);
  }, [doc, on]);
}
