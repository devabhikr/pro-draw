/** Paint → SVG conversions shared by the live renderer and the SVG exporter. */
import { layerAlpha, layerShown } from '../document/groups';
import type { Paint, PathObject, PatternName, ProjectDocument, ShinyName, TextureName } from '@/types/document';
import { fromTransform, toSvgMatrix } from '../math/matrix';
import { geometryBounds, toSvgPathData } from '../paths/pathOps';
import type { Rect } from '../bezier/cubic';
import { peekSurface } from '../raster/surfaces';
import { drawAnimTotal, drawLayerMarkup, drawToolsMarkup, hasDrawAnim } from '../animation/drawAnim';
import { isShiny, isShinyPaint, SHINY, shinyMarkup } from './shinyTextures';
import { resolveArt } from '../animation/realBrushArt';
import { syncAnimated } from '../animation/keyframes';
import { finishMarkup } from '../theme/fun';
import { loopMix } from '../theme/loop';
import { stickerAt, stickerMarkup } from '../theme/stickers';
import { boardColour, chalkObject, changesInk, neonOn, neonWrap, themeBackMarkup, themeFrontMarkup } from '../theme/theme';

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
    case 'texture':
    case 'image':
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

/**
 * Natural-media textures: SVG noise (feTurbulence) turned into dark and light
 * grain over the colour. Each entry: noise frequency (x y), octaves, noise type,
 * and how strongly the grain darkens / lightens.
 */
const TEXTURES: Record<TextureName, { label: string; freq: string; octaves: number; type: 'fractalNoise' | 'turbulence'; dark: number; light: number; tile: number }> = {
  paper: { label: 'Paper', freq: '0.9', octaves: 3, type: 'fractalNoise', dark: 0.5, light: 0.35, tile: 160 },
  crayon: { label: 'Crayon', freq: '0.95 0.09', octaves: 2, type: 'fractalNoise', dark: 0.3, light: 1.1, tile: 160 },
  canvas: { label: 'Canvas', freq: '0.45', octaves: 2, type: 'fractalNoise', dark: 0.6, light: 0.3, tile: 120 },
  watercolor: { label: 'Watercolour', freq: '0.018', octaves: 4, type: 'fractalNoise', dark: 0.32, light: 0.6, tile: 400 },
  chalk: { label: 'Chalk', freq: '0.7', octaves: 2, type: 'turbulence', dark: 0.1, light: 1.4, tile: 160 },
  // Fine grain plus sparkles (see glitterMarkup).
  glitter: { label: 'Glitter', freq: '1.1', octaves: 1, type: 'fractalNoise', dark: 0.55, light: 0.45, tile: 120 },
};
export const TEXTURE_NAMES = Object.keys(TEXTURES) as TextureName[];
export const textureLabel = (t: TextureName | ShinyName) => (isShiny(t) ? SHINY[t].label : (TEXTURES[t]?.label ?? t));

/** Fills that are fitted to the shape need its box (see gradientMarkup). */
export const needsBox = (p: Paint) => p.kind === 'image' || isShinyPaint(p);

/** Lighter version of a #rrggbb colour (t = 0 → same, 1 → white). */
function lighten(hex: string, t: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#ffffff';
  const n = parseInt(m[1], 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.round(v + (255 - v) * t));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Glitter sparkles for one tile: many tiny bright dots (white and a light tint of
 * the colour) and a few four-point twinkles. Fixed random seed, so every frame
 * and every export looks the same.
 */
function glitterMarkup(color: string, size: number, k: number): string {
  let h = 0x2f6b9d;
  const rnd = () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
  const u = size / 120;
  const tint = lighten(color, 0.55);
  const f = (n: number) => +n.toFixed(2);
  const out: string[] = [];
  const dots = Math.round(90 * Math.min(1.5, k));
  for (let i = 0; i < dots; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = (0.35 + rnd() * rnd() * 1.4) * u;
    const white = rnd() < 0.45;
    out.push(`<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${white ? '#ffffff' : tint}" fill-opacity="${f(0.45 + rnd() * 0.55)}"/>`);
  }
  for (let i = 0; i < Math.round(4 * Math.min(1.5, k)); i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const r = (2 + rnd() * 2.5) * u;
    const w = r * 0.18;
    out.push(`<path d="M${f(x)} ${f(y - r)}L${f(x + w)} ${f(y - w)}L${f(x + r)} ${f(y)}L${f(x + w)} ${f(y + w)}L${f(x)} ${f(y + r)}L${f(x - w)} ${f(y + w)}L${f(x - r)} ${f(y)}L${f(x - w)} ${f(y - w)}Z" fill="#ffffff" fill-opacity="0.9"/>`);
  }
  return out.join('');
}

function textureMarkup(p: Extract<Paint, { kind: 'texture' }>, id: string): string {
  const t = TEXTURES[p.texture as TextureName] ?? TEXTURES.paper;
  const size = +(t.tile * Math.max(0.1, p.scale)).toFixed(2);
  const k = Math.max(0, Math.min(2, p.strength));
  // Grain: noise → alpha, painted black (dark specks) and white (light specks) over the colour.
  const layer = (name: string, rgb: [number, number, number], a: number, invert: boolean) =>
    `<filter id="${id}-${name}" x="0" y="0" width="${size}" height="${size}" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">` +
    `<feTurbulence type="${t.type}" baseFrequency="${t.freq}" numOctaves="${t.octaves}" seed="${name === 'd' ? 3 : 7}" stitchTiles="stitch"/>` +
    `<feColorMatrix type="matrix" values="0 0 0 0 ${rgb[0]}  0 0 0 0 ${rgb[1]}  0 0 0 0 ${rgb[2]}  ${invert ? -2.6 * a : 2.6 * a} 0 0 0 ${invert ? 1.3 * a - 0.1 : -1.1 * a}"/>` +
    `</filter><rect width="${size}" height="${size}" filter="url(#${id}-${name})"/>`;
  return (
    `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${size}" height="${size}"><rect width="${size}" height="${size}" fill="${p.color}"/>` +
    (t.dark * k > 0 ? layer('d', [0, 0, 0], t.dark * k * 0.5, false) : '') +
    (t.light * k > 0 ? layer('l', [1, 1, 1], t.light * k * 0.5, true) : '') +
    // Canvas: a fine woven grid under the grain.
    (p.texture === 'canvas' ? `<path d="${Array.from({ length: Math.ceil(size / 4) }, (_, i) => `M0 ${i * 4 + 1}H${size}M${i * 4 + 1} 0V${size}`).join('')}" stroke="#000" stroke-opacity="${(0.09 * k).toFixed(3)}" stroke-width="1.4"/>` : '') +
    (p.texture === 'glitter' && k > 0 ? glitterMarkup(p.color, size, k) : '') +
    `</pattern>`
  );
}

function imageMarkup(p: Extract<Paint, { kind: 'image' }>, id: string, b: Rect | undefined): string {
  const href = p.src.replace(/"/g, '%22');
  if (p.fit === 'tile' || !b) {
    const size = +(200 * Math.max(0.05, p.scale)).toFixed(2);
    return `<pattern id="${id}" patternUnits="userSpaceOnUse" width="${size}" height="${size}"><image href="${href}" width="${size}" height="${size}" preserveAspectRatio="xMidYMid slice"/></pattern>`;
  }
  // Cover / contain the shape's own box (local coordinates), zoomed around its centre.
  const s = Math.max(0.05, p.scale);
  const w = (b.maxX - b.minX) * s;
  const h = (b.maxY - b.minY) * s;
  const x = (b.minX + b.maxX) / 2 - w / 2;
  const y = (b.minY + b.maxY) / 2 - h / 2;
  const f = (n: number) => +n.toFixed(2);
  return `<pattern id="${id}" patternUnits="userSpaceOnUse" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}"><image href="${href}" width="${f(w)}" height="${f(h)}" preserveAspectRatio="xMidYMid ${p.fit === 'cover' ? 'slice' : 'meet'}"/></pattern>`;
}

/** SVG paint server (gradient, pattern, texture or image) for a paint, or '' for plain colours. `bounds` = the shape's local box (picture fills and shiny textures). */
export function gradientMarkup(p: Paint, id: string, bounds?: Rect): string {
  if (p.kind === 'texture') return isShiny(p.texture) ? shinyMarkup(p, id, bounds) : textureMarkup(p, id);
  if (p.kind === 'image') return imageMarkup(p, id, bounds);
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
  // A sticker shows its picture (still) instead of its box.
  if (o.sticker) return stickerMarkup(o, toSvgMatrix(fromTransform(o.transform)), undefined, 0);
  const fill = paintRef(o.fill, o.id, 'fill');
  const stroke = paintRef(o.stroke.paint, o.id, 'stroke');
  const b = needsBox(o.fill) || needsBox(o.stroke.paint) ? geometryBounds(o.geometry) : undefined;
  const defs = gradientMarkup(o.fill, paintServerId(o.id, 'fill'), b) + gradientMarkup(o.stroke.paint, paintServerId(o.id, 'stroke'), b);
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

/** objectMarkup for this document: on a chalkboard, dark lines are drawn in chalk. */
export function markupFor(doc: Pick<ProjectDocument, 'theme'>): (o: PathObject, extraAttrs?: string) => string {
  return changesInk(doc) ? (o, extra) => objectMarkup(chalkObject(doc, o), extra) : objectMarkup;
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
  /** Video theme: draw the board behind (default: when not transparent) and the frame on top (before the pens and hands). */
  themeBack?: boolean;
  themeFront?: boolean;
  /** Fun end show (confetti, stars, text) over everything, when `time` is set (default true). */
  fun?: boolean;
  /** Pens, brushes, hands and the colour box, when `time` is set (default true). */
  tools?: boolean;
}

export function documentToSvg(doc: ProjectDocument, opts: SvgOptions = {}): string {
  const original = doc;
  if (opts.time !== undefined) doc = syncAnimated(doc, opts.time);
  const { width, height, background } = doc.canvas;
  const transparent = opts.transparent ?? doc.canvas.transparent;
  const outW = opts.width ?? width;
  const outH = opts.height ?? height;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="0 0 ${width} ${height}">`);
  parts.push(`<title>${esc(doc.name)}</title>`);
  const om = markupFor(doc);
  let pictureDone: number | undefined;
  if (!transparent) parts.push(`<rect width="${width}" height="${height}" fill="${boardColour(doc) ?? background}"/>`);
  if (opts.themeBack ?? !transparent) parts.push(themeBackMarkup(doc));
  for (const lid of doc.layerOrder) {
    const l = doc.layers[lid];
    if (!l || l.guide || !layerShown(doc, l) || (opts.layerIds && !opts.layerIds.has(lid))) continue;
    const alpha = layerAlpha(doc, l);
    if (l.type === 'raster' || l.type === 'reference' || l.type === 'mask') {
      const c = opts.embedRaster ? peekSurface(lid) : null;
      if (c) parts.push(`<image id="${esc(l.id)}" data-name="${esc(l.name)}" width="${width}" height="${height}"${alpha < 1 ? ` opacity="${alpha}"` : ''} href="${c.toDataURL('image/png')}"/>`);
      continue;
    }
    if (l.type !== 'vector') continue;
    parts.push(`<g id="${esc(l.id)}" data-name="${esc(l.name)}"${alpha < 1 ? ` opacity="${alpha}"` : ''}>`);
    const inner: string[] = [];
    if (opts.time !== undefined && hasDrawAnim(l)) inner.push(drawLayerMarkup(doc, l, opts.time, om, false));
    else
      for (const oid of l.objectIds) {
        const o = doc.objects[oid];
        if (!o || !o.visible) continue;
        // Stickers move with the time, and show up when the picture is done (or when set).
        if (o.sticker && opts.time !== undefined) inner.push(stickerAt(doc, o, opts.time, (pictureDone ??= drawAnimTotal(doc))));
        else inner.push(om(o));
      }
    // Neon: the whole layer glows.
    parts.push(neonOn(doc) ? neonWrap(doc, inner.join('')) : inner.join(''));
    parts.push('</g>');
  }
  if (opts.themeFront ?? !transparent) parts.push(themeFrontMarkup(doc));
  // Pens, brushes and hands go above every layer.
  if (opts.time !== undefined && (opts.tools ?? true)) parts.push(drawToolsMarkup(doc, opts.time, om, (l) => layerShown(doc, l) && (!opts.layerIds || opts.layerIds.has(l.id))));
  if (opts.time !== undefined && (opts.fun ?? true)) parts.push(finishMarkup(doc, opts.time));
  // Loop ending: the start of the video fades in over the end.
  const mix = opts.time !== undefined && !opts.layerIds && !transparent ? loopMix(doc, opts.time) : 0;
  if (mix > 0) parts.push(`<g data-loop="" opacity="${mix.toFixed(3)}">${documentToSvg(original, { ...opts, width: undefined, height: undefined, time: 0 }).replace(/^<svg[^>]*>/, '').replace(/<\/svg>$/, '')}</g>`);
  parts.push('</svg>');
  // Real brush pictures go in as data URLs, so the SVG works on its own (export, video).
  return resolveArt(parts.join(''), 'data');
}
