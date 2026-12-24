/** Image export. Files are only reported as exported once the Blob actually exists. */
import type { ProjectDocument } from '@/types/document';
import { documentToSvg } from '@/engine/rendering/paint';
import { renderComposite } from '@/engine/rendering/composite';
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
  if (opts.format === 'svg') return new Blob([documentToSvg(doc, { transparent, embedRaster: true })], { type: 'image/svg+xml' });
  const w = Math.round(doc.canvas.width * opts.scale);
  const h = Math.round(doc.canvas.height * opts.scale);
  if (w > 16384 || h > 16384 || w * h > 268_000_000) throw new Error(`Export size ${w}×${h} is larger than this browser can render.`);
  const exportDoc = opts.format === 'jpg' && doc.canvas.transparent ? { ...doc, canvas: { ...doc.canvas, transparent: false, background: '#ffffff' } } : doc;
  const canvas = await renderComposite(exportDoc, { scale: opts.scale, transparent });
  const type = opts.format === 'jpg' ? 'image/jpeg' : 'image/png';
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The browser failed to encode the image.'))), type, opts.quality),
  );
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

export const safeFileName = (name: string) => name.replace(/[^\p{L}\p{M}\p{N}_\- ]+/gu, '').trim().replace(/\s+/g, '-') || 'artwork';
