/** Paint → SVG conversions shared by the live renderer and the SVG exporter. */
import { layerAlpha, layerShown } from '../document/groups';
import type { Paint, PathObject, PatternName, ProjectDocument } from '@/types/document';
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
      return { value: `url(#${paintServerId(objectId, role)})` };
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Tile artwork (20×20 units) for each pattern, drawn in `c` over the background. */
const PATTERN_TILES: Record<PatternName, (c: string) => string> = {
  dots: (c) => `<circle cx="10" cy="10" r="4.5" fill="${c}"/>`,
  stripes: (c) => `<rect x="0" y="0" width="10" height="20" fill="${c}"/>`,
  checks: (c) => `<rect width="10" height="10" fill="${c}"/><rect x="10" y="10" width="10" height="10" fill="${c}"/>`,
  grid: (c) => `<path d="M0 0.75H20M0.75 0V20" stroke="${c}" stroke-width="1.5" fill="none"/>`,
  zigzag: (c) => `<path d="M-1 14L5 6L10 14L15 6L21 14" stroke="${c}" stroke-width="2.6" fill="none" stroke-linejoin="round"/>`,
  stars: (c) => `<path d="M10 3.5l1.9 4.1 4.4.5-3.3 3 .9 4.4-3.9-2.2-3.9 2.2.9-4.4-3.3-3 4.4-.5z" fill="${c}"/>`,
  hearts: (c) => `<path d="M10 15.5C4.5 11.5 4 8.5 5.6 6.6c1.5-1.7 3.5-1.2 4.4.6.9-1.8 2.9-2.3 4.4-.6 1.6 1.9 1.1 4.9-4.4 8.9z" fill="${c}"/>`,
  waves: (c) => `<path d="M0 10c2.5-4 7.5-4 10 0s7.5 4 10 0" stroke="${c}" stroke-width="2.4" fill="none"/>`,
};

export const PATTERN_NAMES = Object.keys(PATTERN_TILES) as PatternName[];

/** SVG paint server (gradient or pattern) for a paint, or '' for plain colours. */
export function gradientMarkup(p: Paint, id: string): string {
  if (p.kind === 'pattern') {
    const size = 20 * Math.max(0.05, p.scale);
    const tile = (PATTERN_TILES[p.pattern] ?? PATTERN_TILES.dots)(p.color);
    return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${size}" height="${size}" patternTransform="rotate(${p.rotation})"><g transform="scale(${size / 20})"><rect width="20" height="20" fill="${p.background}"/>${tile}</g></pattern>`;
  }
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
    if (!l || !layerShown(doc, l) || (opts.layerIds && !opts.layerIds.has(lid))) continue;
    const alpha = layerAlpha(doc, l);
    if (l.type === 'raster' || l.type === 'reference' || l.type === 'mask') {
      const c = opts.embedRaster ? peekSurface(lid) : null;
      if (c) parts.push(`<image id="${esc(l.id)}" data-name="${esc(l.name)}" width="${width}" height="${height}"${alpha < 1 ? ` opacity="${alpha}"` : ''} href="${c.toDataURL('image/png')}"/>`);
      continue;
    }
    if (l.type !== 'vector') continue;
    parts.push(`<g id="${esc(l.id)}" data-name="${esc(l.name)}"${alpha < 1 ? ` opacity="${alpha}"` : ''}>`);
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
