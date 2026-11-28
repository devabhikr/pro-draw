/** Paint → SVG conversions shared by the live renderer and the SVG exporter. */
import type { Paint, PathObject, ProjectDocument } from '@/types/document';
import { fromTransform, toSvgMatrix } from '../math/matrix';
import { toSvgPathData } from '../paths/pathOps';
import { peekSurface } from '../raster/surfaces';
import { drawLayerMarkup, hasDrawAnim } from '../animation/drawAnim';
import { syncAnimated } from '../animation/keyframes';

export const paintServerId = (objectId: string, role: 'fill' | 'stroke') => `ps-${role}-${objectId}`;

export function paintRef(p: Paint, objectId: string, role: 'fill' | 'stroke'): { value: string; opacity?: number } {
  switch (p.kind) {
    case 'none':
      return { value: 'none' };
    case 'solid':
      return { value: p.color, opacity: p.opacity };
    case 'linear':
    case 'radial':
      return { value: `url(#${paintServerId(objectId, role)})` };
    case 'pattern':
      return { value: '#cccccc' }; // pattern fills arrive in Phase 3
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function gradientMarkup(p: Paint, id: string): string {
  if (p.kind !== 'linear' && p.kind !== 'radial') return '';
  const stops = p.stops.map((s) => `<stop offset="${s.offset}" stop-color="${s.color}" stop-opacity="${s.opacity}"/>`).join('');
  if (p.kind === 'linear') return `<linearGradient id="${id}" x1="${p.x1}" y1="${p.y1}" x2="${p.x2}" y2="${p.y2}">${stops}</linearGradient>`;
  return `<radialGradient id="${id}" cx="${p.cx}" cy="${p.cy}" r="${p.r}">${stops}</radialGradient>`;
}

export function objectMarkup(o: PathObject, extraAttrs = ''): string {
  const fill = paintRef(o.fill, o.id, 'fill');
  const stroke = paintRef(o.stroke.paint, o.id, 'stroke');
  const defs = gradientMarkup(o.fill, paintServerId(o.id, 'fill')) + gradientMarkup(o.stroke.paint, paintServerId(o.id, 'stroke'));
  const attrs = [
    `d="${toSvgPathData(o.geometry)}"`,
    `transform="${toSvgMatrix(fromTransform(o.transform))}"`,
    `fill="${fill.value}"`,
    fill.opacity !== undefined ? `fill-opacity="${fill.opacity}"` : '',
    `fill-rule="${o.fillRule}"`,
    `stroke="${stroke.value}"`,
    stroke.opacity !== undefined ? `stroke-opacity="${stroke.opacity}"` : '',
    `stroke-width="${o.stroke.width}"`,
    `stroke-linecap="${o.stroke.cap}"`,
    `stroke-linejoin="${o.stroke.join}"`,
    o.stroke.dash ? `stroke-dasharray="${o.stroke.dash.join(' ')}"` : '',
    o.opacity < 1 ? `opacity="${o.opacity}"` : '',
    extraAttrs,
  ]
    .filter(Boolean)
    .join(' ');
  return `${defs ? `<defs>${defs}</defs>` : ''}<path id="${esc(o.id)}" data-name="${esc(o.name)}" ${attrs}/>`;
}

/** Standalone SVG of the whole document — vector objects stay vector. */
export interface SvgOptions {
  transparent?: boolean;
  width?: number;
  height?: number;
  /** Only render these layers. */
  layerIds?: Set<string>;
  /** Embed raster layers as PNG images (SVG export). */
  embedRaster?: boolean;
  /** Render keyframed shapes and draw & colour animations as they look at this time (seconds). */
  time?: number;
}

export function documentToSvg(doc: ProjectDocument, opts: SvgOptions = {}): string {
  if (opts.time !== undefined) doc = syncAnimated(doc, opts.time);
  const { width, height, background } = doc.canvas;
  const transparent = opts.transparent ?? doc.canvas.transparent;
  const outW = opts.width ?? width;
  const outH = opts.height ?? height;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="0 0 ${width} ${height}">`);
  parts.push(`<title>${esc(doc.name)}</title>`);
  if (!transparent) parts.push(`<rect width="${width}" height="${height}" fill="${background}"/>`);
  for (const lid of doc.layerOrder) {
    const l = doc.layers[lid];
    if (!l || !l.visible || (opts.layerIds && !opts.layerIds.has(lid))) continue;
    if (l.type === 'raster' || l.type === 'reference' || l.type === 'mask') {
      const c = opts.embedRaster ? peekSurface(lid) : null;
      if (c) parts.push(`<image id="${esc(l.id)}" data-name="${esc(l.name)}" width="${width}" height="${height}"${l.opacity < 1 ? ` opacity="${l.opacity}"` : ''} href="${c.toDataURL('image/png')}"/>`);
      continue;
    }
    if (l.type !== 'vector') continue;
    parts.push(`<g id="${esc(l.id)}" data-name="${esc(l.name)}"${l.opacity < 1 ? ` opacity="${l.opacity}"` : ''}>`);
    if (opts.time !== undefined && hasDrawAnim(l)) parts.push(drawLayerMarkup(doc, l, opts.time, objectMarkup));
    else
      for (const oid of l.objectIds) {
        const o = doc.objects[oid];
        if (o && o.visible) parts.push(objectMarkup(o));
      }
    parts.push('</g>');
  }
  parts.push('</svg>');
  return parts.join('');
}
