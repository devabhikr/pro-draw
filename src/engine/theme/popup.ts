/**
 * 3D pop-up ending: when the flat picture is done, it puffs up like a balloon toy, lifts
 * off the page with a shadow, tilts left and right and jumps (theme.popupFx).
 *
 * This file has the plain parts: which shapes belong to the toy, how the toy moves at a
 * time, and the maths that turns flat shapes into a soft height map. The WebGL drawing is in
 * services/popup3d.ts. Until that is ready (or when WebGL is missing) the flat picture stays,
 * so a video never has a hole in it.
 */
import type { Id, ProjectDocument } from '@/types/document';
import { hasDrawAnim } from '../animation/drawAnim';
import { layerShown } from '../document/groups';
import { worldBounds } from '../selection/geometry';
import { themeOf } from './theme';

/** Seconds from the start of the pop-up to the jump (the other end effects start here). */
export const POPUP_SHOW = 5.4;
/** Seconds the whole pop-up takes; after it the toy keeps swaying a little. */
export const POPUP_LEN = 7.6;
/** Seconds into it: the picture puffs up. */
export const POPUP_PUFF = 0.6;

export const popupOn = (doc: Pick<ProjectDocument, 'theme'>) => !!themeOf(doc).popupFx;

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

interface Toy {
  layers: ProjectDocument['layers'];
  canvas: ProjectDocument['canvas'];
  members: Set<Id>;
  box: Box;
}
const toys = new WeakMap<ProjectDocument['objects'], Toy>();

/** The shapes that become the toy: the whole picture, but not a sky or grass as big as the page. */
export function popupToy(doc: ProjectDocument): { members: Set<Id>; box: Box } | null {
  let toy = toys.get(doc.objects);
  if (!toy || toy.layers !== doc.layers || toy.canvas !== doc.canvas) {
    const members = new Set<Id>();
    const box: Box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    const stickers: Id[] = [];
    const { width, height } = doc.canvas;
    for (const lid of doc.layerOrder) {
      const l = doc.layers[lid];
      if (!l || l.type !== 'vector' || l.guide || !layerShown(doc, l)) continue;
      for (const id of l.objectIds) {
        const o = doc.objects[id];
        if (!o?.visible) continue;
        if (o.sticker) stickers.push(id);
        if (o.sticker || !hasDrawAnim(l)) continue;
        const b = worldBounds(o);
        if (b.maxX - b.minX >= width * 0.92 || b.maxY - b.minY >= height * 0.95) continue;
        members.add(id);
        box.minX = Math.min(box.minX, b.minX);
        box.minY = Math.min(box.minY, b.minY);
        box.maxX = Math.max(box.maxX, b.maxX);
        box.maxY = Math.max(box.maxY, b.maxY);
      }
    }
    // Stickers on the picture (eyes, a mouth) go along with it.
    if (members.size)
      for (const id of stickers) {
        const b = worldBounds(doc.objects[id]);
        if (b.minX >= box.minX && b.maxX <= box.maxX && b.minY >= box.minY && b.maxY <= box.maxY) members.add(id);
      }
    toy = { layers: doc.layers, canvas: doc.canvas, members, box };
    toys.set(doc.objects, toy);
  }
  return toy.members.size ? toy : null;
}

const withObjects = (doc: ProjectDocument, keep: (id: Id) => boolean): ProjectDocument => ({
  ...doc,
  objects: Object.fromEntries(Object.entries(doc.objects).map(([id, o]) => [id, keep(id) ? o : { ...o, visible: false }])),
});

/** The document with only the toy's shapes (for its picture). */
export function popupOnly(doc: ProjectDocument): ProjectDocument {
  const toy = popupToy(doc);
  return toy ? withObjects(doc, (id) => toy.members.has(id)) : doc;
}

// ---------------------------------------------------------------- ready or not

/** The parts of the document the toy is made from. */
type Source = Pick<ProjectDocument, 'objects' | 'layers' | 'theme' | 'canvas'>;
const same = (a: Source, b: Source) => a.objects === b.objects && a.layers === b.layers && a.theme === b.theme && a.canvas === b.canvas;
let ready: { source: Source; rest: ProjectDocument } | null = null;
let version = 0;
const listeners = new Set<() => void>();

/** Called by the 3D service when the toy for this document can be drawn (null: it cannot, keep the flat picture). */
export function setPopupReady(doc: ProjectDocument | null) {
  const toy = doc && popupToy(doc);
  ready = toy ? { source: doc, rest: withObjects(doc, (id) => !toy.members.has(id)) } : null;
  version++;
  listeners.forEach((l) => l());
}
export const isPopupReady = (doc: ProjectDocument) => !!ready && same(ready.source, doc);
export const popupVersion = () => version;
export const subscribePopup = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

/** While the toy is up: the document to draw flat behind it (without the toy's shapes), else null. */
export function popupRest(doc: ProjectDocument, start: number | null, t: number): ProjectDocument | null {
  if (start === null || t < start || !isPopupReady(doc)) return null;
  return { ...doc, objects: ready!.rest.objects };
}

// ---------------------------------------------------------------- how it moves

export interface PopupPose {
  /** How round it is (0 = flat paper, 1 = full balloon; it swings past 1 at first). */
  puff: number;
  /** 0 = drawn colours, 1 = shiny and lit. */
  lit: number;
  /** Above the page, and up the page, as a part of the picture's size. */
  z: number;
  y: number;
  /** Turns, in radians. */
  yaw: number;
  pitch: number;
  roll: number;
  /** Squash (+: wide and low, −: tall and thin). */
  squash: number;
  shadow: number;
  /** 0 to 1: how far it has moved to the size that fits the page. */
  settle: number;
}

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (a: number, b: number, t: number) => {
  const x = clamp((t - a) / (b - a));
  return x * x * (3 - 2 * x);
};
const spring = (t: number, f: number, d: number) => (t <= 0 ? 0 : 1 - Math.exp(-d * t) * Math.cos(f * t));
const bump = (x: number, at: number, w: number) => Math.exp(-(((x - at) / w) ** 2));

/** The toy `e` seconds into the pop-up. */
export function popupPose(e: number): PopupPose {
  const P = POPUP_PUFF;
  const lift = Math.max(0, spring(e - P - 0.25, 5, 3));
  const on = ease(P + 1.2, P + 1.9, e);
  // Big swings first, then a soft sway for as long as the video lasts.
  const calm = 1 - 0.6 * ease(POPUP_SHOW + 1.2, POPUP_LEN, e);
  const k = e - P - 1.2;
  const j = e - POPUP_SHOW + 0.35;
  const air = j > 0.28 && j < 0.88 ? Math.sin((Math.PI * (j - 0.28)) / 0.6) : 0;
  const crouch = e < P ? 0 : bump(j, 0.18, 0.11) + 0.85 * bump(j, 0.95, 0.1);
  const wake = Math.sin(e * 38) * 0.03 * ease(0, 0.45, e) * (1 - ease(P, P + 0.3, e));
  return {
    puff: Math.max(0, spring(e - P, 9, 3.6)) * (1 + 0.1 * air),
    lit: ease(P - 0.05, P + 0.35, e),
    z: lift * 0.16 + air * 0.12,
    y: lift * 0.02 + air * 0.17 - crouch * 0.04,
    yaw: 0.62 * Math.sin(k * 1.75) * on * calm,
    pitch: -0.14 * ease(P, P + 1.3, e) + 0.09 * Math.sin(k * 1.2) * on * calm,
    roll: wake + 0.045 * Math.sin(k * 1.75 + 0.6) * on,
    squash: 0.13 * crouch - 0.07 * air + 0.012 * Math.sin(e * 5) * on,
    shadow: ease(P - 0.1, P + 0.4, e),
    settle: ease(P, P + 1.2, e),
  };
}

// ---------------------------------------------------------------- flat shape → soft height

/** Cells of `mask` (w × h) plus every hole that the outside cannot reach. */
export function fillHoles(mask: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h).fill(1);
  const stack: number[] = [];
  const visit = (i: number) => {
    if (out[i] && !mask[i]) {
      out[i] = 0;
      stack.push(i);
    }
  };
  for (let x = 0; x < w; x++) visit(x), visit((h - 1) * w + x);
  for (let y = 0; y < h; y++) visit(y * w), visit(y * w + w - 1);
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    if (x > 0) visit(i - 1);
    if (x < w - 1) visit(i + 1);
    if (i >= w) visit(i - w);
    if (i < w * (h - 1)) visit(i + w);
  }
  return out;
}

/** Three quick box blurs (close to a round blur) with radius r, in cells. */
export function softBlur(a: ArrayLike<number>, w: number, h: number, r: number): Float32Array {
  let src = Float32Array.from(a);
  const pass = (n: number, lines: number, step: number, line: number) => {
    const o = new Float32Array(w * h);
    for (let l = 0; l < lines; l++) {
      const b = l * line;
      let sum = 0;
      for (let i = -r; i < n; i++) {
        if (i + r < n) sum += src[b + (i + r) * step];
        if (i - r - 1 >= 0) sum -= src[b + (i - r - 1) * step];
        if (i >= 0) o[b + i * step] = sum / (2 * r + 1);
      }
    }
    src = o;
  };
  for (let k = 0; k < 3; k++) {
    pass(w, h, 1, w);
    pass(h, w, w, 1);
  }
  return src;
}

/**
 * Pillow: the height of a soap film blown up over the shape, in cells. The square root
 * makes a circle into half a ball. Outside the shape it is 0.
 */
export function pillow(mask: Uint8Array, w: number, h: number): Float32Array {
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  const cells: number[] = [];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++)
      if (mask[y * w + x]) {
        cells.push(y * w + x);
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  const u = new Float32Array(w * h);
  if (!cells.length) return u;
  // Over-relaxation, tuned to the narrow side of the shape.
  const d = Math.max(4, Math.min(x1 - x0, y1 - y0) + 2);
  const omega = 2 / (1 + Math.sin(Math.PI / d));
  const rounds = Math.min(400, Math.ceil(d * 1.6) + 8);
  const odd = (i: number) => ((i % w) + Math.floor(i / w)) & 1;
  const halves = [Int32Array.from(cells.filter((i) => !odd(i))), Int32Array.from(cells.filter(odd))];
  for (let k = 0; k < rounds; k++) for (const half of halves) for (const i of half) u[i] += omega * ((u[i - 1] + u[i + 1] + u[i - w] + u[i + w] + 4) / 4 - u[i]);
  return u.map((v) => Math.sqrt(Math.max(0, v)));
}

export interface PartMask {
  mask: Uint8Array;
  area: number;
}

/**
 * Heights of the whole toy, in cells. `outline` is the picture with its holes filled; its rim
 * (the outline, `rim` cells) stays low, so the black line does not smear over the round sides.
 * Each part (bottom to top) is its own pillow; small parts that lie on another one (a cheek,
 * a heart) sit on top of it instead of cutting a hole.
 */
export function* popupHeights(outline: Uint8Array, parts: PartMask[], w: number, h: number, rim: number): Generator<void, Float32Array> {
  const near = softBlur(outline, w, h, Math.max(1, Math.round(rim * 0.8)));
  const core = Uint8Array.from(near, (v, i) => (outline[i] && v > 0.93 ? 1 : 0));
  yield;
  const base = pillow(core, w, h);
  const out = base.map((v) => v * (parts.length ? 0.26 : 0.45));
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (p.area < 12) continue;
    yield;
    const own = Uint8Array.from(p.mask, (v, c) => (v && core[c] ? 1 : 0));
    for (let j = i + 1; j < parts.length; j++) {
      const q = parts[j];
      let shared = 0;
      for (let c = 0; c < q.mask.length; c++) if (q.mask[c] && p.mask[c]) shared++;
      const detail = q.area < p.area * 0.35 && shared > q.area * 0.8;
      if (shared && !detail) for (let c = 0; c < own.length; c++) if (q.mask[c]) own[c] = 0;
    }
    const up = pillow(own, w, h);
    for (let c = 0; c < out.length; c++) out[c] += up[c] * 0.5;
  }
  yield;
  const soft = softBlur(out, w, h, 1);
  const plate = Math.max(w, h) * 0.003;
  // A thin plate that goes a little past the outline: the drawing's own edge cuts it cleanly.
  return soft.map((v, i) => (near[i] > 0.001 ? v + plate : 0));
}
