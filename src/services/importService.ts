/**
 * Image import: PNG, JPG, WebP, GIF and SVG files become a reference layer
 * (a pixel layer at document resolution) fitted and centred on the canvas.
 * Reference layers can be painted over, traced into editable vector shapes,
 * or used as a guide. SVG files are rasterized here.
 */
import type { Id } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { addLayer } from '@/engine/document/mutations';
import { getSurface, notifySurface } from '@/engine/raster/surfaces';
import { createLayer } from './projectService';

export const IMPORT_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,.png,.jpg,.jpeg,.webp,.gif,.svg';

export const isImportableImage = (f: File) => /^image\/(png|jpeg|webp|gif|svg\+xml)$/.test(f.type) || /\.(png|jpe?g|webp|gif|svg)$/i.test(f.name);

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close?: () => void }> {
  const isSvg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
  if (!isSvg) {
    try {
      const bmp = await createImageBitmap(file);
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      /* fall back to <img> below */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((res, rej) => {
      img.onload = () => res();
      img.onerror = () => rej(new Error('The file is not a readable image.'));
      img.src = url;
    });
    let width = img.naturalWidth;
    let height = img.naturalHeight;
    if (isSvg && (!width || !height)) {
      // SVGs without width/height: use the viewBox, else a default size.
      const text = await file.text();
      const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
      width = vb ? parseFloat(vb[1]) : 1024;
      height = vb ? parseFloat(vb[2]) : 1024;
    }
    if (!width || !height) throw new Error('The image has no size.');
    return { source: img, width, height };
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

/** Imports an image file as a new reference layer above the active layer. Returns the layer id. */
export async function importImageFile(file: File, opts: { big?: boolean } = {}): Promise<Id> {
  if (!isImportableImage(file)) throw new Error(`"${file.name}" is not a supported image (PNG, JPG, WebP, GIF or SVG).`);
  const { source, width, height, close } = await decode(file);
  const doc = documentStore.getState().doc;
  const { width: W, height: H } = doc.canvas;
  // Fit inside the canvas (never upscale small images beyond 1:1 unless they are vector).
  const isSvg = /svg/i.test(file.type) || /\.svg$/i.test(file.name);
  // `big`: fill 90% of the page, even when the picture is small (for tracing).
  const s = opts.big ? Math.min((W * 0.9) / width, (H * 0.9) / height) : Math.min(W / width, H / height, isSvg ? Infinity : 1);
  const w = width * s;
  const h = height * s;
  const name = file.name.replace(/\.[^.]+$/, '') || 'Image';
  const layer = { ...createLayer(name, 'reference'), assetId: null };
  const surface = getSurface(layer.id, W, H);
  const ctx = surface.getContext('2d', { willReadFrequently: true })!;
  ctx.clearRect(0, 0, W, H);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, (W - w) / 2, (H - h) / 2, w, h);
  close?.();
  notifySurface(layer.id);
  documentStore.getState().apply('Import image', (d) => addLayer(d, layer, selectionStore.getState().activeLayerId));
  selectionStore.getState().setActiveLayer(layer.id);
  return layer.id;
}
