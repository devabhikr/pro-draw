/**
 * Flattens the document (vector + raster layers, in order) onto a canvas.
 * Used for PNG/JPG export, the paint bucket's "sample all layers" mode,
 * the eyedropper, and (Phase 8) video frames. Never modifies the document.
 */
import { layerAlpha, layerShown } from '../document/groups';
import type { ProjectDocument } from '@/types/document';
import { documentToSvg } from './paint';
import { peekSurface } from '../raster/surfaces';
import { isRevealCover, revealPlayerFor } from '../animation/reveal';

export interface CompositeOptions {
  scale?: number;
  transparent?: boolean;
  /** Skip these layers (e.g. the layer being filled). */
  exclude?: Set<string>;
  /** Hook to draw extra content per layer (mask layers / reveal in Phase 6). */
  drawLayer?: (ctx: CanvasRenderingContext2D, layerId: string) => boolean;
  canvas?: HTMLCanvasElement;
  /** Render reveal covers and draw & colour animations as they look at this timeline time (seconds). */
  time?: number;
  /** Don't keep the rendered vector image in the cache (video frames are each used once). */
  noCache?: boolean;
}

const imageCache = new Map<string, HTMLImageElement>();

async function svgImage(svg: string, cache = true): Promise<HTMLImageElement> {
  const cached = cache ? imageCache.get(svg) : undefined;
  if (cached) return cached;
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('Vector layer could not be rendered.'));
      img.src = url;
    });
    await img.decode().catch(() => undefined);
    if (cache) {
      if (imageCache.size > 24) imageCache.clear();
      imageCache.set(svg, img);
    }
    return img;
  } finally {
    // Keep the URL alive until decoded; the decoded image no longer needs it.
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

export async function renderComposite(doc: ProjectDocument, opts: CompositeOptions = {}): Promise<HTMLCanvasElement> {
  const scale = opts.scale ?? 1;
  const W = Math.round(doc.canvas.width * scale);
  const H = Math.round(doc.canvas.height * scale);
  const canvas = opts.canvas ?? document.createElement('canvas');
  if (canvas.width !== W || canvas.height !== H) {
    canvas.width = W;
    canvas.height = H;
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, W, H);
  if (!opts.transparent && !doc.canvas.transparent) {
    ctx.fillStyle = doc.canvas.background;
    ctx.fillRect(0, 0, W, H);
  }

  // Batch consecutive vector layers into one SVG render.
  let batch: string[] = [];
  const flush = async () => {
    if (!batch.length) return;
    const svg = documentToSvg(doc, { transparent: true, width: W, height: H, layerIds: new Set(batch), time: opts.time });
    batch = [];
    ctx.drawImage(await svgImage(svg, !opts.noCache), 0, 0, W, H);
  };

  for (const lid of doc.layerOrder) {
    const l = doc.layers[lid];
    if (!l || l.guide || !layerShown(doc, l) || opts.exclude?.has(lid)) continue;
    if (l.type === 'vector') {
      batch.push(lid);
      continue;
    }
    await flush();
    if (opts.drawLayer?.(ctx, lid)) continue;
    const surface =
      opts.time !== undefined && isRevealCover(l) && l.reveal.strokes.length
        ? (() => {
            const p = revealPlayerFor(`export:${lid}`, doc.canvas.width, doc.canvas.height);
            p.renderAt(l.reveal, opts.time!, doc.canvas.width, doc.canvas.height);
            return p.canvas;
          })()
        : peekSurface(lid);
    if (!surface) continue;
    ctx.save();
    ctx.globalAlpha = layerAlpha(doc, l);
    ctx.globalCompositeOperation = l.blendMode === 'normal' ? 'source-over' : l.blendMode;
    ctx.drawImage(surface, 0, 0, W, H);
    ctx.restore();
  }
  await flush();
  return canvas;
}
