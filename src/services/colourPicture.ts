/**
 * Colour from picture: gets the coloured picture for a Colours layer.
 * - "Use the traced picture": the picture the shapes were traced from (a hidden
 *   picture layer), cropped to the drawing.
 * - "Pick a coloured picture": another file, like a coloured version of a line
 *   picture. Its drawing is cropped and stretched over the traced drawing, so the
 *   parts line up (both pictures should show the same drawing).
 */
import type { ColourPicture, Id, ProjectDocument } from '@/types/document';
import { hasDrawAnim } from '@/engine/animation/drawAnim';
import { peekSurface } from '@/engine/raster/surfaces';
import { worldBounds } from '@/engine/selection/geometry';

const MAX_SIDE = 2048;

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * The drawing's box in a picture: first the part that is not see-through, then,
 * inside it, everything that is not the paper colour (its top-left pixel).
 */
export function contentBox(px: Uint8ClampedArray, W: number, H: number): Box | null {
  const scan = (keep: (i: number) => boolean, x0 = 0, y0 = 0, x1 = W - 1, y1 = H - 1): Box | null => {
    let a = Infinity;
    let b = Infinity;
    let c = -1;
    let d = -1;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++)
        if (keep((y * W + x) * 4)) {
          if (x < a) a = x;
          if (x > c) c = x;
          if (y < b) b = y;
          if (y > d) d = y;
        }
    return c < 0 ? null : { x: a, y: b, w: c - a + 1, h: d - b + 1 };
  };
  const solid = scan((i) => px[i + 3] > 8);
  if (!solid) return null;
  const t = (solid.y * W + solid.x) * 4;
  if (px[t + 3] <= 250) return solid;
  const paper = [px[t], px[t + 1], px[t + 2]];
  return scan((i) => px[i + 3] > 8 && Math.abs(px[i] - paper[0]) + Math.abs(px[i + 1] - paper[1]) + Math.abs(px[i + 2] - paper[2]) > 40, solid.x, solid.y, solid.x + solid.w - 1, solid.y + solid.h - 1) ?? solid;
}

/** A picture layer (imported picture) that has something on it: the one the shapes were most likely traced from. */
export function sourcePictureLayer(doc: ProjectDocument): Id | null {
  for (let i = doc.layerOrder.length - 1; i >= 0; i--) {
    const l = doc.layers[doc.layerOrder[i]];
    if (!l || l.guide || (l.type !== 'raster' && l.type !== 'reference')) continue;
    const c = peekSurface(l.id);
    if (!c) continue;
    const px = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
    if (contentBox(px, c.width, c.height)) return l.id;
  }
  return null;
}

/** Cuts a box out of a picture, at most MAX_SIDE, as a data URL (JPEG when it has no see-through parts). */
function cut(src: CanvasImageSource, box: Box, transparent: boolean): string {
  const k = Math.min(1, MAX_SIDE / Math.max(box.w, box.h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(box.w * k));
  c.height = Math.max(1, Math.round(box.h * k));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(src, box.x, box.y, box.w, box.h, 0, 0, c.width, c.height);
  return transparent ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.92);
}

const hasSeeThrough = (px: Uint8ClampedArray) => {
  for (let i = 3; i < px.length; i += 4 * 7) if (px[i] < 250) return true;
  return false;
};

/** The traced picture, cropped to its drawing, placed where it is on the page. */
export function tracedPicture(doc: ProjectDocument): ColourPicture | null {
  const id = sourcePictureLayer(doc);
  const c = id ? peekSurface(id) : null;
  if (!c) return null;
  const px = c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data;
  const box = contentBox(px, c.width, c.height);
  if (!box) return null;
  return { src: cut(c, box, hasSeeThrough(px)), ...box };
}

/** Where the drawing is on the page: the traced picture's drawing, else the box around the layer's shapes (and its lines layer). */
export function drawingBox(doc: ProjectDocument, layerId: Id): Box | null {
  const id = sourcePictureLayer(doc);
  const c = id ? peekSurface(id) : null;
  if (c) {
    const box = contentBox(c.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    if (box) return box;
  }
  const l = doc.layers[layerId];
  const ids = [...(l?.objectIds ?? [])];
  const after = hasDrawAnim(l) && l.drawAnim.startAfter ? doc.layers[l.drawAnim.startAfter] : undefined;
  if (after) ids.push(...after.objectIds);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const oid of ids) {
    const o = doc.objects[oid];
    if (!o || !o.visible) continue;
    const b = worldBounds(o);
    x0 = Math.min(x0, b.minX);
    y0 = Math.min(y0, b.minY);
    x1 = Math.max(x1, b.maxX);
    y1 = Math.max(y1, b.maxY);
  }
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** A coloured picture file, cropped to its drawing and stretched over the drawing on the page. */
export async function pictureFromFile(doc: ProjectDocument, layerId: Id, file: Blob): Promise<ColourPicture> {
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file);
  } catch {
    throw new Error('This file could not be opened as a picture.');
  }
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  const px = ctx.getImageData(0, 0, c.width, c.height).data;
  const own = contentBox(px, c.width, c.height) ?? { x: 0, y: 0, w: c.width, h: c.height };
  const place = drawingBox(doc, layerId) ?? { x: 0, y: 0, w: doc.canvas.width, h: doc.canvas.height };
  return { src: cut(c, own, hasSeeThrough(px)), ...place };
}
