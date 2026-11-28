/** Loads a picture for an image fill: downscaled so projects stay small, plus its average colour (used by the brush palette). */
import type { Paint } from '@/types/document';

const MAX_SIDE = 1024;

export async function loadImageFill(file: Blob, fit: 'cover' | 'contain' | 'tile' = 'cover'): Promise<Extract<Paint, { kind: 'image' }>> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error('This file could not be opened as a picture.');
  }
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * k));
  const h = Math.max(1, Math.round(bmp.height * k));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  const px = ctx.getImageData(0, 0, w, h).data;
  let r = 0;
  let g = 0;
  let b = 0;
  let n = 0;
  let transparent = false;
  const step = Math.max(1, Math.floor((w * h) / 20000)) * 4;
  for (let i = 0; i < px.length; i += step) {
    if (px[i + 3] < 250) transparent = true;
    if (px[i + 3] < 16) continue;
    r += px[i];
    g += px[i + 1];
    b += px[i + 2];
    n++;
  }
  const hex = (v: number) => Math.round(v / Math.max(1, n)).toString(16).padStart(2, '0');
  const src = transparent ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9);
  return { kind: 'image', src, fit, scale: 1, averageColor: n ? `#${hex(r)}${hex(g)}${hex(b)}` : '#888888' };
}
