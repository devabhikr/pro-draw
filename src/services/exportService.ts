/** Image export. Files are only reported as exported once the Blob actually exists. */
import type { ProjectDocument } from '@/types/document';
import { documentToSvg } from '@/engine/rendering/paint';
import { serializeProject } from './projectService';

export type ImageFormat = 'png' | 'jpg' | 'svg';

export interface ImageExportOptions {
  format: ImageFormat;
  scale: number; // 1 = canvas size
  transparent: boolean;
  quality: number; // jpg 0..1
}

export async function exportImage(doc: ProjectDocument, opts: ImageExportOptions): Promise<Blob> {
  const transparent = opts.format === 'jpg' ? false : opts.transparent;
  const w = Math.round(doc.canvas.width * opts.scale);
  const h = Math.round(doc.canvas.height * opts.scale);
  const svg = documentToSvg(doc, { transparent, width: w, height: h });
  if (opts.format === 'svg') return new Blob([documentToSvg(doc, { transparent })], { type: 'image/svg+xml' });

  const maxSide = 16384;
  if (w > maxSide || h > maxSide || w * h > 268_000_000) throw new Error(`Export size ${w}×${h} is larger than this browser can render.`);

  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('The artwork could not be rasterized.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D is not available.');
    if (opts.format === 'jpg') {
      ctx.fillStyle = doc.canvas.transparent ? '#ffffff' : doc.canvas.background;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.drawImage(img, 0, 0, w, h);
    const type = opts.format === 'jpg' ? 'image/jpeg' : 'image/png';
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The browser failed to encode the image.'))), type, opts.quality),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function exportProjectFile(doc: ProjectDocument): Blob {
  return new Blob([serializeProject(doc)], { type: 'application/json' });
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export const safeFileName = (name: string) => name.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-') || 'artwork';
