/**
 * Flattens the document (vector + raster layers, in order) onto a canvas.
 * Used for PNG/JPG export, the paint bucket's "sample all layers" mode,
 * the eyedropper, and (Phase 8) video frames. Never modifies the document.
 */
import { loopMix } from '../theme/loop';
import { layerAlpha, layerShown } from '../document/groups';
import type { ProjectDocument } from '@/types/document';
import { documentToSvg } from './paint';
import { peekSurface } from '../raster/surfaces';
import { isRevealCover, revealPlayerFor } from '../animation/reveal';
import { boardColour, themeSvg } from '../theme/theme';
import { finishMarkup, finishScale, popupStart } from '../theme/fun';
import { popupRest } from '../theme/popup';
import { painterOn } from '../painter/show';
import { resolveArt } from '../animation/realBrushArt';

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
  /** Draws the 3D pop-up ending, `e` seconds into it, at this size (without it the flat picture stays). */
  popup?: (doc: ProjectDocument, e: number, width: number, height: number) => HTMLCanvasElement;
  /** Draws the "Paint like a painter" video at this time and size (without it the normal picture shows). */
  painter?: (doc: ProjectDocument, time: number, width: number, height: number) => HTMLCanvasElement;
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
  const board = boardColour(doc);
  if (!opts.transparent && (board || !doc.canvas.transparent)) {
    ctx.fillStyle = board ?? doc.canvas.background;
    ctx.fillRect(0, 0, W, H);
  }
  // Video theme: the board behind the picture, the frame on top (under the pens and hands).
  const themed = !opts.transparent && !opts.exclude;
  const back = themed ? themeSvg(doc, 'back', W, H) : '';
  if (back) ctx.drawImage(await svgImage(back), 0, 0, W, H);
  let front = themed ? themeSvg(doc, 'front', W, H) : '';

  // Paint like a painter: this is the whole video, the layers are not in it.
  if (opts.painter && opts.time !== undefined && painterOn(doc)) {
    ctx.drawImage(opts.painter(doc, opts.time, W, H), 0, 0, W, H);
    if (front) ctx.drawImage(await svgImage(front), 0, 0, W, H);
    return canvas;
  }

  const drawn = doc.layerOrder.filter((lid) => {
    const l = doc.layers[lid];
    return l && !l.guide && layerShown(doc, l) && !opts.exclude?.has(lid);
  });
  const lastVector = [...drawn].reverse().find((lid) => doc.layers[lid].type === 'vector');

  // 3D pop-up ending: its shapes leave the flat picture and come back as a toy on top.
  const popAt = opts.time !== undefined && opts.popup ? popupStart(doc) : null;
  const rest = opts.time !== undefined ? popupRest(doc, popAt, opts.time) : null;

  // Batch consecutive vector layers into one SVG render.
  let batch: string[] = [];
  const flush = async () => {
    if (!batch.length) return;
    const last = batch.includes(lastVector!);
    const withFront = !!front && last && !rest;
    const svg = documentToSvg(rest ?? doc, { transparent: true, width: W, height: H, layerIds: new Set(batch), time: opts.time, themeBack: false, themeFront: withFront, fun: last && !rest });
    if (withFront) front = '';
    batch = [];
    ctx.drawImage(await svgImage(svg, !opts.noCache), 0, 0, W, H);
  };

  // Fun end show: the picture bounces (around the page centre).
  const bounce = opts.time !== undefined ? finishScale(doc, opts.time) : 1;
  ctx.save();
  if (bounce !== 1) {
    ctx.translate(W / 2, H / 2);
    ctx.scale(bounce, bounce);
    ctx.translate(-W / 2, -H / 2);
  }
  for (const lid of drawn) {
    const l = doc.layers[lid];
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
  if (rest) {
    ctx.drawImage(opts.popup!(doc, opts.time! - popAt!, W, H), 0, 0, W, H);
    if (front) ctx.drawImage(await svgImage(front), 0, 0, W, H);
    front = '';
    const fun = resolveArt(finishMarkup(doc, opts.time!), 'data');
    if (fun) ctx.drawImage(await svgImage(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${doc.canvas.width} ${doc.canvas.height}">${fun}</svg>`, false), 0, 0, W, H);
  }
  ctx.restore();
  if (front) ctx.drawImage(await svgImage(front), 0, 0, W, H);
  // Loop ending: the start of the video fades in over the end.
  const mix = opts.time !== undefined && !opts.exclude ? loopMix(doc, opts.time) : 0;
  if (mix > 0) {
    const start = await renderComposite(doc, { ...opts, canvas: undefined, time: 0 });
    ctx.save();
    ctx.globalAlpha = mix;
    ctx.drawImage(start, 0, 0, W, H);
    ctx.restore();
  }
  return canvas;
}
