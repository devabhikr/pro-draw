/**
 * Auto draw & colour animation.
 *
 * For a vector layer with `layer.drawAnim`, every shape's outline draws itself
 * along its path, then the shape is coloured in (a left-to-right wipe or a
 * fade). Outlines can all be drawn first ("outlines-first", like a colouring
 * book) or each shape can be drawn and coloured in turn ("shape-by-shape").
 *
 * The same frame markup is used by the live view and by export (documentToSvg
 * with a time), so what you preview is exactly what gets rendered to video.
 * Nothing here changes the document; shapes stay fully editable.
 */
import { colorOfPaint } from '@/stores/toolStore';
import { layerShown } from '../document/groups';
import type { DrawAnimation, DrawOrderPreset, Id, Layer, PathObject, ProjectDocument, ShapeMove, Vec2 } from '@/types/document';
import { applyToPoint, fromTransform, toSvgMatrix } from '../math/matrix';
import { flatten, length as cubicLength } from '../bezier/cubic';
import { geometryBounds, segments, toSvgPathData } from '../paths/pathOps';
import { worldBounds } from '../selection/geometry';
import { jokeKey, PEN_START, penKey, sayLength, talkOn, voiceLength, VOICE_FAST, VOICE_PAD, VOICE_SLOW } from '../story/story';
import { bounceScale, dipTime, glitterFx, glitterOn, isGlitter, pickFx, splashMarkup } from '../theme/fun';
import { magicPickMarkup, magicPickOn } from '../theme/magic';
import { badgeMarkup, COUNT_MAX, COUNT_PAUSE, COUNT_STAY, countOn } from '../theme/count';
import { SILLY_GO, SILLY_MAX, SILLY_OOPS, SILLY_WIPE, sillyLen, sillyOn, sillyPaint, sillyPhase } from '../theme/silly';
import { SHAPE_HOLD, shapeKind, shapeLabelMarkup, shapesOn, type ShapeKind } from '../theme/shapes';
import { guessPictureOn, PAUSE_AT, picturePauseLen } from '../theme/picture';
import { LEARN_HOLD, learnLang, learnOn, nameMarkup } from '../theme/learn';
import { outlinesFromStart, waitDash } from '../theme/style';
import { dotNumbersOn, dotPlan, dotsMarkup } from '../theme/dotNumbers';
import { glowMarkup, guessLen, guessOn, guessPicked, guessWords, guessWait, askMarkup, rightMarkup, WRONG_DIP, WRONG_LEN, WRONG_REACH, wrongMarkup } from '../theme/guess';
import { artImage, artVersion, colourKey, lineKey } from './realBrushArt';
import { colourPictureOf, pictureDefs, pictureFill } from './colourPicture';
import { mirrorOrder, mirrorTwins } from './mirror';
import { activeMoves, type ActiveMove, MOVE_LEN, movedBy, moveOf } from './shapeMoves';
import { talkMove } from '../story/talk';
import { ownHandMarkup, ownHandOf } from '../theme/ownHand';
import { colourLookOf, crayonDefs, lookOverlay } from '../theme/colourLook';
import { boardColour, neonOn, colourBoxFor, COLOUR_MARKER_BODY, COLOUR_PENCIL_BODY, CRAYON_BODY, inkColour, themeOf } from '../theme/theme';

export const DEFAULT_DRAW_ANIM: DrawAnimation = {
  order: [],
  orderPreset: 'smart',
  sequence: 'outlines-first',
  startAt: 0.5,
  drawSpeed: 600,
  minDraw: 0.4,
  maxDraw: 4,
  fillDuration: 0.8,
  gap: 0.15,
  fillStyle: 'brush',
  palette: true,
  pickDuration: 0.7,
  lineColor: '#1d1d24',
  lineWidth: 4,
  keepLines: true,
  pencil: true,
  overrides: {},
};

export const hasDrawAnim = (l: Layer | undefined): l is Layer & { drawAnim: DrawAnimation } => !!l && l.type === 'vector' && !!l.drawAnim;

// ---------------------------------------------------------------- geometry helpers

export interface Ring {
  d: string;
  /** World-space polyline and cumulative lengths (for the pencil position). */
  pts: Vec2[];
  cum: number[];
  length: number;
}

const ringCache = new WeakMap<PathObject, Ring[]>();

/** Outline rings of a shape (main outline, then holes) with world-space lengths. */
export function objectRings(o: PathObject): Ring[] {
  let rings = ringCache.get(o);
  if (rings) return rings;
  const m = fromTransform(o.transform);
  const geoms = [o.geometry.anchors.length ? { anchors: o.geometry.anchors, closed: o.geometry.closed } : null, ...(o.geometry.holes ?? []).map((anchors) => ({ anchors, closed: true }))].filter(Boolean) as { anchors: PathObject['geometry']['anchors']; closed: boolean }[];
  rings = geoms.map((g) => {
    const pts: Vec2[] = [];
    for (const seg of segments(g)) {
      const flat = flatten(seg, 1);
      for (let i = pts.length ? 1 : 0; i < flat.length; i++) pts.push(applyToPoint(m, flat[i]));
    }
    if (pts.length === 0 && g.anchors.length) pts.push(applyToPoint(m, g.anchors[0]));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    return { d: toSvgPathData(g), pts, cum, length: cum[cum.length - 1] ?? 0 };
  });
  ringCache.set(o, rings);
  return rings;
}

/** Total outline length in document px (approximate). */
export function outlineLength(o: PathObject): number {
  const m = fromTransform(o.transform);
  const s = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
  let l = 0;
  for (const seg of segments(o.geometry)) l += cubicLength(seg, 12);
  for (const h of o.geometry.holes ?? []) for (const seg of segments({ anchors: h, closed: true })) l += cubicLength(seg, 12);
  return l * s;
}

export function pointAlong(r: Ring, f: number): Vec2 {
  const target = Math.max(0, Math.min(1, f)) * r.length;
  let i = 1;
  while (i < r.cum.length - 1 && r.cum[i] < target) i++;
  const a = r.pts[i - 1] ?? r.pts[0];
  const b = r.pts[i] ?? a;
  const seg = r.cum[i] - r.cum[i - 1] || 1;
  const t = Math.max(0, Math.min(1, (target - r.cum[i - 1]) / seg));
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

// ---------------------------------------------------------------- ordering & schedule

/** Objects of the layer in drawing order (visible ones only). */
export function drawOrder(doc: ProjectDocument, layer: Layer & { drawAnim: DrawAnimation }): Id[] {
  const ids = layer.objectIds.filter((id) => doc.objects[id]?.visible);
  const set = new Set(ids);
  const listed = layer.drawAnim.order.filter((id) => set.has(id));
  const listedSet = new Set(listed);
  const order = [...listed, ...ids.filter((id) => !listedSet.has(id))];
  return mirrorOn(doc) ? mirrorOrder(order, twinsOf(doc, layer)) : order;
}

/** "Matching sides one after another" (Theme → mirror): each part's twin on the other side comes right after it. */
export const mirrorOn = (doc: Pick<ProjectDocument, 'theme'>) => !!doc.theme?.mirror;

const twinCache = new WeakMap<Layer, { objects: ProjectDocument['objects']; twins: Map<Id, Id> }>();

/** Matching left/right parts of a layer (same colour, same size, mirrored place). */
export function twinsOf(doc: ProjectDocument, layer: Layer): Map<Id, Id> {
  const c = twinCache.get(layer);
  if (c && c.objects === doc.objects) return c.twins;
  const items = layer.objectIds
    .map((id) => doc.objects[id])
    .filter((o): o is PathObject => !!o && o.visible && o.kind === 'path' && !o.sticker)
    .map((o) => ({ id: o.id, b: worldBounds(o), colour: o.fill.kind !== 'none' ? colorOfPaint(o.fill, '#888888') : colorOfPaint(o.stroke.paint, '#1d1d24') }));
  const twins = mirrorTwins(items);
  twinCache.set(layer, { objects: doc.objects, twins });
  return twins;
}

/**
 * "Smart" order, the way a person draws a picture: the biggest outline first,
 * then the parts inside it (each part's own details right after it), then the
 * next big part. Parts at the same level go top to bottom, then left to right.
 * A shape belongs inside the smallest bigger shape whose box contains its box.
 */
export function smartOrder(items: { id: Id; b: { minX: number; minY: number; maxX: number; maxY: number }; area: number }[]): Id[] {
  const byArea = items.slice().sort((a, b) => b.area - a.area);
  const children = new Map<Id | null, typeof items>();
  byArea.forEach((it, i) => {
    const w = it.b.maxX - it.b.minX;
    const h = it.b.maxY - it.b.minY;
    const tol = Math.max(2, 0.08 * Math.max(w, h));
    let parent: Id | null = null;
    // Smallest bigger shape whose box holds this one (scan from just-bigger upwards).
    for (let j = i - 1; j >= 0; j--) {
      const p = byArea[j];
      if (p.area <= it.area * 1.05) continue;
      if (p.b.minX - tol <= it.b.minX && p.b.minY - tol <= it.b.minY && p.b.maxX + tol >= it.b.maxX && p.b.maxY + tol >= it.b.maxY) {
        parent = p.id;
        break;
      }
    }
    (children.get(parent) ?? children.set(parent, []).get(parent)!).push(it);
  });
  // Reading order within a level: rows (by top edge, grouped by a band), then left to right.
  const reading = (list: typeof items) => {
    const band = Math.max(8, Math.min(...list.map((x) => x.b.maxY - x.b.minY)) * 0.5);
    return list.slice().sort((a, b) => {
      const dy = a.b.minY - b.b.minY;
      return Math.abs(dy) > band ? dy : a.b.minX - b.b.minX || dy;
    });
  };
  const out: Id[] = [];
  const visit = (parent: Id | null) => {
    const list = children.get(parent);
    if (!list) return;
    // The biggest outline starts the picture; everything else follows in reading order.
    const ordered = parent === null ? [list[0], ...reading(list.slice(1))] : reading(list);
    for (const it of ordered) {
      out.push(it.id);
      visit(it.id);
    }
  };
  visit(null);
  return out;
}

/** Sorts object ids by an ordering preset. */
export function orderByPreset(doc: ProjectDocument, ids: Id[], preset: DrawOrderPreset): Id[] {
  if (preset === 'stack') return ids.slice();
  const info = ids.map((id) => {
    const b = worldBounds(doc.objects[id]);
    return { id, b, area: Math.max(1, (b.maxX - b.minX) * (b.maxY - b.minY)) };
  });
  if (preset === 'smart') return smartOrder(info);
  const cmp: Record<Exclude<DrawOrderPreset, 'stack' | 'smart'>, (a: (typeof info)[0], b: (typeof info)[0]) => number> = {
    'top-bottom': (a, b) => a.b.minY - b.b.minY || a.b.minX - b.b.minX,
    'left-right': (a, b) => a.b.minX - b.b.minX || a.b.minY - b.b.minY,
    'large-small': (a, b) => b.area - a.area,
    'small-large': (a, b) => a.area - b.area,
  };
  return info.sort(cmp[preset]).map((x) => x.id);
}

export interface DrawItem {
  objectId: Id;
  /** Brush travels to the palette and back (equals fillStart when there is no palette). */
  pickStart: number;
  drawStart: number;
  drawEnd: number;
  fillStart: number;
  fillEnd: number;
  /** Guessing game: seconds at the start of the pick for "what colour?" and the wrong try. */
  guess?: number;
  /** Learn colours: seconds the tool holds a new colour up while its name shows (after the dip). */
  hold?: number;
  /** Counting: this shape's number among shapes of its colour, and how many there are. */
  count?: number;
  countOf?: number;
  /** Shapes: this part is the first of its shape, named at `shapeAt`. */
  shape?: ShapeKind;
  shapeAt?: number;
  /** Wrong-colour fun: seconds of silly colouring before the real pick, and the silly colour. */
  silly?: number;
  sillyColour?: string;
  /** Seconds the silly paint takes to go on, and seconds it stays before it is wiped. */
  sillyPaint?: number;
  sillyOops?: number;
  /** Talking picture: when it says no to the wrong colour. */
  jokeSay?: { start: number; end: number };
  /** Talking picture: when the brush answers that. */
  jokeReply?: { start: number; end: number };
  /** A small black part filled in with the pen during the line step (no palette, no brush). */
  ink?: boolean;
  /** Lines layer: black parts are filled in right after this line, until `end`; `id` is the last one of `ids`. */
  inkAfter?: { end: number; id: Id; ids: Id[] };
  /** The little move the shape does when its colour is done (for MOVE_LEN seconds after fillEnd). */
  move?: ShapeMove;
  /** Talking picture: when it says this shape's line. The next step waits until it is said. */
  say?: { start: number; end: number };
  /** Talking picture: when the pen or the brush answers that line. */
  reply?: { start: number; end: number };
  /** Talking picture, first shape only: when the pen says hello, before it starts to draw. */
  intro?: { start: number; end: number };
  /** Talking picture: its eyes and mouth pop up now (just before its first line). */
  faceAt?: number;
}

/** Talking picture: short pause between a step and its line, and the time the face takes to pop up. */
const SAY_GAP = 0.2;
export const FACE_POP = 1.2;
/** A short line still gets this long, so its move can be seen to the end. */
const MIN_ACT = 2;
/** The same for an answer of the pen, and the time it takes to pop up before it says hello. */
const MIN_REPLY = 1.2;
const PEN_POP = 0.7;
/** Wrong-colour joke: it looks at the wrong colour this long before it says no. */
const JOKE_BEAT = 0.45;

export function drawDuration(o: PathObject, a: DrawAnimation): number {
  if (a.colourOnly) return 0;
  const ov = a.overrides[o.id]?.draw;
  if (ov !== undefined) return Math.max(0, ov);
  return Math.min(Math.max(a.minDraw, outlineLength(o) / Math.max(1, a.drawSpeed)), Math.max(a.minDraw, a.maxDraw));
}

/** Colour the video shows behind the picture (white when the canvas is transparent). */
export const backgroundColour = (doc: ProjectDocument) => boardColour(doc) ?? (doc.canvas.transparent ? '#ffffff' : doc.canvas.background);

const hexRgb = (c: string): [number, number, number] | null => {
  let h = c.trim().replace(/^#/, '');
  if (h.length === 3 || h.length === 4) h = [...h.slice(0, 3)].map((x) => x + x).join('');
  if (!/^[0-9a-f]{6}/i.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};

/** True when two colours look the same (small RGB distance). */
export function sameColour(a: string, b: string, tolerance = 24): boolean {
  const x = hexRgb(a);
  const y = hexRgb(b);
  if (!x || !y) return false;
  return (x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2 <= tolerance * tolerance;
}

/** A solid fill the same colour as the background: painting it would show nothing. */
export function fillMatchesBackground(o: PathObject, background: string | undefined): boolean {
  return !!background && o.fill.kind === 'solid' && sameColour(o.fill.color, background);
}

/**
 * Seconds to colour in a shape. Shapes coloured like the background (white on
 * white) take 0: they just appear, unless `colourBackgroundShapes` is on, the
 * layer colours from a picture, or the
 * shape has its own colour time.
 */
export function fillDuration(o: PathObject, a: DrawAnimation, background?: string, doc?: ProjectDocument): number {
  if (o.fill.kind === 'none') return 0;
  const ov = a.overrides[o.id]?.fill;
  if (ov !== undefined) return Math.max(0, ov);
  // With a colour picture, a white shape still uncovers its coloured part.
  if (!a.colourBackgroundShapes && !a.picture?.src && fillMatchesBackground(o, background)) return 0;
  // Brush at a steady speed: big shapes take longer, like painting by hand.
  if (a.fillSpeed && a.fillStyle === 'brush') return Math.min(20, Math.max(0.6, (doc ? scribbleIn(doc, o) : scribbleFor(o, [], a.brushSize ?? 1)).length / Math.max(20, a.fillSpeed)));
  return Math.max(0, a.fillDuration);
}

/** Darkest channel limit and size limits (share of the canvas) of a black part drawn with the lines. */
const INK_MAX = 70;
const INK_AREA = 0.015;
const INK_SIDE = 0.2;

/** A small solid black (very dark) shape: on a colour-only layer it is filled in while the lines are drawn. */
export function isInkPart(doc: ProjectDocument, o: PathObject): boolean {
  if (o.fill.kind !== 'solid' || o.sticker) return false;
  const c = hexRgb(o.fill.color);
  if (!c || Math.max(...c) > INK_MAX) return false;
  const b = worldBounds(o);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const { width: W, height: H } = doc.canvas;
  return w * h <= W * H * INK_AREA && Math.max(w, h) <= Math.min(W, H) * INK_SIDE;
}

/**
 * Black parts of the colour-only layers that wait for `lines`, each put right
 * after the line it sits on: the line whose box touches it (the smallest such
 * line, so a pupil goes with its eye, not the face), else the nearest line.
 */
function inkPlan(doc: ProjectDocument, lines: Layer & { drawAnim: DrawAnimation }, lineIds: Id[]): Map<Id, Id[]> {
  const out = new Map<Id, Id[]>();
  if (lines.drawAnim.colourOnly) return out;
  const boxes = lineIds.filter((id) => drawDuration(doc.objects[id], lines.drawAnim) > 0).map((id) => [id, worldBounds(doc.objects[id])] as const);
  if (!boxes.length) return out;
  for (const l of Object.values(doc.layers)) {
    if (!hasDrawAnim(l) || !l.drawAnim.colourOnly || l.drawAnim.startAfter !== lines.id || l.drawAnim.blackWithLines === false || !layerShown(doc, l)) continue;
    for (const id of drawOrder(doc, l)) {
      const o = doc.objects[id];
      if (!o || !isInkPart(doc, o)) continue;
      const b = worldBounds(o);
      let best: Id | null = null;
      let bestGap = Infinity;
      let bestArea = Infinity;
      for (const [lid, q] of boxes) {
        const gap = Math.hypot(Math.max(0, q.minX - b.maxX, b.minX - q.maxX), Math.max(0, q.minY - b.maxY, b.minY - q.maxY));
        const area = (q.maxX - q.minX) * (q.maxY - q.minY);
        if (gap < bestGap - 0.5 || (gap <= bestGap + 0.5 && area < bestArea)) [best, bestGap, bestArea] = [lid, gap, area];
      }
      if (best) out.set(best, [...(out.get(best) ?? []), id]);
    }
  }
  return out;
}

/** The colour layer a black part belongs to. */
function inkOwner(doc: ProjectDocument, id: Id) {
  const l = Object.values(doc.layers).find((x) => x.objectIds.includes(id));
  return hasDrawAnim(l) ? l : undefined;
}

/** Seconds the pen takes to fill in a black part (quick: it is small). */
function inkDuration(o: PathObject, lines: DrawAnimation, colours: DrawAnimation | undefined): number {
  const ov = colours?.overrides[o.id]?.fill;
  if (ov !== undefined) return Math.max(0, ov);
  return Math.min(1.5, Math.max(0.4, scribbleFor(o).length / Math.max(50, lines.drawSpeed)));
}

const scheduleCache = new WeakMap<object, { doc: ProjectDocument['objects']; layers: ProjectDocument['layers']; story: ProjectDocument['story']; theme: ProjectDocument['theme']; style: ProjectDocument['style']; bg: string; after: number; items: DrawItem[]; total: number; pause?: number; ink?: Map<Id, [number, number]>; talked?: boolean }>();

/** Schedule of the layer this one waits for (null when it waits for nothing; cycles are ignored). */
function afterOf(doc: ProjectDocument, layer: Layer & { drawAnim: DrawAnimation }, seen: Set<Id>) {
  const id = layer.drawAnim.startAfter;
  const other = id ? doc.layers[id] : undefined;
  if (!hasDrawAnim(other) || seen.has(other.id) || !layerShown(doc, other)) return null;
  seen.add(other.id);
  return scheduleOf(doc, other, seen);
}

/** Timeline placement of every shape's draw and colour phases. */
export function drawSchedule(doc: ProjectDocument, layer: Layer & { drawAnim: DrawAnimation }): { items: DrawItem[]; total: number } {
  return scheduleOf(doc, layer, new Set([layer.id]));
}

function scheduleOf(doc: ProjectDocument, layer: Layer & { drawAnim: DrawAnimation }, seen: Set<Id>): { items: DrawItem[]; total: number; pause?: number; ink?: Map<Id, [number, number]>; talked?: boolean } {
  const before = afterOf(doc, layer, seen);
  const after = before?.total ?? 0;
  const cached = scheduleCache.get(layer);
  const bg = backgroundColour(doc);
  if (cached && cached.doc === doc.objects && cached.layers === doc.layers && cached.story === doc.story && cached.theme === doc.theme && cached.style === doc.style && cached.bg === bg && cached.after === after) return cached;
  const a = layer.drawAnim;
  // Black parts the lines layer fills in with the pen are not coloured again with the brush.
  const inkFromLines = a.colourOnly ? before?.ink : undefined;
  const ids = drawOrder(doc, layer).filter((id) => !inkFromLines?.has(id));
  // "Colour only" style: the lines are there from the very start; only colouring takes time.
  const linesShown = outlinesFromStart(doc) && !a.colourOnly;
  // Lines layer: small black parts of the colour layer are filled in right after their line.
  const plan = a.colourOnly ? new Map<Id, Id[]>() : inkPlan(doc, layer, ids);
  const inkAt = new Map<Id, [number, number]>();
  const gap = Math.max(0, a.gap);
  const pick = a.palette ? Math.max(0, a.pickDuration ?? 0.7) : 0;
  let t = after + Math.max(0, a.startAt);
  const items: DrawItem[] = [];
  // A new part of the picture (not touching the shape before) gets an extra pause, like "now the roof".
  const partPause = Math.max(0, a.partPause ?? 0);
  const near = Math.max(4, doc.canvas.width * 0.006);
  const touches = (x: Id, y: Id) => {
    const p = worldBounds(doc.objects[x]);
    const q = worldBounds(doc.objects[y]);
    return p.minX - near <= q.maxX && q.minX - near <= p.maxX && p.minY - near <= q.maxY && q.minY - near <= p.maxY;
  };
  // Matching sides: a part's twin comes right after it, with no pause and (same colour) no new trip to the colours.
  const twins = mirrorOn(doc) ? twinsOf(doc, layer) : null;
  const isTwin = (prev: Id | undefined, id: Id) => !!prev && twins?.get(prev) === id;
  const pauseBefore = (prev: Id | undefined, id: Id) => (partPause > 0 && prev && !touches(prev, id) && !isTwin(prev, id) ? partPause : 0);
  // Story voice: the voice starts with its step, and the shape's speed fits the voice so both end
  // together (at most VOICE_SLOW times slower or VOICE_FAST times faster than usual). A voice longer
  // than that keeps talking over the next steps; the next step with a voice waits for it to end.
  // A talking picture says its line after the step instead (see sayAfter), so its steps keep their usual speed.
  const talking = talkOn(doc);
  const voice = (id: Id) => {
    const v = talking ? 0 : voiceLength(doc, id);
    return v > 0 ? v + VOICE_PAD : 0;
  };
  const fit = (usual: number, v: number) => (v > 0 ? Math.min(usual * VOICE_SLOW, Math.max(usual / VOICE_FAST, v)) : usual);
  /** When the voice now talking ends (a step with its own voice starts no sooner). */
  let talkEnd = 0;
  const talk = (id: Id, start: number) => {
    const v = voice(id);
    if (v > 0) talkEnd = start + v;
  };
  /** Whether the picture has already said something (its face is there). */
  let talked = !!before?.talked;
  /** A tickle is said while the brush paints the part; every other line right after its step. */
  const tickled = (id: Id, drawn: boolean) => talking && talked && !drawn && doc.story!.lines[id]?.feel === 'ticklish' && sayLength(doc, id) > 0;
  /** Talking picture: it says the line of this shape now (call when the shape's step is done, at time t). */
  const sayAfter = (it: DrawItem) => {
    const said = talking && !it.say ? sayLength(doc, it.objectId) : 0;
    if (!said) return;
    const n = Math.max(MIN_ACT, said);
    let at = t + SAY_GAP;
    if (!talked) {
      it.faceAt = at;
      at += FACE_POP;
    }
    talked = true;
    it.say = { start: at, end: at + n };
    t = at + n + VOICE_PAD;
    talkEnd = t;
    answer(it);
  };
  /** The line is said while the part is being coloured; the next step waits for it. */
  const sayWhile = (it: DrawItem) => {
    if (it.say) return;
    const end = it.fillStart + sayLength(doc, it.objectId);
    it.say = { start: it.fillStart, end };
    t = Math.max(t, end + VOICE_PAD);
    talkEnd = Math.max(talkEnd, end + VOICE_PAD);
    answer(it);
  };
  const replyLength = (id: Id) => {
    const n = sayLength(doc, penKey(id));
    return n > 0 ? Math.max(MIN_REPLY, n) : 0;
  };
  /** The pen or the brush answers the line that was just said. */
  const answer = (it: DrawItem) => {
    const n = talking && !it.reply ? replyLength(it.objectId) : 0;
    if (!n) return;
    it.reply = { start: t, end: t + n };
    t += n + VOICE_PAD;
    talkEnd = Math.max(talkEnd, t);
  };
  // The pen says hello first; whatever starts at the beginning waits for it.
  const hello = talking && !before ? sayLength(doc, PEN_START) : 0;
  const intro = hello > 0 ? { start: t + PEN_POP, end: t + PEN_POP + Math.max(MIN_REPLY, hello) } : null;
  if (intro) t = intro.end + VOICE_PAD * 2;
  const drawTime = (id: Id) => {
    if (linesShown) return 0;
    const dd = drawDuration(doc.objects[id], a);
    return dd > 0 ? fit(dd, voice(id)) : 0;
  };
  /** Colour time; a shape that is not drawn says its line while it is coloured. */
  const fillTime = (id: Id, pk: number, drawn: boolean) => {
    const fd = fillDuration(doc.objects[id], a, bg, doc);
    if (fd > 0 && tickled(id, drawn)) return Math.max(fd, Math.min(fd * VOICE_SLOW, sayLength(doc, id)));
    return fd > 0 && !drawn && voice(id) > 0 ? fit(fd, Math.max(0.2, voice(id) - pk)) : fd;
  };
  // Guessing game: shapes whose colour is new (not the colour just used) are asked about first.
  const guessed = new Set<Id>();
  // "Only shapes I pick": just the ticked shapes. Otherwise every new colour, minus the ones turned off.
  if (a.palette && pick > 0 && guessOn(doc)) {
    const coloured = ids.filter((id) => fillDuration(doc.objects[id], a, bg, doc) > 0);
    const colours = coloured.map((id) => fillColor(doc.objects[id]).toLowerCase());
    const mine = guessPicked(doc);
    if (colours.some((c) => !sameColour(c, colours[0], 28)))
      coloured.forEach((id, i) => {
        const ov = a.overrides[id]?.guess;
        const auto = i === 0 || !sameColour(colours[i], colours[i - 1], 28);
        if (mine ? ov === true : ov ?? auto) guessed.add(id);
      });
  }
  const gl = guessed.size ? guessLen(doc) : 0;
  // Wrong-colour fun: the biggest few parts (not asked about) get a silly colour first.
  type Silly = { len: number; colour: string; paint: number; oops: number; say: number; reply: number };
  const silly = new Map<Id, Silly>();
  const sillyTime = (id: Id, colour: string, say = 0, reply = 0): Silly => {
    const fill = fillDuration(doc.objects[id], a, bg, doc);
    const oops = say ? JOKE_BEAT + say + (reply ? VOICE_PAD + reply : 0) + 0.15 : SILLY_OOPS;
    return { len: sillyLen(fill, oops), colour, paint: sillyPaint(fill), oops, say, reply };
  };
  if (a.palette && pick > 0 && sillyOn(doc)) {
    const coloured = ids.filter((id) => fillDuration(doc.objects[id], a, bg, doc) > 0);
    const colours: string[] = [];
    for (const id of coloured) {
      const c = fillColor(doc.objects[id]).toLowerCase();
      if (!colours.some((x) => sameColour(x, c, 28))) colours.push(c);
    }
    if (colours.length >= 2) {
      const size = (id: Id) => {
        const b = worldBounds(doc.objects[id]);
        return (b.maxX - b.minX) * (b.maxY - b.minY);
      };
      const big = coloured.filter((id) => !guessed.has(id)).sort((x, y) => size(y) - size(x)).slice(0, SILLY_MAX);
      big.forEach((id, n) => {
        const right = fillColor(doc.objects[id]).toLowerCase();
        const others = colours.filter((c) => !sameColour(c, right, 60));
        if (!others.length) return;
        silly.set(id, sillyTime(id, others[(n * 3 + 1) % others.length]));
      });
    }
  }
  // Talking picture: one part gets a wrong colour, and the picture says no.
  const joke = talking ? doc.story!.talk!.joke : undefined;
  if (joke && a.palette && pick > 0 && ids.includes(joke.id) && fillDuration(doc.objects[joke.id], a, bg, doc) > 0) {
    const said = sayLength(doc, jokeKey(joke.id));
    const say = said && Math.max(MIN_ACT, said);
    const inBox = ids.some((id) => fillDuration(doc.objects[id], a, bg, doc) > 0 && fillColor(doc.objects[id]).toLowerCase() === joke.colour);
    if (say > 0 && inBox) silly.set(joke.id, sillyTime(joke.id, joke.colour, say, replyLength(jokeKey(joke.id))));
  }
  /** It can only say no once its face is there. */
  const sillyOf = (id: Id) => {
    const s = silly.get(id);
    return s?.say && !talked ? undefined : s;
  };
  // Learn colours: the first time each colour is picked, the tool holds it up while its name shows.
  const learned = new Set<Id>();
  if (a.palette && pick > 0 && learnOn(doc)) {
    const seen: string[] = [];
    for (const id of ids) {
      if (fillDuration(doc.objects[id], a, bg, doc) <= 0) continue;
      const c = fillColor(doc.objects[id]).toLowerCase();
      if (seen.some((x) => sameColour(x, c, 28))) continue;
      seen.push(c);
      learned.add(id);
    }
  }
  // Counting: shapes of a colour that has 2 or more shapes are numbered in colouring order.
  const counts = new Map<Id, { n: number; of: number }>();
  if (countOn(doc)) {
    const groups: { c: string; ids: Id[] }[] = [];
    for (const id of ids) {
      if (fillDuration(doc.objects[id], a, bg, doc) <= 0) continue;
      const c = fillColor(doc.objects[id]).toLowerCase();
      const g = groups.find((x) => sameColour(x.c, c, 28));
      if (g) g.ids.push(id);
      else groups.push({ c, ids: [id] });
    }
    for (const g of groups) if (g.ids.length >= 2 && g.ids.length <= COUNT_MAX) g.ids.forEach((id, i) => counts.set(id, { n: i + 1, of: g.ids.length }));
  }
  const countOf = (id: Id) => {
    const c = counts.get(id);
    return c ? { count: c.n, countOf: c.of } : {};
  };
  // Guess the picture: the drawing stops after about 60% of the lines (on the main drawing layer).
  const gpLen = guessPictureOn(doc) && !a.colourOnly && !linesShown && pictureLayerId(doc) === layer.id ? picturePauseLen(doc) : 0;
  const drawnCount = gpLen ? ids.filter((id) => drawDuration(doc.objects[id], a) > 0).length : 0;
  const pauseAfter = drawnCount >= 2 ? Math.max(1, Math.round(drawnCount * PAUSE_AT)) : 0;
  let drawnSoFar = 0;
  let pause: number | undefined;
  /** Adds the pause after the right line; call after each line's time is added. */
  const maybePause = (dd: number) => {
    if (!pauseAfter || dd <= 0) return;
    drawnSoFar++;
    if (drawnSoFar === pauseAfter) {
      pause = t;
      t += gpLen;
    }
  };
  /** Fills in the black parts that go with line `id`, from time t (call after the line's time is added). */
  const addInk = (id: Id, it: DrawItem) => {
    const parts = plan.get(id);
    if (!parts) return;
    for (const pid of parts) {
      if (linesShown) {
        inkAt.set(pid, [0, 0]);
        continue;
      }
      const d = inkDuration(doc.objects[pid], a, inkOwner(doc, pid)?.drawAnim);
      inkAt.set(pid, [t, t + d]);
      t += d + gap;
    }
    if (!linesShown) it.inkAfter = { end: t - gap, id: parts[parts.length - 1], ids: parts };
  };
  const shapeIds = shapesOn(doc) ? shapePlan(doc) : null;
  const named = (id: Id) => shapeIds?.get(id);
  const countPause = (id: Id) => (counts.has(id) ? COUNT_PAUSE : 0);
  const pickOf = (id: Id) => pick + (guessed.has(id) ? gl : 0) + (learned.has(id) ? LEARN_HOLD : 0) + (sillyOf(id)?.len ?? 0);
  /** The colour trip, or none for a twin coloured straight after its pair (the brush already has the colour). */
  const pickAfter = (prev: Id | undefined, id: Id) => (isTwin(prev, id) && pickOf(id) === pick ? 0 : pickOf(id));
  const guessOf = (id: Id) => {
    const sl = sillyOf(id);
    return { ...(guessed.has(id) ? { guess: gl } : {}), ...(learned.has(id) ? { hold: LEARN_HOLD } : {}), ...(sl ? { silly: sl.len, sillyColour: sl.colour, sillyPaint: sl.paint, sillyOops: sl.oops } : {}) };
  };
  /** Talking picture: when it says no to the wrong colour (call when the pick time is known, before the part's own line). */
  const sayNo = (it: DrawItem) => {
    const sl = it.silly ? silly.get(it.objectId) : undefined;
    if (!sl?.say) return;
    const start = it.pickStart + (it.guess ?? 0) + SILLY_GO + sl.paint + JOKE_BEAT;
    it.jokeSay = { start, end: start + sl.say };
    if (sl.reply) it.jokeReply = { start: it.jokeSay.end + VOICE_PAD, end: it.jokeSay.end + VOICE_PAD + sl.reply };
  };
  // Shape moves: the next part is not worked on before the last one has settled (the trip to the colours may overlap).
  let settled = 0;
  const moveFor = (id: Id, fd: number, end: number) => {
    const move = fd > 0 ? moveOf(doc, layer, id) : null;
    if (!move) return {};
    settled = end + MOVE_LEN;
    return { move };
  };
  if (a.sequence === 'shape-by-shape') {
    ids.forEach((id, i) => {
      t += i ? pauseBefore(ids[i - 1], id) : 0;
      if (voice(id) > 0) t = Math.max(t, talkEnd);
      const dd = drawTime(id);
      const pk = fillDuration(doc.objects[id], a, bg, doc) > 0 ? pickAfter(ids[i - 1], id) : 0;
      const fd = fillTime(id, pk, dd > 0);
      t = Math.max(t, dd > 0 ? settled : settled - pk);
      // Shapes: wait after the line (or after the colour when it is not drawn) while the name shows.
      const kind = named(id);
      const sh = kind && (dd > 0 || fd > 0) ? SHAPE_HOLD : 0;
      const shapeAfterDraw = dd > 0;
      const d0 = t + dd + (shapeAfterDraw ? sh : 0);
      const ds = linesShown ? 0 : t;
      talk(id, dd > 0 ? t : d0);
      items.push({ objectId: id, drawStart: ds, drawEnd: linesShown ? 0 : t + dd, pickStart: d0, fillStart: d0 + pk, fillEnd: d0 + pk + fd, ...(pk > 0 ? guessOf(id) : {}), ...(fd > 0 ? countOf(id) : {}), ...(sh ? { shape: kind, shapeAt: shapeAfterDraw ? t + dd : d0 + pk + fd } : {}), ...moveFor(id, fd, d0 + pk + fd) });
      sayNo(items[items.length - 1]);
      t = d0 + pk + fd + gap + (fd > 0 ? countPause(id) : 0) + (shapeAfterDraw ? 0 : sh);
      addInk(id, items[items.length - 1]);
      maybePause(dd);
      if (fd > 0 && tickled(id, dd > 0)) sayWhile(items[items.length - 1]);
      else if (dd > 0 || fd > 0) sayAfter(items[items.length - 1]);
    });
  } else {
    ids.forEach((id, i) => {
      if (!a.colourOnly && !linesShown && i) t += pauseBefore(ids[i - 1], id);
      const dd = drawTime(id);
      if (dd > 0 && !a.colourOnly && voice(id) > 0) {
        t = Math.max(t, talkEnd);
        talk(id, t);
      }
      items.push({ objectId: id, drawStart: linesShown ? 0 : t, drawEnd: linesShown ? 0 : t + dd, pickStart: 0, fillStart: 0, fillEnd: 0 });
      if (!a.colourOnly && !linesShown) {
        t += dd + gap;
        const kind = dd > 0 ? named(id) : undefined;
        if (kind) {
          items[items.length - 1].shape = kind;
          items[items.length - 1].shapeAt = t - gap;
          t += SHAPE_HOLD;
        }
        addInk(id, items[items.length - 1]);
        maybePause(dd);
        if (dd > 0) sayAfter(items[items.length - 1]);
      } else addInk(id, items[items.length - 1]);
    });
    let prevFilled: Id | undefined;
    for (const it of items) {
      const pk0 = fillDuration(doc.objects[it.objectId], a, bg, doc) > 0 ? pickAfter(prevFilled, it.objectId) : 0;
      const fd = fillTime(it.objectId, pk0, !a.colourOnly && it.drawEnd > it.drawStart);
      if (fd > 0) {
        t += pauseBefore(prevFilled, it.objectId);
        prevFilled = it.objectId;
        if (!(!a.colourOnly && it.drawEnd > it.drawStart) && voice(it.objectId) > 0) {
          t = Math.max(t, talkEnd);
          talk(it.objectId, t);
        }
      }
      const pk = fd > 0 ? pk0 : 0;
      if (pk > 0) Object.assign(it, guessOf(it.objectId));
      if (fd > 0) {
        Object.assign(it, countOf(it.objectId));
        t = Math.max(t, settled - pk);
      }
      it.pickStart = t;
      sayNo(it);
      it.fillStart = t + pk;
      it.fillEnd = t + pk + fd;
      Object.assign(it, moveFor(it.objectId, fd, it.fillEnd));
      if (fd > 0) t += pk + fd + gap + countPause(it.objectId);
      // Colour-only layers: the shape is named when it is coloured.
      const kind = fd > 0 && a.colourOnly ? named(it.objectId) : undefined;
      if (kind) {
        it.shape = kind;
        it.shapeAt = it.fillEnd;
        t += SHAPE_HOLD;
      }
      if (fd > 0) {
        if (tickled(it.objectId, !a.colourOnly && it.drawEnd > it.drawStart)) sayWhile(it);
        else sayAfter(it);
      }
    }
  }
  // Black parts filled in during the line step: no palette trip, no brush.
  if (inkFromLines)
    for (const id of drawOrder(doc, layer)) {
      const at = inkFromLines.get(id);
      if (at) items.push({ objectId: id, drawStart: at[0], drawEnd: at[0], pickStart: at[0], fillStart: at[0], fillEnd: at[1], ink: true });
    }
  // The first layer that waits for no other one has the pen's hello.
  const waits = (l: Layer & { drawAnim: DrawAnimation }) => {
    const other = l.drawAnim.startAfter ? doc.layers[l.drawAnim.startAfter] : undefined;
    return hasDrawAnim(other) && layerShown(doc, other);
  };
  const firstLayer = doc.layerOrder.map((id) => doc.layers[id]).find((l) => hasDrawAnim(l) && layerShown(doc, l) && !waits(l));
  if (intro && items.length && layer.id === firstLayer?.id) items[0].intro = intro;
  const inkEnd = Math.max(0, ...[...inkAt.values()].map((x) => x[1]));
  const total = Math.max(inkEnd, talkEnd, settled, items.length ? Math.max(...items.map((i) => Math.max(i.drawEnd, i.fillEnd))) : 0);
  const res = { doc: doc.objects, layers: doc.layers, ink: inkAt.size ? inkAt : undefined, story: doc.story, theme: doc.theme, style: doc.style, bg, after, items, total: Math.max(total, pause !== undefined ? pause + gpLen : 0), pause, talked };
  scheduleCache.set(layer, res);
  return res;
}

const kindCache = new WeakMap<PathObject, ShapeKind | null>();
/** The clear shape a part is (closed outline only), cached. */
export function partShape(o: PathObject): ShapeKind | null {
  let k = kindCache.get(o);
  if (k === undefined) {
    const r = objectRings(o)[0];
    k = o.geometry.closed && r && r.pts.length > 2 ? shapeKind(r.pts) : null;
    kindCache.set(o, k);
  }
  return k;
}

const planCache = new WeakMap<object, { layers: ProjectDocument['layers']; order: Id[]; theme: ProjectDocument['theme']; out: Map<Id, ShapeKind> }>();
/**
 * Shapes: which parts are named, the first part of each shape. Drawn layers
 * are looked at first (in drawing order), then colour-only layers. Tiny parts are skipped.
 */
export function shapePlan(doc: ProjectDocument): Map<Id, ShapeKind> {
  const hit = planCache.get(doc.objects);
  // The drawing order and hidden layers live in the layers, and "matching sides" in the theme.
  if (hit && hit.layers === doc.layers && hit.order === doc.layerOrder && hit.theme === doc.theme) return hit.out;
  const out = new Map<Id, ShapeKind>();
  const seen = new Set<ShapeKind>();
  const min = Math.min(doc.canvas.width, doc.canvas.height) * 0.025;
  const layers = doc.layerOrder.map((id) => doc.layers[id]).filter((l): l is Layer & { drawAnim: DrawAnimation } => hasDrawAnim(l) && layerShown(doc, l));
  for (const l of [...layers.filter((l) => !l.drawAnim.colourOnly), ...layers.filter((l) => l.drawAnim.colourOnly)]) {
    for (const id of drawOrder(doc, l)) {
      const o = doc.objects[id];
      if (!o || !o.visible) continue;
      const b = worldBounds(o);
      if (Math.min(b.maxX - b.minX, b.maxY - b.minY) < min) continue;
      const k = partShape(o);
      if (k && !seen.has(k)) {
        seen.add(k);
        out.set(id, k);
      }
    }
  }
  planCache.set(doc.objects, { layers: doc.layers, order: doc.layerOrder, theme: doc.theme, out });
  return out;
}

/** The layer that stops for "guess the picture": the shown, drawn (not colour-only) layer with the most shapes. */
export function pictureLayerId(doc: ProjectDocument): Id | null {
  let best: Id | null = null;
  let n = 0;
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (!hasDrawAnim(l) || l.drawAnim.colourOnly || !layerShown(doc, l)) continue;
    if (l.objectIds.length > n) {
      n = l.objectIds.length;
      best = id;
    }
  }
  return best;
}

/** Guess the picture: when the first line starts and when the drawing stops to ask (null when off). */
export function picturePause(doc: ProjectDocument): { drawFrom: number; at: number } | null {
  if (!guessPictureOn(doc)) return null;
  const id = pictureLayerId(doc);
  const l = id ? doc.layers[id] : undefined;
  if (!hasDrawAnim(l)) return null;
  const s = scheduleOf(doc, l, new Set([l.id]));
  if (s.pause === undefined) return null;
  const drawn = s.items.filter((i) => i.drawEnd > i.drawStart);
  return { drawFrom: drawn.length ? Math.min(...drawn.map((i) => i.drawStart)) : s.pause, at: s.pause };
}

/** End time of all draw animations in the document. */
export function drawAnimTotal(doc: ProjectDocument): number {
  let total = 0;
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (hasDrawAnim(l) && layerShown(doc, l)) total = Math.max(total, drawSchedule(doc, l).total);
  }
  return total;
}

// ---------------------------------------------------------------- frame markup

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
/** Neon: seconds a finished part shines bright. */
export const NEON_FLASH = 0.6;

/** Draw progress (0..1) and colour progress (0..1) of a shape at time t. */
export function frameOf(item: DrawItem, t: number) {
  const draw = item.drawEnd > item.drawStart ? clamp01((t - item.drawStart) / (item.drawEnd - item.drawStart)) : t >= item.drawStart ? 1 : 0;
  const fill = item.fillEnd > item.fillStart ? clamp01((t - item.fillStart) / (item.fillEnd - item.fillStart)) : t >= item.fillStart ? 1 : 0;
  return { draw, fill };
}

/** A yellow pencil along +x with the tip at 0,0. */
const PENCIL_BODY = `<path d="M0 0 L18 -8 L18 8 Z" fill="#f2c79a"/><path d="M0 0 L6 -2.7 L6 2.7 Z" fill="#2b2b2b"/>
<rect x="18" y="-8" width="62" height="16" fill="#ffb627"/><rect x="18" y="-8" width="62" height="5" fill="#ffd166"/>
<rect x="80" y="-8" width="8" height="16" fill="#c0c0c8"/><rect x="88" y="-8" width="12" height="16" rx="3" fill="#ff7a9a"/>`;

const PENCIL = (p: Vec2, size: number) =>
  // A plain pencil (no hand): tip on the drawing point, leaning up and to the right.
  `<g transform="translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) rotate(-40) scale(${(size / 100).toFixed(4)})" pointer-events="none">${PENCIL_BODY}</g>`;

const BRUSH = (p: Vec2, size: number, paint: string | null) =>
  // A paintbrush (no hand): bristle tip on the point, handle up and to the right. The tip shows the picked colour.
  `<g transform="translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) rotate(-45) scale(${(size / 100).toFixed(4)})" pointer-events="none">
<path d="M0 0 C4 -7 12 -9 22 -7 L22 7 C12 9 4 7 0 0 Z" fill="${paint ?? '#efe6d6'}" stroke="#00000033" stroke-width="1"/>
<rect x="22" y="-7" width="12" height="14" rx="1.5" fill="#b9bcc6"/><rect x="22" y="-7" width="12" height="4" fill="#d9dce4"/>
<path d="M34 -5 L100 -3.5 Q104 0 100 3.5 L34 5 Z" fill="#8b5a2b"/><path d="M34 -5 L100 -3.5 L100 -1 L34 -2 Z" fill="#a87442"/></g>`;

const SKIN = '#f1c29c';
const SKIN_EDGE = '#d99f77';
const SKIN_SHADE = '#e7b089';
const SHINE = '#f7ddc8';

/**
 * A cartoon hand holding a pen or brush that lies along +x with its tip at 0,0:
 * index finger on top, thumb under it, curled fingers and the arm going down
 * and to the right, out of the picture.
 */
const HAND = `<path d="M62 56 C92 150 116 300 130 460 L150 1400 L330 1400 L250 460 C230 300 180 130 126 26 Z" fill="${SKIN}" stroke="${SKIN_EDGE}" stroke-width="1.5"/>
<path d="M62 56 C92 150 116 300 130 460 L150 1400 L185 1400 L160 460 C150 300 120 150 82 52 Z" fill="${SKIN_SHADE}"/>
<ellipse cx="94" cy="34" rx="46" ry="34" transform="rotate(40 94 34)" fill="${SKIN}" stroke="${SKIN_EDGE}" stroke-width="1.5"/>
<path d="M46 22 C36 30 38 42 50 44 C62 46 70 38 68 30" fill="${SKIN}" stroke="${SKIN_EDGE}" stroke-width="1.5"/>
<path d="M58 38 C52 50 58 60 70 60 C82 60 86 52 82 44" fill="${SKIN}" stroke="${SKIN_EDGE}" stroke-width="1.5"/>
<path d="M20 7 C20 13 26 15 34 14 L80 14 L84 2 L36 3 C28 3 20 3 20 7 Z" fill="${SKIN}" stroke="${SKIN_EDGE}" stroke-width="1.5"/>
<path d="M23 6 C23 9 26 10 30 10" fill="none" stroke="${SHINE}" stroke-width="2.5" stroke-linecap="round"/>
<path d="M28 -9 C28 -15 36 -17 48 -15 L82 -8 L84 4 L46 -2 C34 -2 28 -5 28 -9 Z" fill="${SKIN}" stroke="${SKIN_EDGE}" stroke-width="1.5"/>
<path d="M31 -10 C32 -13 35 -14 39 -14" fill="none" stroke="${SHINE}" stroke-width="2.5" stroke-linecap="round"/>`;

/** A grey marker pen with a black felt tip, along +x with the tip at 0,0. */
const MARKER_BODY = `<path d="M0 0 L9 -4.5 L9 4.5 Z" fill="#1b1b1b"/><rect x="8" y="-6.5" width="10" height="13" rx="2" fill="#2a2a2a"/>
<path d="M18 -8.5 L126 -9.5 Q136 -9.5 138 0 Q136 9.5 126 9.5 L18 8.5 Z" fill="#c9c6bf"/><path d="M18 -8.5 L126 -9.5 Q133 -9 136 -4 L18 -4 Z" fill="#dedbd4"/>
<path d="M18 4 L136 4 Q133 9 126 9.5 L18 8.5 Z" fill="#aaa69d"/><rect x="104" y="-10" width="5" height="20" fill="#b3afa6"/>`;

/** A paint brush along +x with the bristle tip at 0,0 (long handle, for the hand). */
const LONG_BRUSH_BODY = (paint: string | null) =>
  `<path d="M0 0 C4 -7 12 -9 22 -7 L22 7 C12 9 4 7 0 0 Z" fill="${paint ?? '#efe6d6'}" stroke="#00000033" stroke-width="1"/>
<rect x="22" y="-7" width="14" height="14" rx="1.5" fill="#b9bcc6"/><rect x="22" y="-7" width="14" height="4" fill="#d9dce4"/>
<path d="M36 -5 L170 -3 Q175 0 170 3 L36 5 Z" fill="#3b2a20"/><path d="M36 -5 L170 -3 L170 -1 L36 -2 Z" fill="#5a4336"/>
<path d="M150 -3.4 L170 -3 Q175 0 170 3 L150 3.4 Z" fill="#e2a23b"/>`;

const placed = (p: Vec2, angle: number, scale: number, body: string) =>
  `<g transform="translate(${p.x.toFixed(2)} ${p.y.toFixed(2)}) rotate(${angle}) scale(${scale.toFixed(4)})" pointer-events="none">${body}</g>`;

/** The pen at the drawing point, in the layer's style. */
export function penMarkup(a: Pick<DrawAnimation, 'pen' | 'hand'>, p: Vec2, size: number): string {
  const marker = a.pen === 'marker';
  if (!a.hand) return marker ? placed(p, -30, size / 100, MARKER_BODY) : PENCIL(p, size);
  const body = marker ? MARKER_BODY : `<g transform="scale(1.4)">${PENCIL_BODY}</g>`;
  return placed(p, -25, (size / 100) * 1.7, body + HAND);
}

/** What colours the shapes in (from the video theme). */
export type ColourTool = 'brush' | 'crayon' | 'pencil' | 'marker' | 'circle';

/** The paint brush (or crayon, pencil, marker) at the painting point, in the layer's style. */
export function brushMarkup(a: Pick<DrawAnimation, 'hand' | 'brushSize'>, p: Vec2, size: number, paint: string | null, tipWidth?: number, style: ColourTool = 'brush'): string {
  if (style === 'circle') {
    // A round brush tip seen from above: a ring the size of the paint it leaves (no hand).
    const r = Math.max(size * 0.12, (tipWidth ?? size * 0.3) * 0.5);
    const c = paint ?? '#ffffff';
    return `<g pointer-events="none"><circle cx="${p.x.toFixed(2)}" cy="${p.y.toFixed(2)}" r="${r.toFixed(2)}" fill="${c}" fill-opacity="0.35" stroke="#ffffff" stroke-width="${(r * 0.22).toFixed(2)}"/><circle cx="${p.x.toFixed(2)}" cy="${p.y.toFixed(2)}" r="${(r * 1.11).toFixed(2)}" fill="none" stroke="#1d1d24" stroke-width="${(r * 0.08).toFixed(2)}" stroke-opacity="0.7"/></g>`;
  }
  if (style !== 'brush') {
    const c = paint ?? '#c9c9c9';
    const body = style === 'crayon' ? CRAYON_BODY(c) : style === 'pencil' ? COLOUR_PENCIL_BODY(c) : COLOUR_MARKER_BODY(c);
    if (!a.hand) return placed(p, -40, (size / 100) * (style === 'crayon' ? 1.2 : 1), body);
    return placed(p, -25, (size / 100) * 1.7, `<g transform="scale(${style === 'crayon' ? 1.5 : 1.3})">${body}</g>` + HAND);
  }
  if (!a.hand) return BRUSH(p, size, paint);
  const s = (size / 100) * 1.7;
  // The bristles are as wide as the paint they leave, so colour shows only where the brush has been.
  // A big brush size: the brush in the hand grows a little (not the hand too much), the bristles spread wide.
  const body = tipWidth && (a.brushSize ?? 1) > 1 ? Math.min(s * 1.4, Math.max(s, tipWidth / 15 * 0.8)) : s;
  const k = tipWidth ? Math.min((a.brushSize ?? 1) > 1 ? body * 1.8 : Infinity, Math.max(s * 0.8, tipWidth / 15)) : s;
  const ang = -35;
  const rad = (ang * Math.PI) / 180;
  const at = { x: p.x + Math.cos(rad) * 22 * k, y: p.y + Math.sin(rad) * 22 * k };
  const tip = `<path d="M0 0 C2 -8 10 -9 22 -7.5 L22 7.5 C10 9 2 8 0 0 Z" fill="${paint ?? '#efe6d6'}" stroke="#00000033" stroke-width="1"/>`;
  return placed(p, ang, k, tip) + placed(at, ang, body, `<g transform="translate(-22 0)">${LONG_BRUSH_BODY(paint).replace(/^<path[^>]*\/>/, '')}</g><g transform="translate(-2 0)">${HAND}</g>`);
}

/** Brush path that paints a shape like a person would (world coordinates) and the brush width. */
interface Scribble extends Ring {
  width: number;
  /** Indexes of points where the brush is lifted and moved in the air to a new spot (a new sub-path starts). */
  lifts: Set<number>;
}

/** Small deterministic random generator per shape, so every render of a frame is identical. */
function rng(seed: string) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

type UV = { u: number; v: number };

/**
 * Where a line v = const is inside the shape (in the rotated u/v frame): every
 * inside piece, left to right (even-odd over all rings, so holes and the gap
 * inside a "Λ" or "U" shape are left out).
 */
export function spansAt(rings: UV[][], v: number): [number, number][] {
  const xs: number[] = [];
  for (const poly of rings)
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (a.v > v === b.v > v) continue;
      xs.push(a.u + ((v - a.v) / (b.v - a.v)) * (b.u - a.u));
    }
  xs.sort((p, q) => p - q);
  const out: [number, number][] = [];
  for (let i = 0; i + 1 < xs.length; i += 2) if (xs[i + 1] > xs[i]) out.push([xs[i], xs[i + 1]]);
  return out;
}

/** Even-odd point-in-shape test over all rings (world coordinates). */
export function insideRings(rings: Vec2[][], p: Vec2): boolean {
  let inside = false;
  for (const r of rings)
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const a = r[i];
      const b = r[j];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
  return inside;
}

/** One stroke row: its v and the inside piece [u0, u1]. */
interface Piece {
  v: number;
  u0: number;
  u1: number;
}

/**
 * Splits the inside of the shape into stroke rows and groups the pieces into
 * regions: pieces on next rows that touch each other form one region, so the
 * brush can go back and forth through a region without leaving the shape.
 */
function strokeRegions(rings: UV[][], band: number, rand: () => number, cover: UV[][][] = []): Piece[][] {
  let vMin = Infinity;
  let vMax = -Infinity;
  for (const r of rings)
    for (const p of r) {
      vMin = Math.min(vMin, p.v);
      vMax = Math.max(vMax, p.v);
    }
  const regions: Piece[][] = [];
  let open: { piece: Piece; region: Piece[] }[] = [];
  let v = vMin + band * 0.6;
  while (v < vMax - band * 0.3) {
    const row: Piece[] = [];
    for (const [a, b] of cutSpans(spansAt(rings, v), cover, v, band * 0.5)) {
      const margin = Math.min(band * (0.35 + rand() * 0.2), (b - a) * 0.3);
      if (b - margin > a + margin) row.push({ v, u0: a + margin, u1: b - margin });
    }
    const touch = (p: Piece, q: Piece) => p.u0 <= q.u1 && q.u0 <= p.u1;
    const next: typeof open = [];
    for (const piece of row) {
      const above = open.filter((o) => touch(o.piece, piece));
      // Continue a region only on a clean one-to-one link (no split or join here).
      const prev = above.length === 1 && row.filter((q) => touch(above[0].piece, q)).length === 1 ? above[0] : null;
      const region = prev ? prev.region : [];
      if (!prev) regions.push(region);
      region.push(piece);
      next.push({ piece, region });
    }
    open = next;
    v += band * (0.8 + rand() * 0.25);
  }
  return regions;
}

/**
 * Takes away from the inside pieces of a row the parts hidden under shapes on
 * top. Each top shape is made a bit smaller first (by `shrink`), so the brush
 * still paints right up to its edge (the bit under it is hidden anyway).
 */
function cutSpans(spans: [number, number][], cover: UV[][][], v: number, shrink: number): [number, number][] {
  let out = spans;
  for (const c of cover) {
    for (const [ca, cb] of spansAt(c, v)) {
      const a = ca + shrink;
      const b = cb - shrink;
      if (b <= a) continue;
      const next: [number, number][] = [];
      for (const [x, y] of out) {
        if (b <= x || a >= y) next.push([x, y]);
        else {
          // A thin sliver left next to the top shape is not worth a stroke.
          if (a - x > shrink * 2) next.push([x, a]);
          if (y - b > shrink * 2) next.push([b, y]);
        }
      }
      out = next;
    }
  }
  return out;
}

/**
 * Shapes on top of `o` (same layer, stacked above it, with a colour) that
 * overlap it. The brush leaves out the parts of `o` they hide, because that
 * paint would never be seen.
 */
export function brushCover(doc: ProjectDocument, o: PathObject): PathObject[] {
  const layer = doc.layers[o.layerId];
  if (!layer || !('objectIds' in layer)) return [];
  const ids = (layer as { objectIds: Id[] }).objectIds;
  const at = ids.indexOf(o.id);
  if (at < 0) return [];
  const b = worldBounds(o);
  const out: PathObject[] = [];
  for (let i = at + 1; i < ids.length; i++) {
    const u = doc.objects[ids[i]] as PathObject | undefined;
    if (!u || !u.visible || u.kind !== 'path' || u.sticker || u.fill.kind === 'none' || u.opacity < 0.95) continue;
    const ub = worldBounds(u);
    if (ub.minX > b.maxX || ub.maxX < b.minX || ub.minY > b.maxY || ub.maxY < b.minY) continue;
    out.push(u);
  }
  return out;
}

/** The brush path of `o` that paints only the part you can see (shapes on top are left out). */
export function scribbleIn(doc: ProjectDocument, o: PathObject): Scribble {
  return scribbleFor(o, brushCover(doc, o), brushSizeOf(doc, o));
}

/** The layer's brush size (1 = normal; bigger = wider strokes, fewer of them). */
export function brushSizeOf(doc: ProjectDocument, o: PathObject): number {
  const l = doc.layers[o.layerId];
  const s = l && l.type === 'vector' ? l.drawAnim?.brushSize : undefined;
  return s && s > 0 ? Math.max(0.5, Math.min(4, s)) : 1;
}

const scribbleCache = new WeakMap<PathObject, { cover: PathObject[]; size: number; sc: Scribble }[]>();

/** How much of the in-air move between two places counts as brush time (the brush moves fast in the air). */
const AIR = 0.3;

/**
 * A human-looking painting path: first the brush runs around the inside of
 * the outline (careful edges), then it fills the middle with slightly curved
 * back-and-forth strokes, turning inside the shape. Every stroke is cut to the
 * inside of the shape, so the brush never crosses holes or the empty part of a
 * "Λ" or "U" shape: the stroke direction is chosen so the shape needs as few
 * separate regions as possible, and between regions the brush lifts and moves
 * quickly. The painted area is clipped to the shape anyway.
 */
export function scribbleFor(o: PathObject, cover: PathObject[] = [], size = 1): Scribble {
  const cached = scribbleCache.get(o) ?? [];
  const hit = cached.find((c) => c.size === size && c.cover.length === cover.length && c.cover.every((u, i) => u === cover[i]));
  if (hit) return hit.sc;
  let sc = scribbleWith(o, cover.map((u) => objectRings(u).map((r) => r.pts).filter((r) => r.length >= 3)).filter((r) => r.length), size);
  // Nothing of the shape can be seen: paint it all, as before.
  if (cover.length && sc.length < 1) sc = scribbleFor(o, [], size);
  cached.push({ cover, size, sc });
  if (cached.length > 4) cached.shift();
  scribbleCache.set(o, cached);
  return sc;
}

function scribbleWith(o: PathObject, coverRings: Vec2[][][], size = 1): Scribble {
  let sc: Scribble;
  const worldRings = objectRings(o)
    .map((r) => r.pts)
    .filter((r) => r.length >= 3);
  const outline = worldRings[0] ?? objectRings(o)[0]?.pts ?? [];
  const pts: Vec2[] = [];
  const lifts = new Set<number>();
  let width = 10;
  if (worldRings.length && outline.length >= 3) {
    // Principal axis of the outline: strokes run along the long direction.
    let cx = 0;
    let cy = 0;
    for (const p of outline) {
      cx += p.x;
      cy += p.y;
    }
    cx /= outline.length;
    cy /= outline.length;
    let sxx = 0;
    let syy = 0;
    let sxy = 0;
    for (const p of outline) {
      sxx += (p.x - cx) ** 2;
      syy += (p.y - cy) ** 2;
      sxy += (p.x - cx) * (p.y - cy);
    }
    const principal = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    const frame = (ang: number) => {
      const ux = Math.cos(ang);
      const uy = Math.sin(ang);
      return {
        rings: worldRings.map((r) => r.map((p) => ({ u: (p.x - cx) * ux + (p.y - cy) * uy, v: -(p.x - cx) * uy + (p.y - cy) * ux }))),
        cover: coverRings.map((c) => c.map((r) => r.map((p) => ({ u: (p.x - cx) * ux + (p.y - cy) * uy, v: -(p.x - cx) * uy + (p.y - cy) * ux })))),
        toWorld: (u: number, v: number) => ({ x: cx + u * ux - v * uy, y: cy + u * uy + v * ux }),
      };
    };
    const main = frame(principal);
    // Brush size from the shape's real thickness (a thin "Λ" roof is thin, even if its box is big).
    let area = 0;
    let perim = 0;
    for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
      area += outline[j].x * outline[i].y - outline[i].x * outline[j].y;
      perim += Math.hypot(outline[i].x - outline[j].x, outline[i].y - outline[j].y);
    }
    const ccw = area > 0;
    area = Math.abs(area) / 2;
    const vs = main.rings[0].map((p) => p.v);
    const thick = Math.min(Math.max(...vs) - Math.min(...vs), perim > 0 ? (4 * area) / perim : Infinity);
    // A bigger brush size makes wider strokes, but never wider than the shape can take.
    const band = size === 1 ? Math.max(5, Math.min(26, thick / 7)) : Math.max(5 * Math.min(1, size), Math.min(26 * size, (thick / 7) * size, Math.max(5, thick / 2.5)));
    width = band * 1.7;
    // 1. Around the edge, just inside the line (each point moved inward along the edge normal).
    const inset = band * 0.45;
    // Hidden under a shape on top: the brush does not go there.
    const covered = (p: Vec2) => coverRings.some((c) => insideRings(c, p));
    const ring: (Vec2 | null)[] = [];
    // Same point twice in a row (e.g. the closing point) would give no edge direction.
    const edge = outline.filter((p, i) => {
      const q = outline[(i + 1) % outline.length];
      return Math.hypot(p.x - q.x, p.y - q.y) > 1e-6;
    });
    const n = edge.length;
    for (let i = 0; i < n; i++) {
      const p = edge[i];
      const a = edge[(i - 1 + n) % n];
      const b = edge[(i + 1) % n];
      const e1 = { x: p.x - a.x, y: p.y - a.y };
      const e2 = { x: b.x - p.x, y: b.y - p.y };
      const l1 = Math.hypot(e1.x, e1.y) || 1;
      const l2 = Math.hypot(e2.x, e2.y) || 1;
      // Inward normal: left of the edge for a counter-clockwise (in y-down: positive area) ring.
      const s = ccw ? 1 : -1;
      let nx = s * (-e1.y / l1 - e2.y / l2);
      let ny = s * (e1.x / l1 + e2.x / l2);
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl;
      ny /= nl;
      // In a sharp corner there may be no room inside: then the brush skips that point.
      for (const k of [1, 0.5, 0.25]) {
        const c = { x: p.x + nx * inset * k, y: p.y + ny * inset * k };
        if (insideRings(worldRings, c)) {
          ring.push(covered(c) ? null : c);
          break;
        }
      }
    }
    if (!ring.length) ring.push(...outline);
    // Start the edge run just after a hidden part, so a visible stretch is not cut in two.
    const gap = ring.indexOf(null);
    const after = gap < 0 ? 0 : ring.findIndex((q, i) => i > gap && q);
    const from = after >= 0 ? after : Math.max(0, ring.findIndex((q) => q));
    const step = Math.max(1, Math.floor(ring.length / 160));
    let lifted = false;
    for (let k = 0; k < ring.length; k += step) {
      const q = ring[(from + k) % ring.length];
      if (!q) {
        lifted = true;
        continue;
      }
      if (lifted && pts.length) lifts.add(pts.length);
      lifted = false;
      pts.push(q);
    }
    // No hidden part: the edge run closes its loop, as before.
    if (gap < 0 && ring[from]) pts.push(ring[from]!);
    if (!pts.length) pts.push(...outline.slice(0, 1));
    // 2. Fill strokes. Try several directions; keep the one where the brush has to lift the fewest times.
    const inside = (p: Vec2) => insideRings(worldRings, p) && !covered(p);
    const chordInside = (p: Vec2, q: Vec2) => [0.25, 0.5, 0.75].every((k) => inside({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k }));
    const fillPath = (f: ReturnType<typeof frame>, start: Vec2) => {
      const regions = strokeRegions(f.rings, band, rng(`${o.id}:rows`), f.cover).filter((r) => r.length);
      const rand = rng(o.id);
      const out: Vec2[] = [];
      const air = new Set<number>();
      const left = [...regions];
      let dir = 1;
      while (left.length) {
        // Next region: the one that starts nearest to the brush (from its first or its last row).
        const at = out[out.length - 1] ?? start;
        let pick = 0;
        let flip = false;
        let near = Infinity;
        left.forEach((r, i) => {
          for (const fl of [false, true]) {
            const first = fl ? r[r.length - 1] : r[0];
            for (const u of [first.u0, first.u1]) {
              const w = f.toWorld(u, first.v);
              const dd = Math.hypot(w.x - at.x, w.y - at.y);
              if (dd < near) {
                near = dd;
                pick = i;
                flip = fl;
                dir = u === first.u0 ? 1 : -1;
              }
            }
          }
        });
        const region = left.splice(pick, 1)[0];
        const rows = flip ? [...region].reverse() : region;
        air.add(out.length); // brush lifts and moves to the start of this region
        for (const { v, u0, u1 } of rows) {
          // Each stroke bows a little, tilts a little and wobbles like a hand
          // (less on short strokes); it stays straight if the wobble would leave the shape.
          const len = u1 - u0;
          const bow = Math.min(band * (0.3 + rand() * 0.4), len * 0.12) * (rand() < 0.5 ? -1 : 1);
          const tilt = Math.min(band, len * 0.2) * (rand() - 0.5) * 0.8;
          const wob = Math.min(band * 0.12, len * 0.03);
          const ph = rand() * Math.PI * 2;
          const k = Math.max(6, Math.ceil(len / band));
          const stroke = (wobble: boolean) => {
            const line: Vec2[] = [];
            for (let i = 0; i <= k; i++) {
              const g0 = i / k;
              const u = dir > 0 ? u0 + len * g0 : u1 - len * g0;
              const g = (u - u0) / (len || 1);
              const dv = wobble ? Math.sin(g * Math.PI) * bow + (g - 0.5) * tilt + Math.sin(g * 9 + ph) * wob : 0;
              line.push(f.toWorld(u, v + dv));
            }
            return line;
          };
          let line = stroke(true);
          if (!line.every((p, i) => inside(p) && (i === 0 || chordInside(line[i - 1], p)))) line = stroke(false);
          // Turning to the next stroke would cross outside the shape: lift instead.
          const prev = out[out.length - 1];
          if (prev && !air.has(out.length) && !chordInside(prev, line[0])) air.add(out.length);
          out.push(...line);
          dir = -dir;
        }
      }
      return { out, air };
    };
    const start = pts[pts.length - 1];
    let best: ReturnType<typeof fillPath> | null = null;
    for (let i = 0; i < 12; i++) {
      const fp = fillPath(i === 0 ? main : frame(principal + (i * Math.PI) / 12), start);
      if (!best || fp.air.size < best.air.size) best = fp;
      if (best.air.size <= 1) break;
    }
    const base = pts.length;
    for (const i of best!.air) lifts.add(base + i);
    pts.push(...best!.out);
  } else if (outline.length) pts.push(...outline);
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + (lifts.has(i) ? AIR : 1) * Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const d = pts.map((p, i) => `${i === 0 || lifts.has(i) ? 'M' : 'L'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('');
  sc = { d, pts: pts.length ? pts : [{ x: 0, y: 0 }], cum, length: cum[cum.length - 1] ?? 0, width, lifts };
  return sc;
}

/** SVG path data of the brush path from its start up to fraction f (same point as pointAlong(sc, f)). */
export function paintedPath(sc: Scribble, f: number): string {
  const target = Math.max(0, Math.min(1, f)) * sc.length;
  const n2 = (p: Vec2) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
  let d = `M${n2(sc.pts[0])}`;
  let i = 1;
  for (; i < sc.pts.length && sc.cum[i] <= target; i++) d += `${sc.lifts.has(i) ? 'M' : 'L'}${n2(sc.pts[i])}`;
  // While the brush is in the air (moving to a new region) nothing is painted.
  if (i < sc.pts.length && !sc.lifts.has(i)) d += `L${n2(pointAlong(sc, f))}`;
  return d;
}

const fillColor = (o: PathObject) => colorOfPaint(o.fill, '#888888');

interface PaletteLayout {
  colors: string[];
  pos: Map<string, Vec2>;
  r: number;
  markup: (active: string | null, wiggle?: number) => string;
}

/** On-screen colour palette: one paint well per colour used, in the order they are first painted. */
function paletteFor(doc: ProjectDocument, items: DrawItem[]): PaletteLayout {
  const colors: string[] = [];
  // Near-identical colours share one paint well.
  const alias = new Map<string, string>();
  const rgb = (c: string) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) || 0);
  const near = (a: string, b: string) => {
    const x = rgb(a);
    const y = rgb(b);
    return (x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2 < 28 * 28;
  };
  for (const it of [...items].sort((a, b) => a.fillStart - b.fillStart)) {
    const o = doc.objects[it.objectId];
    if (!o || it.fillEnd <= it.fillStart || it.ink) continue;
    const c = fillColor(o).toLowerCase();
    if (alias.has(c)) continue;
    const same = colors.find((x) => near(x, c));
    if (same) alias.set(c, same);
    else {
      colors.push(c);
      alias.set(c, c);
    }
  }
  const box = colourBoxFor(doc, colors);
  const pos = new Map<string, Vec2>();
  for (const [c, to] of alias) pos.set(c, box.pos.get(to)!);
  const markup = (active: string | null, wiggle = 0) => box.markup(active ? (alias.get(active) ?? null) : null, wiggle);
  return { colors, pos, r: box.r, markup };
}

const lerp = (a: Vec2, b: Vec2, f: number) => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
const ease = (f: number) => (f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2);

/**
 * SVG markup of one animated vector layer at time t. Objects keep their
 * stacking order; `objectMarkup` renders a (possibly modified) shape.
 * The pencil, palette and brush are drawn on top.
 */
type ObjectMarkup = (o: PathObject, extra?: string) => string;

/** Last frame per layer, so the shapes and the pen/brush on top share one computation. */
const frameCache = new WeakMap<Layer, { doc: ProjectDocument; t: number; art: number; body: string; tool: string }>();

/**
 * Markup of a draw & colour layer at time t. `withTool` false leaves out the
 * pen, brush and hand: they are drawn above all layers with drawToolsMarkup.
 */
export function drawLayerMarkup(doc: ProjectDocument, layer: Layer & { drawAnim: DrawAnimation }, t: number, objectMarkup: ObjectMarkup, withTool = true): string {
  const f = layerFrame(doc, layer, t, objectMarkup);
  return withTool ? f.body + f.tool : f.body;
}

/** The pens, brushes and hands of all shown draw & colour layers at time t, to draw on top of everything. */
export function drawToolsMarkup(doc: ProjectDocument, t: number, objectMarkup: ObjectMarkup, shown: (l: Layer) => boolean): string {
  let out = '';
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (hasDrawAnim(l) && shown(l)) out += layerFrame(doc, l, t, objectMarkup).tool;
  }
  return out;
}

function layerFrame(doc: ProjectDocument, layer: Layer & { drawAnim: DrawAnimation }, t: number, objectMarkup: ObjectMarkup): { body: string; tool: string } {
  const hit = frameCache.get(layer);
  if (hit && hit.doc === doc && hit.t === t && hit.art === artVersion()) return hit;
  const res = { doc, t, art: artVersion(), ...layerFrameUncached(doc, layer, t, objectMarkup) };
  frameCache.set(layer, res);
  return res;
}

function layerFrameUncached(doc: ProjectDocument, layer: Layer & { drawAnim: DrawAnimation }, t: number, objectMarkup: ObjectMarkup): { body: string; tool: string } {
  const a = layer.drawAnim;
  const look = colourLookOf(doc);
  // Your own hand pictures replace the cartoon pen, brush and hand.
  const ownHand = !!ownHandOf(doc);
  const { items } = drawSchedule(doc, layer);
  const byId = new Map(items.map((i) => [i.objectId, i]));
  const parts: string[] = [];
  let tool = '';
  const stackIndex = new Map(layer.objectIds.map((id, i) => [id, i]));
  /** Shapes stacked above `o`, overlapping it, whose own colour is not finished at time t. */
  const occludersOf = (o: PathObject, t: number): PathObject[] => {
    const b = worldBounds(o);
    const out: PathObject[] = [];
    for (let i = (stackIndex.get(o.id) ?? 0) + 1; i < layer.objectIds.length; i++) {
      const u = doc.objects[layer.objectIds[i]];
      const it = u && byId.get(u.id);
      if (!u || !u.visible || !it || u.fill.kind === 'none') continue;
      if (frameOf(it, t).fill >= 1) continue;
      const ub = worldBounds(u);
      if (ub.minX > b.maxX || ub.maxX < b.minX || ub.minY > b.maxY || ub.maxY < b.minY) continue;
      out.push(u);
    }
    return out;
  };
  const toolSize = Math.max(40, doc.canvas.width / 22);
  const colourTool = themeOf(doc).brush;
  const glitter = glitterOn(doc);
  let glitterPops = '';
  const dashedOn = !!themeOf(doc).dashed;
  // Dot to dot: the big outline lines wait as numbered dots that the pen joins.
  const dotted = dashedOn && dotNumbersOn(doc) && !a.colourOnly ? dotPlan(doc, layer, drawOrder(doc, layer), objectRings) : null;
  let dotParts = '';
  // Colour from picture: shapes show their part of a coloured picture.
  const pic = colourPictureOf(layer);
  let picUsed = false;
  // Shape moves: a part that was just coloured jumps, spins, … with everything on it and its outline.
  const moves = activeMoves(doc, t).concat(talkMove(doc, t) ?? []);
  const carried = new Map<Id, string>();
  /** A moving shape and its lines pass behind the parts stacked above it, and behind white parts that wait for their colour. */
  const behind = (mv: ActiveMove | undefined, body: string) => {
    const own = mv && doc.layers[mv.layerId];
    if (!mv || !hasDrawAnim(own)) return body;
    const waiting = new Set(drawSchedule(doc, own).items.filter((i) => frameOf(i, t).fill < 1).map((i) => i.objectId));
    const shape = (id: Id, look: string) => {
      const u = doc.objects[id];
      return u ? `<path d="${toSvgPathData(u.geometry)}" transform="${toSvgMatrix(fromTransform(u.transform))}" fill-rule="${u.fillRule}" ${look}/>` : '';
    };
    const under = mv.beside.filter((n) => !n.above && waiting.has(n.id));
    const over = mv.beside.filter((n) => n.above);
    if (!under.length && !over.length) return body;
    // The place where the shape rests stays free, with its outline, so nothing blinks when the move starts or ends.
    const m = fromTransform(doc.objects[mv.id].transform);
    const edge = (doc.canvas.width * 0.012) / (Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1);
    const cut = under.map((n) => shape(n.id, 'fill="#000"')).join('') + shape(mv.id, `fill="#fff" stroke="#fff" stroke-width="${edge.toFixed(2)}"`) + over.map((n) => shape(n.id, 'fill="#000"')).join('') + (mv.layerId === layer.id ? '' : shape(mv.id, `fill="none" stroke="#fff" stroke-width="${edge.toFixed(2)}"`));
    const { width, height } = doc.canvas;
    const mid = `mvb-${esc(mv.id)}`;
    return `<mask id="${mid}" maskUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"><rect width="${width}" height="${height}" fill="#fff"/>${cut}</mask><g mask="url(#${mid})">${body}</g>`;
  };
  /** Wraps what shape `id` added to `parts` (from index `from`) in its move. */
  const settle = (id: Id, from: number) => {
    if (parts.length === from) return;
    const own = parts.splice(from).join('');
    if (moves.some((mv) => mv.shared.has(id))) carried.set(id, own);
    const m = movedBy(moves, id);
    parts.push(m ? behind(moves.find((mv) => mv.members.has(id)), `<g data-move="" transform="${toSvgMatrix(m)}">${own}</g>`) : own);
  };
  let last: { id: Id; from: number } | null = null;
  for (const id of layer.objectIds) {
    if (moves.length) {
      if (last) settle(last.id, last.from);
      last = { id, from: parts.length };
    }
    const o = doc.objects[id];
    const item = byId.get(id);
    if (!o || !o.visible || !item) continue;
    const { draw, fill } = frameOf(item, t);
    const ownStroke = o.stroke.paint.kind !== 'none' && o.stroke.width > 0;
    const matrix = toSvgMatrix(fromTransform(o.transform));
    // Dashed lines: the whole line waits as a light dashed line until it is inked over.
    const dots = dotted?.get(id);
    if (dots && draw < 1 && item.drawEnd > item.drawStart) dotParts += dotsMarkup(doc, dots, draw, t);
    else if (dashedOn && !a.colourOnly && draw < 1 && item.drawEnd > item.drawStart) {
      const m = fromTransform(o.transform);
      const k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
      const wd = waitDash(doc, (ownStroke ? o.stroke.width : a.lineWidth / k) * 0.55);
      for (const r of objectRings(o)) parts.push(`<path d="${r.d}" transform="${matrix}" fill="none" stroke="#9a9aa6" stroke-width="${wd.width.toFixed(2)}" stroke-linecap="round" stroke-dasharray="${wd.dash}"/>`);
    }
    if (draw <= 0) continue;
    // Colour in. Shapes above this one that are not coloured yet are cut out of
    // its paint, so colour never spills onto another shape (like a colouring book).
    // Wrong-colour fun: the silly paint before the real colour.
    if (item.silly && item.sillyColour && fill <= 0) {
      const from = item.pickStart + (item.guess ?? 0);
      if (t >= from && t < from + item.silly) {
        const ph = sillyPhase(t - from, item.sillyPaint!, item.sillyOops);
        const fillOnly: PathObject = { ...o, fill: { kind: 'solid', color: item.sillyColour }, stroke: { ...o.stroke, paint: { kind: 'none' } } };
        // Parts above it that are not coloured yet are cut out, like the real colour.
        const cut = occludersOf(o, t)
          .map((u) => `<path d="${toSvgPathData(u.geometry)}" transform="${toSvgMatrix(fromTransform(u.transform))}" fill="#000" fill-rule="${u.fillRule}"/>`)
          .join('');
        const fb = worldBounds(o);
        const whole = `<rect x="${(fb.minX - 10).toFixed(1)}" y="${(fb.minY - 10).toFixed(1)}" width="${(fb.maxX - fb.minX + 20).toFixed(1)}" height="${(fb.maxY - fb.minY + 20).toFixed(1)}" fill="#fff"/>`;
        const sid = `silly-${esc(o.id)}`;
        if (ph.phase === 'paint' && a.fillStyle === 'brush') {
          const sc = scribbleIn(doc, o);
          parts.push(`<mask id="${sid}" maskUnits="userSpaceOnUse"><path d="${paintedPath(sc, ph.f)}" fill="none" stroke="#fff" stroke-width="${sc.width.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>${cut}</mask><g mask="url(#${sid})">${objectMarkup(fillOnly)}</g>`);
        } else if (ph.phase !== 'go') {
          const op = ph.phase === 'paint' ? ph.f : ph.phase === 'wipe' ? 1 - ph.f : 1;
          parts.push(`<mask id="${sid}" maskUnits="userSpaceOnUse">${whole}${cut}</mask><g mask="url(#${sid})">${objectMarkup({ ...fillOnly, opacity: o.opacity * op })}</g>`);
        }
      }
    }
    if (fill > 0) {
      const fillOnly: PathObject = { ...o, stroke: { ...o.stroke, paint: { kind: 'none' } } };
      // Real brush: the painted colour picture of this shape, when it is ready.
      const ck = item.ink ? null : colourKey(doc, o);
      const usePic = !!pic && !ck && !item.ink && o.fill.kind !== 'none';
      if (usePic) picUsed = true;
      const fillBody = (opacity = o.opacity, extra = '') =>
        (ck && artImage(ck, `${opacity < 1 ? ` opacity="${opacity.toFixed(3)}"` : ''}${extra ? ` ${extra}` : ''}`)) ||
        (usePic && pictureFill(layer.id, o, `${opacity < 1 ? `opacity="${opacity.toFixed(3)}"` : ''}${extra ? ` ${extra}` : ''}`.trim())) ||
        objectMarkup(opacity === o.opacity ? fillOnly : { ...fillOnly, opacity }, extra || undefined);
      const occluders = occludersOf(o, t);
      const cut = occluders.map((u) => `<path d="${toSvgPathData(u.geometry)}" transform="${toSvgMatrix(fromTransform(u.transform))}" fill="#000" fill-rule="${u.fillRule}"/>`).join('');
      const fb = worldBounds(o);
      const maskRect = `<rect x="${(fb.minX - 10).toFixed(1)}" y="${(fb.minY - 10).toFixed(1)}" width="${(fb.maxX - fb.minX + 20).toFixed(1)}" height="${(fb.maxY - fb.minY + 20).toFixed(1)}" fill="#fff"/>`;
      // Colour look: real crayon or marker over the flat colour (not over Real brush pictures).
      const lookOv = (f: number) => {
        if (look === 'flat' || ck || usePic || o.fill.kind === 'none') return '';
        const sc = a.fillStyle === 'brush' ? scribbleIn(doc, o) : null;
        return lookOverlay(look, o, fillColor(o), sc ? paintedPath(sc, f) : null, sc ? sc.width : Math.min(doc.canvas.width, doc.canvas.height) * 0.03);
      };
      const masked = (body: string, white: string, key: string) => {
        if (!cut && !white) return body;
        const mid = `${key}-${esc(o.id)}`;
        parts.push(`<mask id="${mid}" maskUnits="userSpaceOnUse">${white || maskRect}${cut}</mask>`);
        return `<g mask="url(#${mid})">${body}</g>`;
      };
      if (fill >= 1) {
        // Fun: the part bounces when it is done.
        const bs = themeOf(doc).bounceFx ? bounceScale(t - item.fillEnd) : 1;
        const cx = (fb.minX + fb.maxX) / 2;
        const cy = (fb.minY + fb.maxY) / 2;
        const bounce = (m: string) => (bs === 1 ? m : `<g transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) scale(${bs.toFixed(4)}) translate(${(-cx).toFixed(1)} ${(-cy).toFixed(1)})">${m}</g>`);
        parts.push(bounce(masked(fillBody() + lookOv(1), '', 'cut')));
        // Neon: a part lights up bright for a moment when it is done.
        const lit = neonOn(doc) ? t - item.fillEnd : -1;
        if (lit >= 0 && lit < NEON_FLASH) {
          const k = 1 - lit / NEON_FLASH;
          parts.push(masked(objectMarkup({ ...fillOnly, fill: { kind: 'solid', color: '#ffffff' }, opacity: o.opacity * 0.7 * k * k }), '', 'lit'));
        }
        // Glitter shapes (and shiny picture parts) twinkle, shine once and pop stars.
        const shineAt = glitter && isGlitter(o) ? item.fillEnd : usePic && pic?.shine ? item.fillEnd : null;
        if (shineAt !== null) {
          const fx = glitterFx(o, shineAt, t);
          if (fx.inside) parts.push(masked(fx.inside, '', 'glcut'));
          glitterPops += fx.outside;
        }
      }
      else if (item.ink) {
        // A black part filled in with the pen while the lines are drawn.
        const sc = scribbleIn(doc, o);
        const stroke = `<path d="${paintedPath(sc, fill)}" fill="none" stroke="#fff" stroke-width="${sc.width.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`;
        parts.push(masked(fillBody(), stroke, 'ink'));
        const lines = a.startAfter ? doc.layers[a.startAfter] : undefined;
        const pa = hasDrawAnim(lines) ? lines.drawAnim : a;
        if (pa.pencil) tool = ownHand ? ownHandMarkup(doc, pointAlong(sc, fill), t) : penMarkup(pa, pointAlong(sc, fill), toolSize);
      } else if (a.fillStyle === 'fade') parts.push(masked(fillBody(o.opacity * fill) + (look === 'flat' || o.fill.kind === 'none' ? '' : `<g opacity="${fill.toFixed(3)}">${lookOv(1)}</g>`), '', 'cut'));
      else if (a.fillStyle === 'brush') {
        const sc = scribbleIn(doc, o);
        // Only the part of the brush path already travelled, ending exactly at the brush tip.
        // (A dash on the whole path went wrong: browsers restart the dash at each
        // sub-path, so the fill strokes showed colour far ahead of the brush.)
        const stroke = `<path d="${paintedPath(sc, fill)}" fill="none" stroke="#fff" stroke-width="${sc.width.toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/>`;
        parts.push(masked(fillBody() + lookOv(fill), stroke, 'paint'));
        tool = ownHand ? ownHandMarkup(doc, pointAlong(sc, fill), t) : brushMarkup(a, pointAlong(sc, fill), toolSize, fillColor(o), sc.width, colourTool);
      } else {
        const b = geometryBounds(o.geometry);
        const pad = 2;
        const cid = `wipe-${esc(o.id)}`;
        parts.push(
          `<clipPath id="${cid}" clipPathUnits="userSpaceOnUse"><rect x="${(b.minX - pad).toFixed(2)}" y="${(b.minY - pad).toFixed(2)}" width="${((b.maxX - b.minX + 2 * pad) * fill).toFixed(2)}" height="${(b.maxY - b.minY + 2 * pad).toFixed(2)}"/></clipPath>`,
          masked(fillBody(o.opacity, `clip-path="url(#${cid})"`), '', 'cut'),
        );
      }
    }
    // The outline: fully drawn, or partially along its length while drawing.
    const lineColor = ownStroke ? null : inkColour(doc, a.lineColor);
    // Synthetic lines keep a constant width however the shape is scaled.
    const m = fromTransform(o.transform);
    const lw = (a.lineWidth / (Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1)).toFixed(3);
    const keep = !a.colourOnly && (ownStroke || a.keepLines || fill < 1);
    if (!keep) continue;
    // Real brush: the painted line picture of this shape, shown along the line as it is drawn.
    const lk = a.colourOnly ? null : lineKey(doc, a, o);
    const lineArt = lk ? artImage(lk, o.opacity < 1 ? ` opacity="${o.opacity.toFixed(3)}"` : '') : null;
    if (lineArt) {
      if (draw >= 1) {
        parts.push(lineArt);
        continue;
      }
      const rings = objectRings(o);
      const total = rings.reduce((n, r) => n + r.length, 0) || 1;
      let remaining = draw * total;
      // The mask is a wide line along the part drawn so far (wide enough for the brush's rough edge).
      const wide = (Math.max(Number(lw), ownStroke ? o.stroke.width : 0) * 3 + 6 / (Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1)).toFixed(2);
      let reveal = '';
      for (const r of rings) {
        if (remaining <= 0) break;
        const f = Math.min(1, remaining / (r.length || 1));
        remaining -= r.length;
        reveal += `<path d="${r.d}" transform="${matrix}" fill="none" stroke="#fff" stroke-width="${wide}" stroke-linecap="butt" stroke-linejoin="round" pathLength="1" stroke-dasharray="${f.toFixed(5)} 2"/>`;
        if (f < 1 && a.pencil) tool = ownHand ? ownHandMarkup(doc, pointAlong(r, f), t) : penMarkup(a, pointAlong(r, f), toolSize);
      }
      const mid = `rbl-${esc(o.id)}`;
      parts.push(`<mask id="${mid}" maskUnits="userSpaceOnUse">${reveal}</mask><g mask="url(#${mid})">${lineArt}</g>`);
      continue;
    }
    if (draw >= 1) {
      if (ownStroke) parts.push(objectMarkup({ ...o, fill: { kind: 'none' } }));
      else
        for (const r of objectRings(o))
          parts.push(`<path d="${r.d}" transform="${matrix}" fill="none" stroke="${lineColor}" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round"/>`);
      continue;
    }
    const rings = objectRings(o);
    const total = rings.reduce((n, r) => n + r.length, 0) || 1;
    let remaining = draw * total;
    const strokeAttrs = ownStroke
      ? `stroke="${o.stroke.paint.kind === 'solid' ? inkColour(doc, o.stroke.paint.color) : '#000'}" stroke-width="${o.stroke.width}" stroke-linecap="round" stroke-linejoin="${o.stroke.join}"`
      : `stroke="${lineColor}" stroke-width="${lw}" stroke-linecap="round" stroke-linejoin="round"`;
    for (const r of rings) {
      if (remaining <= 0) break;
      const f = Math.min(1, remaining / (r.length || 1));
      remaining -= r.length;
      parts.push(`<path d="${r.d}" transform="${matrix}" fill="none" ${strokeAttrs} pathLength="1" stroke-dasharray="${f.toFixed(5)} 2"/>`);
      if (f < 1 && a.pencil) tool = ownHand ? ownHandMarkup(doc, pointAlong(r, f), t) : penMarkup(a, pointAlong(r, f), toolSize);
    }
  }

  if (last) settle(last.id, last.from);
  // A line shared with a neighbour stays there; a copy of the piece along the moving shape goes with it.
  for (const mv of moves) {
    if (mv.layerId === layer.id) continue;
    const lines = layer.objectIds.filter((id) => mv.shared.has(id) && carried.has(id));
    if (!lines.length) continue;
    const s = doc.objects[mv.id];
    const m = fromTransform(s.transform);
    const wide = Math.max(...lines.map((id) => doc.objects[id].stroke.width)) * 2.2;
    const mid = `mv-${esc(mv.id)}`;
    const scale = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
    parts.push(
      `<mask id="${mid}" maskUnits="userSpaceOnUse"><path d="${toSvgPathData(s.geometry)}" transform="${toSvgMatrix(m)}" fill="#fff" fill-rule="${s.fillRule}" stroke="#fff" stroke-width="${(wide / scale).toFixed(2)}" stroke-linejoin="round"/></mask>`,
      behind(mv, `<g data-move="" transform="${toSvgMatrix(mv.matrix)}"><g mask="url(#${mid})">${lines.map((id) => carried.get(id)).join('')}</g></g>`),
    );
  }

  // Between two lines the pen lifts and moves to where the next line starts, instead of vanishing.
  if (!tool && a.pencil && !a.colourOnly) {
    const seq = items.filter((i) => i.drawEnd > i.drawStart).sort((x, y) => x.drawStart - y.drawStart);
    for (let i = 1; i < seq.length; i++) {
      const prev = seq[i - 1];
      const next = seq[i];
      if (t < prev.drawEnd || t >= next.drawStart) continue;
      // Black parts after this line: the colour layer shows the pen filling them in.
      const ink = prev.inkAfter;
      if (ink && t < ink.end) break;
      const inkObj = ink ? doc.objects[ink.id] : undefined;
      const pr = objectRings(doc.objects[prev.objectId]);
      const nr = objectRings(doc.objects[next.objectId]);
      if (!pr.length || !nr.length) break;
      const from = inkObj ? pointAlong(scribbleIn(doc, inkObj), 1) : pointAlong(pr[pr.length - 1], 1);
      const to = pointAlong(nr[0], 0);
      const lineEnd = ink ? ink.end : prev.drawEnd;
      // A long wait (like "guess the picture"): the pen rests, then moves at the end.
      const moveFrom = next.drawStart - lineEnd > 1.5 ? next.drawStart - 0.8 : lineEnd;
      const f = ease(clamp01((t - moveFrom) / (next.drawStart - moveFrom)));
      // A small lift in the middle of the move.
      const p = lerp(from, to, f);
      tool = ownHand ? ownHandMarkup(doc, { x: p.x, y: p.y - Math.sin(f * Math.PI) * toolSize * 0.15 }, t) : penMarkup(a, { x: p.x, y: p.y - Math.sin(f * Math.PI) * toolSize * 0.15 }, toolSize);
      break;
    }
  }

  // While the picture talks, the pen or brush slides away, so the picture can move freely.
  if (talkOn(doc)) {
    /** The line was said after the shape was coloured (else after it was drawn). */
    const afterColour = (i: DrawItem) => i.fillEnd > i.fillStart && i.say!.start >= i.fillStart;
    /** From when to when the page is free for the picture and what the pen answers (a tickle is said under the brush). */
    const free = (i: DrawItem): [number, number] | null => {
      const under = !!i.say && afterColour(i) && i.say.start < i.fillEnd;
      if (!i.say || (under && !i.reply)) return null;
      return [(under ? i.reply!.start : (i.faceAt ?? i.say.start)) - SAY_GAP, (i.reply ?? i.say).end];
    };
    const it = items.find((i) => {
      const w = free(i);
      return !!w && t >= w[0] && t < w[1] + VOICE_PAD;
    });
    const o = it && doc.objects[it.objectId];
    if (it && o) {
      const coloured = afterColour(it);
      const rings = objectRings(o);
      const from = coloured ? (a.fillStyle === 'brush' ? pointAlong(scribbleIn(doc, o), 1) : null) : a.pencil && rings.length ? pointAlong(rings[rings.length - 1], 1) : null;
      const [goes, comes] = free(it)!;
      const out = ease(clamp01((t - goes) / 0.45));
      const back = ease(clamp01((comes + VOICE_PAD - t) / 0.4));
      // Only comes back when there is something left to do.
      const more = items.some((i) => (coloured ? i.fillStart : i.drawStart) >= comes && (coloured ? i.fillEnd > i.fillStart : i.drawEnd > i.drawStart));
      const away = more ? Math.min(out, back) : out;
      tool = '';
      if (from && away < 1) {
        const p = lerp(from, { x: Math.max(from.x, doc.canvas.width * 0.8), y: doc.canvas.height + toolSize * 2.5 }, away);
        tool = ownHand ? ownHandMarkup(doc, p, t) : coloured ? brushMarkup(a, p, toolSize, fillColor(o), scribbleIn(doc, o).width, colourTool) : penMarkup(a, p, toolSize);
      }
    }
  }

  // Palette and the brush going to pick each colour (drawn with the tools, above the frame).
  let paletteMarkup = '';
  if (a.palette) {
    const colouring = items.filter((i) => i.fillEnd > i.fillStart && !i.ink).sort((x, y) => x.pickStart - y.pickStart);
    if (colouring.length) {
      const first = colouring[0].pickStart;
      const last = colouring[colouring.length - 1].fillEnd;
      const appear = clamp01((t - (first - 0.4)) / 0.4) * (1 - clamp01((t - (last + 0.3)) / 0.5));
      if (appear > 0) {
        const pal = paletteFor(doc, items);
        const cur = colouring.find((i) => t >= i.pickStart && t < i.fillEnd);
        const curColor = cur ? fillColor(doc.objects[cur.objectId]).toLowerCase() : null;
        // Guessing game: the first part of the pick asks "what colour?" and tries a wrong colour.
        const g = cur?.guess ?? 0;
        const sl = cur?.silly ?? 0;
        const sillyFrom = cur ? cur.pickStart + g : 0;
        const pickFrom = sillyFrom + sl;
        const wrong = g && curColor ? wrongColour(pal.pos, curColor, colouring.indexOf(cur!), pal.r) : null;
        // Fun: the picked colour wiggles and splashes when the tool dips into it.
        let wiggle = 0;
        let splash = '';
        if (themeOf(doc).pickFx && cur && curColor && cur.fillStart > pickFrom) {
          const fx = pickFx(t - dipTime(cur));
          const well = pal.pos.get(curColor);
          if (fx && well) {
            wiggle = fx.wiggle;
            splash = splashMarkup(well, pal.r, fillColor(doc.objects[cur.objectId]), fx.splash, colouring.indexOf(cur));
          }
        }
        // Magic effects: sparkles burst out in the picked colour.
        if (magicPickOn(doc) && cur && curColor && cur.fillStart > pickFrom) {
          const well = pal.pos.get(curColor);
          if (well) splash += magicPickMarkup(well, pal.r, fillColor(doc.objects[cur.objectId]), t - dipTime(cur), colouring.indexOf(cur) + 1);
        }
        let game = '';
        if (cur && g && curColor) {
          const o = doc.objects[cur.objectId];
          const k = t - cur.pickStart;
          const wait = guessWait(doc);
          const u = toolSize;
          const rightDip = dipTime(cur);
          if (t < rightDip) {
            const m = fromTransform(o.transform);
            const lw = ((u * 0.2) / (Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1)).toFixed(2);
            const mx = toSvgMatrix(m);
            game += glowMarkup(objectRings(o).map((r) => `<path d="${r.d}" transform="${mx}" stroke-width="${lw}"/>`).join(''), k);
          }
          const b = worldBounds(o);
          const ask = { x: Math.min(doc.canvas.width - u, Math.max(u, (b.minX + b.maxX) / 2)), y: Math.max(u * 1.1, b.minY - u * 0.3) };
          game += askMarkup(ask, u, k, wait, rightDip - cur.pickStart);
          const words = guessWords(learnLang(doc));
          if (wrong) game += wrongMarkup(wrong, u, k - wait - WRONG_LEN * WRONG_DIP, WRONG_LEN * (1 - WRONG_DIP) + 0.15, words.wrong);
          game += rightMarkup(pal.pos.get(curColor)!, u, t - rightDip, cur.fillStart - rightDip + 0.5, words.right);
        }
        // A talking picture says no itself (and the cross would hide its face).
        if (cur && sl && !cur.jokeSay) {
          const ph = sillyPhase(t - sillyFrom, cur.sillyPaint!, cur.sillyOops);
          if (t >= sillyFrom && (ph.phase === 'oops' || ph.phase === 'wipe') && t < pickFrom + 0.2) {
            const k = t - sillyFrom - (sl - SILLY_OOPS - SILLY_WIPE);
            game += wrongMarkup(centerOf(doc.objects[cur.objectId]), toolSize, k, SILLY_OOPS + SILLY_WIPE, guessWords(learnLang(doc)).wrong);
          }
        }
        // Learn colours: the new colour's name pops up while the tool holds it.
        const hold = cur?.hold ?? 0;
        const holdBase = cur ? cur.fillStart - pickFrom - hold : 0;
        const holdAt = pickFrom + holdBase * 0.6;
        if (cur && hold && curColor) game += nameMarkup(doc, pal.pos.get(curColor)!, toolSize, t - holdAt, hold + 0.4, fillColor(doc.objects[cur.objectId]));
        // While the child guesses, the colour box must not show the answer.
        let shown = curColor;
        if (cur && g && t < dipTime(cur)) shown = wrong && t >= cur.pickStart + guessWait(doc) + WRONG_LEN * WRONG_DIP ? wrongKey(pal.pos, wrong) : null;
        if (cur && sl && cur.sillyColour && t >= sillyFrom && t < pickFrom) shown = t - sillyFrom > SILLY_GO * 0.62 ? cur.sillyColour : null;
        paletteMarkup = `<g opacity="${appear.toFixed(3)}">${pal.markup(shown, wiggle)}${splash}</g>`;
        if (cur && t < cur.fillStart && cur.fillStart > cur.pickStart) {
          // Travel: previous brush position → palette well (dip) → start of this shape's brush path.
          const idx = colouring.indexOf(cur);
          const prev = idx > 0 ? colouring[idx - 1] : null;
          const well = pal.pos.get(curColor!)!;
          const dipAt = { x: well.x, y: well.y - pal.r * 0.2 };
          const prevEnd = prev ? (a.fillStyle === 'brush' ? pointAlong(scribbleIn(doc, doc.objects[prev.objectId]), 1) : centerOf(doc.objects[prev.objectId])) : { x: well.x + pal.r * 4, y: well.y - pal.r * 6 };
          const to = a.fillStyle === 'brush' ? pointAlong(scribbleIn(doc, doc.objects[cur.objectId]), 0) : centerOf(doc.objects[cur.objectId]);
          const prevPaint = prev ? fillColor(doc.objects[prev.objectId]) : null;
          let p: Vec2;
          let paint: string | null = prevPaint;
          const sillyWell = sl && cur.sillyColour ? pal.pos.get(cur.sillyColour) : undefined;
          const curEnd = a.fillStyle === 'brush' ? pointAlong(scribbleIn(doc, doc.objects[cur.objectId]), 1) : centerOf(doc.objects[cur.objectId]);
          if (sl && t >= sillyFrom && t < pickFrom && sillyWell) {
            // Wrong-colour fun: dip into a silly colour, paint the part with it, "Oops!", wipe it away.
            const ph = sillyPhase(t - sillyFrom, cur.sillyPaint!, cur.sillyOops);
            const sDip = { x: sillyWell.x, y: sillyWell.y - pal.r * 0.2 };
            const start = g ? { x: (wrong ?? hoverPoint(doc, pal.pos, pal.r)).x, y: (wrong ?? hoverPoint(doc, pal.pos, pal.r)).y - pal.r * 1.4 } : prevEnd;
            if (ph.phase === 'go') {
              if (ph.f < 0.55) p = lerp(start, sDip, ease(ph.f / 0.55));
              else if (ph.f < 0.7) {
                const q = (ph.f - 0.55) / 0.15;
                p = { x: sDip.x, y: sDip.y + Math.sin(q * Math.PI) * pal.r * 0.5 };
                if (q > 0.5) paint = cur.sillyColour!;
              } else {
                p = lerp(sDip, to, ease((ph.f - 0.7) / 0.3));
                paint = cur.sillyColour!;
              }
            } else if (ph.phase === 'paint') {
              p = a.fillStyle === 'brush' ? pointAlong(scribbleIn(doc, doc.objects[cur.objectId]), ph.f) : centerOf(doc.objects[cur.objectId]);
              paint = cur.sillyColour!;
            } else {
              // Shake "no, no!" above the part (about twice a second, however long the picture talks).
              const shake = ph.phase === 'oops' ? Math.sin(ph.f * Math.PI * 2 * Math.round((cur.sillyOops ?? SILLY_OOPS) * 2.3)) * pal.r * 0.8 : 0;
              p = { x: curEnd.x + shake, y: curEnd.y - pal.r * 1.2 };
              // The brush answers as itself (see theme/friend.ts): the one on the page is away for that long.
              const r = cur.jokeReply;
              if (r) p = lerp(p, { x: Math.max(p.x, doc.canvas.width * 0.8), y: doc.canvas.height + toolSize * 2.5 }, ease(Math.min(clamp01((t - r.start + VOICE_PAD) / 0.35), clamp01((r.end + 0.15 - t) / 0.35))));
              paint = cur.sillyColour!;
            }
          } else if (g && t < sillyFrom) {
            // Thinking: the tool waits above the colour box, then tries a wrong colour and shakes "no".
            const wait = guessWait(doc);
            const k = t - cur.pickStart;
            const hover = hoverPoint(doc, pal.pos, pal.r);
            const wrongAt = wrong ?? hover;
            const wDip = { x: wrongAt.x, y: wrongAt.y - pal.r * 0.2 };
            if (k < wait) {
              const f = clamp01(k / Math.min(0.8, wait * 0.4));
              const h = lerp(prevEnd, hover, ease(f));
              p = { x: h.x + Math.sin(k * 2.5) * pal.r * 0.6 * f, y: h.y + Math.sin(k * 5) * pal.r * 0.25 * f };
            } else {
              const f = (k - wait) / WRONG_LEN;
              if (f < WRONG_REACH) p = lerp(hover, wDip, ease(f / WRONG_REACH));
              else if (f < WRONG_DIP + 0.1) {
                const q = (f - WRONG_REACH) / (WRONG_DIP + 0.1 - WRONG_REACH);
                p = { x: wDip.x, y: wDip.y + Math.sin(q * Math.PI) * pal.r * 0.5 };
                if (wrong && q > 0.5) paint = wrongKey(pal.pos, wrong);
              } else {
                const q = (f - WRONG_DIP - 0.1) / (0.9 - WRONG_DIP);
                p = { x: wDip.x + Math.sin(q * Math.PI * 4) * pal.r * 0.5, y: wDip.y - pal.r * 1.2 * ease(clamp01(q * 2)) };
                if (wrong) paint = wrongKey(pal.pos, wrong);
              }
            }
          } else {
            const from = sl ? { x: curEnd.x, y: curEnd.y - pal.r * 1.2 } : g ? (() => {
              const w = wrong ?? hoverPoint(doc, pal.pos, pal.r);
              return { x: w.x, y: w.y - pal.r * 1.4 };
            })() : prevEnd;
            if (g && wrong) paint = wrongKey(pal.pos, wrong);
            if (sl) paint = cur.sillyColour ?? paint;
            // A held colour: time stops at the end of the dip while the name shows.
            let u2 = t - pickFrom;
            let held = -1;
            if (hold) {
              if (t >= holdAt + hold) u2 -= hold;
              else if (t >= holdAt) {
                held = (t - holdAt) / hold;
                u2 = holdAt - pickFrom;
              }
            }
            const f = u2 / (cur.fillStart - pickFrom - hold);
            if (f < 0.45) p = lerp(from, dipAt, ease(f / 0.45));
            else if (f < 0.6) {
              // Dip into the paint: a small press down and up.
              const k = (f - 0.45) / 0.15;
              p = { x: dipAt.x, y: dipAt.y + Math.sin(k * Math.PI) * pal.r * 0.5 };
              if (k > 0.5) paint = curColor;
            } else {
              p = lerp(dipAt, to, ease((f - 0.6) / 0.4));
              paint = curColor;
            }
            if (held >= 0) {
              // Show the colour: lift the tool up and give it a little wave.
              const lift = Math.sin(held * Math.PI);
              p = { x: dipAt.x + Math.sin(held * Math.PI * 4) * pal.r * 0.4 * lift, y: dipAt.y - pal.r * 1.5 * lift };
              paint = curColor;
            }
          }
          tool = ownHand ? ownHandMarkup(doc, p, t) : brushMarkup(a, p, toolSize, paint, undefined, colourTool);
        }
        tool += game;
      }
    }
  }
  // Shapes: the part glows and its name pops up.
  let shapeFx = '';
  for (const i of items) {
    if (!i.shape || i.shapeAt === undefined) continue;
    const k = t - i.shapeAt;
    if (k < 0 || k > SHAPE_HOLD + 0.3) continue;
    const o = doc.objects[i.objectId];
    const m = fromTransform(o.transform);
    const w = ((toolSize * 0.2) / (Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1)).toFixed(2);
    const mx = toSvgMatrix(m);
    if (k < SHAPE_HOLD) shapeFx += glowMarkup(objectRings(o).map((r) => `<path d="${r.d}" transform="${mx}" stroke-width="${w}"/>`).join(''), k);
    const b = worldBounds(o);
    shapeFx += shapeLabelMarkup(doc, { x: (b.minX + b.maxX) / 2, y: b.minY - toolSize * 0.6 }, toolSize, k, SHAPE_HOLD + 0.3, i.shape);
  }
  // Counting: numbers pop on shapes as they are coloured, and stay until their colour is done.
  let badges = '';
  const counted = items.filter((i) => i.count);
  if (counted.length) {
    const lastOf = new Map<string, number>();
    const key = (i: DrawItem) => fillColor(doc.objects[i.objectId]).toLowerCase();
    for (const i of counted) {
      const k = [...lastOf.keys()].find((c) => sameColour(c, key(i), 28)) ?? key(i);
      lastOf.set(k, Math.max(lastOf.get(k) ?? 0, i.fillEnd));
    }
    for (const i of counted) {
      if (t < i.fillEnd) continue;
      const o = doc.objects[i.objectId];
      const end = [...lastOf].find(([c]) => sameColour(c, key(i), 28))?.[1] ?? i.fillEnd;
      const b = worldBounds(o);
      badges += badgeMarkup(centerOf(o), toolSize, i.count!, fillColor(o), t - i.fillEnd, end - i.fillEnd + COUNT_STAY, Math.min(b.maxX - b.minX, b.maxY - b.minY));
    }
  }
  const lookDefs = look === 'crayon' && parts.some((x) => x.includes('data-look="crayon"')) ? crayonDefs(Math.min(doc.canvas.width, doc.canvas.height)) : '';
  return { body: lookDefs + (picUsed && pic ? pictureDefs(layer.id, pic) : '') + parts.join('') + glitterPops + dotParts, tool: paletteMarkup + badges + shapeFx + tool };
}

/** A wrong colour to try in the guessing game: another well of the colour box (always the same for a step). */
function wrongColour(pos: Map<string, Vec2>, right: string, n: number, r: number): Vec2 | null {
  const at = pos.get(right);
  if (!at) return null;
  const seen: Vec2[] = [];
  for (const p of pos.values()) if (Math.hypot(p.x - at.x, p.y - at.y) > r && !seen.some((q) => q.x === p.x && q.y === p.y)) seen.push(p);
  return seen.length ? seen[(n * 5 + 3) % seen.length] : null;
}

/** The colour of the colour-box well at p. */
function wrongKey(pos: Map<string, Vec2>, p: Vec2): string | null {
  for (const [c, q] of pos) if (q.x === p.x && q.y === p.y) return c;
  return null;
}

/** Where the tool waits while the child thinks: above the colour box, towards the page. */
function hoverPoint(doc: ProjectDocument, pos: Map<string, Vec2>, r: number): Vec2 {
  const ps = [...pos.values()];
  const c = ps.reduce((s, p) => ({ x: s.x + p.x / ps.length, y: s.y + p.y / ps.length }), { x: 0, y: 0 });
  const dx = doc.canvas.width / 2 - c.x;
  const dy = doc.canvas.height / 2 - c.y;
  const d = Math.hypot(dx, dy) || 1;
  return { x: c.x + (dx / d) * r * 4, y: c.y + (dy / d) * r * 4 };
}

function centerOf(o: PathObject): Vec2 {
  const b = worldBounds(o);
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
}
