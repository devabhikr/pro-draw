/**
 * Real brush (p5.brush): hand-made looking lines (pencil, charcoal, marker,
 * pen) and colours (watercolour, pencil shading) for the draw & colour
 * animation. It is a separate option (theme.realBrush); when it is off,
 * nothing here is used and the animation looks exactly as before.
 *
 * The brush art is painted once per shape by the real brush service (WebGL,
 * see services/realBrush.ts) and kept here. The animation then shows that
 * picture instead of the plain line or colour, revealed the same way (along
 * the line, or under the brush path). A shape without art yet is drawn the
 * normal way, so nothing ever goes missing.
 *
 * Markup uses short tokens (`rbart:N`) for the pictures; resolveArt swaps them
 * for blob URLs (live view) or data URLs (export and video).
 */
import type { DrawAnimation, Layer, PathObject, ProjectDocument, RealBrushSettings, Vec2 } from '@/types/document';
import { colorOfPaint } from '@/stores/toolStore';
import { fromTransform } from '../math/matrix';
import { inkColour, themeOf } from '../theme/theme';

export type RealLines = RealBrushSettings['lines'];
export type RealColours = RealBrushSettings['colours'];

export const DEFAULT_REAL_BRUSH: RealBrushSettings = { on: false, lines: 'pencil', colours: 'watercolour' };

/** The real brush settings when it is switched on, else null. */
export function realBrushOf(doc: Pick<ProjectDocument, 'theme'>): RealBrushSettings | null {
  const r = themeOf(doc).realBrush;
  return r && r.on ? { ...DEFAULT_REAL_BRUSH, ...r } : null;
}

/** A painted picture of one shape's line or colour, in document coordinates. */
export interface RealArt {
  x: number;
  y: number;
  w: number;
  h: number;
  data: string;
  blob: string;
}

/** What to paint for one shape (made by the engine, painted by the service). */
export interface ArtJob {
  key: string;
  kind: 'line' | 'colour';
  style: string;
  colour: string;
  /** Line width in document px. */
  width: number;
  /** World-space rings (outline first, then holes). */
  rings: Vec2[][];
  closed: boolean;
  fillRule: 'nonzero' | 'evenodd';
  seed: number;
}

const arts = new Map<string, RealArt>();
const tokenOf = new Map<string, number>();
const keyOfToken: string[] = [];
let version = 0;

/** Changes every time new art is added, so cached frames are made again. */
export const artVersion = () => version;

export function getArt(key: string): RealArt | undefined {
  return arts.get(key);
}

export function setArt(key: string, art: RealArt) {
  const old = arts.get(key);
  if (old?.blob && old.blob !== art.blob) URL.revokeObjectURL(old.blob);
  arts.set(key, art);
  version++;
}

const tokenFor = (key: string) => {
  let n = tokenOf.get(key);
  if (n === undefined) {
    n = keyOfToken.length;
    keyOfToken.push(key);
    tokenOf.set(key, n);
  }
  return `rbart:${n}`;
};

/** Swaps the art tokens in markup for blob URLs (live view) or data URLs (export, video). */
export function resolveArt(markup: string, mode: 'blob' | 'data'): string {
  if (!markup.includes('rbart:')) return markup;
  return markup.replace(/rbart:(\d+)/g, (m, n) => {
    const a = arts.get(keyOfToken[+n]);
    return a ? (mode === 'blob' ? a.blob : a.data) : m;
  });
}

const pictureKeys = new Map<string, string>();

/**
 * Token for a whole picture (Colour from picture), so live frames carry a short
 * blob URL instead of the big data URL, and export gets the data URL back.
 */
export function pictureToken(src: string): string {
  let key = pictureKeys.get(src);
  if (!key) {
    key = `P|${pictureKeys.size}`;
    pictureKeys.set(src, key);
    let blob = src;
    try {
      const m = /^data:([^;,]+)(;base64)?,(.*)$/s.exec(src);
      if (m && typeof URL !== 'undefined' && URL.createObjectURL) {
        const raw = m[2] ? atob(m[3]) : decodeURIComponent(m[3]);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        blob = URL.createObjectURL(new Blob([bytes], { type: m[1] }));
      }
    } catch {
      blob = src;
    }
    arts.set(key, { x: 0, y: 0, w: 0, h: 0, data: src, blob });
  }
  return tokenFor(key);
}

/** `<image>` markup of a shape's art. */
export function artImage(key: string, extra = ''): string | null {
  const a = arts.get(key);
  if (!a) return null;
  return `<image href="${tokenFor(key)}" x="${a.x.toFixed(2)}" y="${a.y.toFixed(2)}" width="${a.w.toFixed(2)}" height="${a.h.toFixed(2)}" preserveAspectRatio="none"${extra}/>`;
}

// ---------------------------------------------------------------- keys

const shapeHash = new WeakMap<PathObject, string>();

function hashString(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 2246822507);
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

/** A short hash of the shape's outline and place (cached per shape). */
function geoHash(o: PathObject): string {
  let h = shapeHash.get(o);
  if (!h) {
    h = hashString(JSON.stringify([o.geometry, o.transform, o.fillRule]));
    shapeHash.set(o, h);
  }
  return h;
}

const seedOf = (id: string) => {
  let h = 7;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 100000;
};

/** Line colour and width of a shape in the animation (its own line, or the layer's drawing line). */
export function lineLook(doc: ProjectDocument, a: DrawAnimation, o: PathObject): { colour: string; width: number } {
  const own = o.stroke.paint.kind !== 'none' && o.stroke.width > 0;
  if (own) {
    const m = fromTransform(o.transform);
    const s = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    return { colour: o.stroke.paint.kind === 'solid' ? inkColour(doc, o.stroke.paint.color) : '#000000', width: o.stroke.width * s };
  }
  return { colour: inkColour(doc, a.lineColor), width: a.lineWidth };
}

/** Key of a shape's real-brush line, or null when lines use the normal pen. */
export function lineKey(doc: ProjectDocument, a: DrawAnimation, o: PathObject): string | null {
  const r = realBrushOf(doc);
  if (!r || r.lines === 'off') return null;
  const { colour, width } = lineLook(doc, a, o);
  // No line at all (a colours-only layer with line width 0): nothing to paint.
  if (width <= 0.05) return null;
  return `L|${r.lines}|${colour}|${width.toFixed(2)}|${o.id}|${geoHash(o)}`;
}

/** Only plain one-colour fills get real colours; gradients, patterns and pictures stay as they are. */
export const realFillable = (o: PathObject) => o.fill.kind === 'solid';

/** Key of a shape's real-brush colour, or null when it is coloured the normal way. */
export function colourKey(doc: ProjectDocument, o: PathObject): string | null {
  const r = realBrushOf(doc);
  if (!r || r.colours === 'off' || !realFillable(o)) return null;
  return `C|${r.colours}|${colorOfPaint(o.fill, '#888888')}|${o.id}|${geoHash(o)}`;
}

/** Everything the animation of these layers needs painted that is not painted yet. */
export function missingArt(doc: ProjectDocument, layers: (Layer & { drawAnim: DrawAnimation })[], rings: (o: PathObject) => { pts: Vec2[] }[]): ArtJob[] {
  const r = realBrushOf(doc);
  if (!r) return [];
  const jobs: ArtJob[] = [];
  const seen = new Set<string>();
  for (const layer of layers) {
    const a = layer.drawAnim;
    for (const id of layer.objectIds) {
      const o = doc.objects[id];
      if (!o || !o.visible) continue;
      const rs = () => rings(o).map((x) => x.pts).filter((p) => p.length > 1);
      const lk = a.colourOnly ? null : lineKey(doc, a, o);
      if (lk && !arts.has(lk) && !seen.has(lk)) {
        seen.add(lk);
        const look = lineLook(doc, a, o);
        jobs.push({ key: lk, kind: 'line', style: r.lines, colour: look.colour, width: look.width, rings: rs(), closed: o.geometry.closed, fillRule: o.fillRule, seed: seedOf(o.id) });
      }
      const ck = o.fill.kind === 'none' ? null : colourKey(doc, o);
      if (ck && !arts.has(ck) && !seen.has(ck)) {
        seen.add(ck);
        jobs.push({ key: ck, kind: 'colour', style: r.colours, colour: colorOfPaint(o.fill, '#888888'), width: 0, rings: rs(), closed: true, fillRule: o.fillRule, seed: seedOf(o.id) + 17 });
      }
    }
  }
  return jobs;
}
