/**
 * Text → editable vector shapes. The text is drawn with the browser's font
 * engine at high resolution, then traced into Bezier outlines (with holes for
 * letters like "o" and "a"). The result is ordinary shapes, so it can be
 * recoloured, edited node by node, keyframed and used in draw & colour videos.
 */
import type { Id, PathObject, Vec2 } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { addObject } from '@/engine/document/mutations';
import { DEFAULT_TRACE } from '@/engine/trace/trace';
import { createPathObject } from './projectService';
import { runTrace } from './traceService';

export interface TextOptions {
  text: string;
  font: string;
  /** Font size in document px. */
  size: number;
  bold: boolean;
  italic: boolean;
  color: string;
  align: 'left' | 'center';
  lineHeight: number;
}

export const FONTS = [
  { value: 'Comic Sans MS, Comic Neue, cursive', label: 'Comic (playful)' },
  { value: 'Arial, Helvetica, sans-serif', label: 'Sans serif' },
  { value: 'Georgia, Times New Roman, serif', label: 'Serif' },
  { value: 'Verdana, Geneva, sans-serif', label: 'Rounded sans' },
  { value: 'Impact, Haettenschweiler, sans-serif', label: 'Poster' },
  { value: 'Courier New, monospace', label: 'Typewriter' },
];

/** Draws the text on a canvas (black on transparent) at `scale` px per document px. */
function rasterize(o: TextOptions, scale: number) {
  const lines = o.text.split('\n');
  const px = o.size * scale;
  const font = `${o.italic ? 'italic ' : ''}${o.bold ? 'bold ' : ''}${px}px ${o.font}`;
  const probe = document.createElement('canvas').getContext('2d')!;
  probe.font = font;
  const widths = lines.map((l) => probe.measureText(l || ' ').width);
  const pad = Math.ceil(px * 0.3);
  const lh = px * o.lineHeight;
  const w = Math.ceil(Math.max(...widths)) + pad * 2;
  const h = Math.ceil(lh * lines.length + px * 0.4) + pad * 2;
  const c = document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.font = font;
  ctx.fillStyle = '#000';
  ctx.textBaseline = 'alphabetic';
  lines.forEach((l, i) => {
    const x = o.align === 'center' ? pad + (w - pad * 2 - widths[i]) / 2 : pad;
    ctx.fillText(l, x, pad + px * 0.9 + i * lh);
  });
  return { canvas: c, pad, width: w, height: h };
}

/** Converts text to shapes placed with its top-left at `at` (document coordinates). Returns the new object ids. */
export async function addTextShapes(o: TextOptions, at: Vec2, layerId: Id): Promise<Id[]> {
  if (!o.text.trim()) return [];
  // Render big enough for smooth outlines, but keep the trace fast.
  const scale = Math.max(1, Math.min(6, 220 / o.size));
  const r = rasterize(o, scale);
  const img = r.canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, r.width, r.height);
  const result = await runTrace(
    { image: img, place: { scale: 1 / scale, offset: { x: at.x - r.pad / scale, y: at.y - r.pad / scale } } },
    { ...DEFAULT_TRACE, mode: 'shapes', centerline: false, threshold: 128, levels: 1, noise: Math.max(4, scale * scale * 2), smoothing: 0.35, detail: 0.75, cornerAngle: 60 },
  );
  const shapes = result?.fills;
  if (!shapes?.length) throw new Error('No letters could be drawn with this font.');
  const label = o.text.replace(/\s+/g, ' ').trim().slice(0, 24);
  const objects: PathObject[] = shapes.map((s, i) => ({
    ...createPathObject(
      { anchors: s.outer, closed: true, ...(s.holes.length ? { holes: s.holes } : {}) },
      layerId,
      { fill: { kind: 'solid', color: o.color }, stroke: { paint: { kind: 'none' }, width: 1, cap: 'round', join: 'round', dash: null } },
      `“${label}” ${i + 1}`,
    ),
    fillRule: 'evenodd' as const,
  }));
  // Left-to-right reading order, so draw & colour animations write the text naturally.
  const lineH = o.size * o.lineHeight;
  const line = (ob: PathObject) => Math.floor((ob.transform.y - at.y) / lineH);
  objects.sort((a, b) => line(a) - line(b) || a.transform.x - b.transform.x);
  documentStore.getState().apply('Add text', (d) => objects.reduce((x, ob) => addObject(x, ob), d));
  selectionStore.setState({ objectIds: objects.map((x) => x.id), anchors: new Set() });
  return objects.map((x) => x.id);
}
