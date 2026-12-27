/**
 * Fun animations for kids' videos (from the video theme):
 * - when a colour is picked: it wiggles, paint splashes out with sparkles, and a pop sound plays;
 * - at the end: the picture bounces, confetti falls, stars pop, big "Well done!" text
 *   jumps in, with a ta-da and clapping.
 * Everything is worked out from the time, so play, scrub and video export match.
 */
import type { AudioClip, PathObject, ProjectDocument, Vec2 } from '@/types/document';
import { drawAnimTotal, drawSchedule, hasDrawAnim, insideRings, objectRings, picturePause, sameColour, type DrawItem } from '../animation/drawAnim';
import { pictureGameMarkup, pictureWait } from './picture';
import { talkEnd, talkSounds } from '../story/talk';
import { friendPops } from '../story/friend';
import { friendMarkup } from './friend';
import { SILLY_OOPS, SILLY_WIPE, sillyOn } from './silly';
import { SHAPE_RECAP_PER, shapeRecapLen, shapeRecapMarkup, shapesOn, type ShapeKind } from './shapes';
import { guessClips, guessVoiceOn, guessWait, WRONG_DIP, WRONG_LEN } from './guess';
import { voiceLength } from '../story/story';
import { guessCardMarkup } from './guessCard';
import { COUNT_RECAP_PER, countOn, countRecapLen, countRecapMarkup } from './count';
import { nameTraceEnd, nameTraceMarkup } from './nameTrace';
import { POPUP_LEN, POPUP_PUFF, POPUP_SHOW, popupOn, popupToy } from './popup';
import { learnLang, learnOn, recapLen, recapMarkup, recapPer } from './learn';
import { colourVoice, sayNamesOn } from './colourVoice';
import { colorOfPaint } from '@/stores/toolStore';
import { isShiny, SHINY } from '../rendering/shinyTextures';
import { layerShown } from '../document/groups';
import { fromTransform, toSvgMatrix } from '../math/matrix';
import { toSvgPathData } from '../paths/pathOps';
import { worldBounds } from '../selection/geometry';
import { KID_COLOURS, STAR, themeOf } from './theme';
import { DONE_LEN, fireworkBursts, MAGIC_FINISH_LEN, magicDoneMarkup, magicDoneOn, magicFinishMarkup, magicFinishOn, magicPickOn } from './magic';

/** Seconds the end show lasts. */
export const FINISH_LEN = 3.2;
/** Seconds after the picture is done before the end show starts. */
const FINISH_DELAY = 0.3;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const n2 = (v: number) => v.toFixed(1);

function rng(seed: number) {
  let h = seed >>> 0 || 1;
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

/** Where the picture is finished and the end show starts, or null when it is off. */
export function finishStart(doc: ProjectDocument): number | null {
  if (!themeOf(doc).finishFx) return null;
  const total = drawAnimTotal(doc);
  return total <= 0 ? null : showAt(doc, total);
}

/** When the end effects start: after the "we learned colours" and "let's count" cards, and at the jump of the 3D pop-up, when there are some. */
function showAt(doc: ProjectDocument, total: number): number {
  const p = popupStart(doc);
  return p === null ? total + FINISH_DELAY + cardsLen(doc) : p + POPUP_SHOW;
}

/** When the finished picture starts to pop up in 3D (after the end cards, the happy dance and the written name), or null when it is off. */
export function popupStart(doc: ProjectDocument): number | null {
  if (!popupOn(doc)) return null;
  const total = drawAnimTotal(doc);
  if (total <= 0 || !popupToy(doc)) return null;
  return Math.max(total + FINISH_DELAY + cardsLen(doc), talkEnd(doc), nameTraceEnd(doc));
}

/** Seconds of end cards (learned colours, then counting). */
function cardsLen(doc: ProjectDocument): number {
  const r = recapOf(doc);
  const c = countRecapOf(doc);
  const sr = shapeRecapOf(doc);
  return (r ? recapLen(r.colours.length, recapPer(doc)) : 0) + (c ? countRecapLen(c.groups.length) : 0) + (sr ? shapeRecapLen(sr.kinds.length) : 0);
}

/** Wrong-colour fun: when each "Oops!" and wipe happens. */
export function sillyTimes(doc: ProjectDocument): { oops: number; wipe: number }[] {
  if (!sillyOn(doc) && !doc.story?.talk?.joke) return [];
  const out: { oops: number; wipe: number }[] = [];
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) {
      if (!it.silly) continue;
      const end = it.pickStart + (it.guess ?? 0) + it.silly;
      out.push({ oops: end - (it.sillyOops ?? SILLY_OOPS) - SILLY_WIPE, wipe: end - SILLY_WIPE });
    }
  }
  return out.sort((a, b) => a.oops - b.oops);
}

/** Shapes: the named shapes in the order they show, with when. */
export function namedShapes(doc: ProjectDocument): { kind: ShapeKind; at: number }[] {
  if (!shapesOn(doc)) return [];
  const out: { kind: ShapeKind; at: number }[] = [];
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) if (it.shape && it.shapeAt !== undefined) out.push({ kind: it.shape, at: it.shapeAt });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Shapes: when the "Shapes we drew!" card starts (after the colour and count cards). */
export function shapeRecapOf(doc: ProjectDocument): { start: number; kinds: ShapeKind[] } | null {
  const ns = namedShapes(doc);
  const total = drawAnimTotal(doc);
  if (!ns.length || total <= 0) return null;
  const r = recapOf(doc);
  const c = countRecapOf(doc);
  return { start: total + FINISH_DELAY + (r ? recapLen(r.colours.length, recapPer(doc)) : 0) + (c ? countRecapLen(c.groups.length) : 0), kinds: ns.map((n) => n.kind) };
}

/** When the end show and the end cards are over (0 when there are none). */
export const finishEnd = (doc: ProjectDocument) => {
  const s = finishStart(doc);
  const total = drawAnimTotal(doc);
  const cards = cardsLen(doc);
  const c = cheerAt(doc);
  const rb = rainbowStart(doc);
  const m = magicStart(doc);
  const p = popupStart(doc);
  return Math.max(p === null ? 0 : p + POPUP_LEN, s === null ? 0 : s + FINISH_LEN, cards && total > 0 ? total + FINISH_DELAY + cards : 0, c === null ? 0 : c + CHEER_LEN, rb === null ? 0 : rb + RAINBOW_LEN, m === null ? 0 : m + MAGIC_FINISH_LEN);
};

// ---------------------------------------------------------------- magic effects

/** When the magic end show (confetti cannons, fireworks) starts, or null when it is off. */
export function magicStart(doc: ProjectDocument): number | null {
  if (!magicFinishOn(doc)) return null;
  const total = drawAnimTotal(doc);
  if (total <= 0) return null;
  return showAt(doc, total);
}

/** Parts that get a star pop when coloured: where, how big and when. */
const doneCache = new WeakMap<ProjectDocument, { x: number; y: number; size: number; at: number }[]>();
export function magicDoneSpots(doc: ProjectDocument): { x: number; y: number; size: number; at: number }[] {
  if (!magicDoneOn(doc)) return [];
  const hit = doneCache.get(doc);
  if (hit) return hit;
  const out: { x: number; y: number; size: number; at: number }[] = [];
  const u = Math.min(doc.canvas.width, doc.canvas.height);
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) {
      const o = doc.objects[it.objectId];
      if (!o || !o.visible || it.fillEnd <= it.fillStart || o.sticker) continue;
      const b = worldBounds(o);
      const size = Math.max(u * 0.2, Math.min(u * 0.45, Math.sqrt((b.maxX - b.minX) * (b.maxY - b.minY))));
      out.push({ x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2, size, at: it.fillEnd });
    }
  }
  // Parts that finish together get one star pop.
  const one = out.sort((a, b) => a.at - b.at).filter((p, i, a) => i === 0 || p.at - a[i - 1].at > 0.12);
  doneCache.set(doc, one);
  return one;
}

/** Magic effects drawn over everything at time t (star pops, end show). */
export function magicMarkup(doc: ProjectDocument, t: number): string {
  let out = '';
  magicDoneSpots(doc).forEach((s, i) => {
    if (t >= s.at && t < s.at + DONE_LEN) out += magicDoneMarkup(s.x, s.y, s.size, t - s.at, i + 1);
  });
  const m = magicStart(doc);
  if (m !== null && t >= m) out += magicFinishMarkup(doc.canvas.width, doc.canvas.height, t - m);
  return out;
}

// ---------------------------------------------------------------- rainbow sweep and bounce

/** Seconds the rainbow takes to cross the picture. */
export const RAINBOW_LEN = 2.4;
/** Seconds a finished part bounces. */
export const BOUNCE_LEN = 0.55;
const RAINBOW = ['#ff3b3b', '#ff9a1f', '#ffe11f', '#3fd13f', '#1fa2ff', '#7a4bff', '#e04bff'];

/** When the rainbow starts: with the end show, or just after the picture (and end cards) is done; null when off. */
export function rainbowStart(doc: ProjectDocument): number | null {
  if (!themeOf(doc).rainbowFx) return null;
  const total = drawAnimTotal(doc);
  if (total <= 0) return null;
  return showAt(doc, total);
}

/** Size of a part's bounce at `k` seconds after it is done (1 = normal size). */
export function bounceScale(k: number): number {
  if (k < 0 || k >= BOUNCE_LEN) return 1;
  const p = k / BOUNCE_LEN;
  // Up, a little down, settle.
  return 1 + 0.14 * Math.sin(p * Math.PI * 2.2) * (1 - p) ** 1.6;
}

/** The rainbow: a band of colours moving across the coloured parts of the picture. */
export function rainbowMarkup(doc: ProjectDocument, t: number): string {
  const s = rainbowStart(doc);
  if (s === null || t < s || t > s + RAINBOW_LEN) return '';
  const p = (t - s) / RAINBOW_LEN;
  const { width: W, height: H } = doc.canvas;
  // Only over the coloured shapes.
  let shapes = '';
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    for (const oid of l.objectIds) {
      const o = doc.objects[oid];
      if (!o || !o.visible || o.fill.kind === 'none' || o.sticker) continue;
      shapes += `<path d="${toSvgPathData(o.geometry)}" transform="${toSvgMatrix(fromTransform(o.transform))}" fill-rule="${o.fillRule}"/>`;
    }
  }
  if (!shapes) return '';
  const band = W * 0.55;
  const x = -band + p * (W + band * 2) - band / 2;
  const fade = Math.min(1, p / 0.12, (1 - p) / 0.12);
  const stops = RAINBOW
    .map((c, i, a) => `<stop offset="${(i / (a.length - 1)).toFixed(3)}" stop-color="${c}"/>`)
    .join('');
  return (
    `<g class="fun-rainbow" pointer-events="none"><defs>` +
    `<linearGradient id="fun-rainbow-g" gradientUnits="userSpaceOnUse" x1="${n2(x)}" y1="0" x2="${n2(x + band)}" y2="${n2(band * 0.35)}">` +
    `<stop offset="0" stop-color="${RAINBOW[0]}" stop-opacity="0"/>${stops}<stop offset="1" stop-color="${RAINBOW[6]}" stop-opacity="0"/></linearGradient>` +
    `<mask id="fun-rainbow-m" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><g fill="#fff">${shapes}</g></mask></defs>` +
    `<rect width="${W}" height="${H}" fill="url(#fun-rainbow-g)" mask="url(#fun-rainbow-m)" opacity="${(0.62 * fade).toFixed(3)}" style="mix-blend-mode:color"/>` +
    `<rect width="${W}" height="${H}" fill="url(#fun-rainbow-g)" mask="url(#fun-rainbow-m)" opacity="${(0.18 * fade).toFixed(3)}" style="mix-blend-mode:screen"/></g>`
  );
}

// ---------------------------------------------------------------- sound effects

/** The kids' cheer ("Yay!" with clapping), made once with the free Kokoro voices. */
export const CHEER_SRC = 'sounds/cheer.mp3';
export const CHEER_LEN = 2.6;

/** When the kids cheer: just after the picture (and any end cards) is done, or null when off. */
export function cheerAt(doc: ProjectDocument): number | null {
  if (!themeOf(doc).cheerSfx) return null;
  const total = drawAnimTotal(doc);
  if (total <= 0) return null;
  return (showAt(doc, total)) + 0.2;
}

/** Joins time spans that are less than `gap` apart. */
function joinSpans(spans: [number, number][], gap: number): [number, number][] {
  const out: [number, number][] = [];
  for (const s of [...spans].filter(([a, b]) => b - a > 0.02).sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && s[0] - last[1] <= gap) last[1] = Math.max(last[1], s[1]);
    else out.push([s[0], s[1]]);
  }
  return out;
}

/** Sound effects that follow the drawing: pencil scratch while lines draw, a pop as each part is coloured. */
export function drawSfxTimes(doc: ProjectDocument): { scratch: [number, number][]; marker: boolean; pops: number[] } {
  const t = themeOf(doc);
  const lines: [number, number][] = [];
  const pops: number[] = [];
  let marker = false;
  if (!t.scratchSfx && !t.fillPopSfx) return { scratch: [], marker, pops };
  // "Add drawing sounds" in the Sound panel already makes a scratch sound: don't play two.
  const ownScratch = !!doc.audio?.clips.some((c) => c.auto && (c.src === 'sfx:pencil' || c.src === 'sfx:marker'));
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    if (l.drawAnim.pen === 'marker') marker = true;
    for (const it of drawSchedule(doc, l).items) {
      if (t.scratchSfx && !ownScratch && it.drawEnd > it.drawStart) lines.push([it.drawStart, it.drawEnd]);
      if (t.fillPopSfx && it.fillEnd > it.fillStart) pops.push(it.fillEnd);
    }
  }
  // Parts that finish together get one pop.
  const one = [...pops].sort((a, b) => a - b).filter((p, i, a) => i === 0 || p - a[i - 1] > 0.12);
  return { scratch: joinSpans(lines, 0.15), marker, pops: one };
}

/** Counting: each counted colour with how many shapes, in the order they are first coloured. */
export function countGroups(doc: ProjectDocument): { colour: string; n: number; at: number[] }[] {
  if (!countOn(doc)) return [];
  const out: { colour: string; n: number; at: number[]; first: number }[] = [];
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) {
      const o = doc.objects[it.objectId];
      if (!it.count || !o) continue;
      const c = colorOfPaint(o.fill, '#888888').toLowerCase();
      let g = out.find((x) => sameColour(x.colour, c, 28));
      if (!g) out.push((g = { colour: c, n: it.countOf!, at: [], first: it.fillEnd }));
      g.at.push(it.fillEnd);
      g.first = Math.min(g.first, it.fillEnd);
    }
  }
  return out.sort((a, b) => a.first - b.first).map(({ colour, n, at }) => ({ colour, n, at: at.sort((x, y) => x - y) }));
}

/** Counting: when the "let's count" card starts (after the learned colours card). */
export function countRecapOf(doc: ProjectDocument): { start: number; groups: { colour: string; n: number }[] } | null {
  const gs = countGroups(doc);
  const total = drawAnimTotal(doc);
  if (!gs.length || total <= 0) return null;
  const r = recapOf(doc);
  return { start: total + FINISH_DELAY + (r ? recapLen(r.colours.length, recapPer(doc)) : 0), groups: gs };
}

/** Moment the brush dips into a colour, as a fraction of the pick time (matches drawAnim). */
export const DIP_AT = 0.52;

/** Times the tool dips into a colour of the colour box (for pop sounds). */
export function pickTimes(doc: ProjectDocument): number[] {
  if (!themeOf(doc).pickFx) return [];
  const out: number[] = [];
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (!hasDrawAnim(l) || !l.drawAnim.palette || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) if (it.fillEnd > it.fillStart && it.fillStart > it.pickStart) out.push(dipTime(it));
  }
  return out.sort((a, b) => a - b);
}

/** Times the tool dips into a colour of the colour box, for the magic sparkle (whatever pickFx is). */
export function magicPickTimes(doc: ProjectDocument): number[] {
  const out: number[] = [];
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (!hasDrawAnim(l) || !l.drawAnim.palette || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) if (it.fillEnd > it.fillStart && it.fillStart > it.pickStart) out.push(dipTime(it));
  }
  return out.sort((a, b) => a - b);
}

/** When the tool dips into the right colour (after the guessing game's part, if any). */
export const dipTime = (it: DrawItem) => {
  const from = it.pickStart + (it.guess ?? 0) + (it.silly ?? 0);
  return from + (it.fillStart - from - (it.hold ?? 0)) * DIP_AT;
};

/** Learn colours: when the tool starts holding up a new colour (its name shows then). */
export const holdTime = (it: DrawItem) => {
  const from = it.pickStart + (it.guess ?? 0) + (it.silly ?? 0);
  return from + (it.fillStart - from - (it.hold ?? 0)) * 0.6;
};

/** Learn colours: the new colours in the order they are first picked, with when their names show. */
export function learnedColours(doc: ProjectDocument): { colour: string; at: number }[] {
  if (!learnOn(doc)) return [];
  const out: { colour: string; at: number }[] = [];
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (!hasDrawAnim(l) || !l.drawAnim.palette || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) {
      const o = doc.objects[it.objectId];
      if (it.hold && o) out.push({ colour: colorOfPaint(o.fill, '#888888').toLowerCase(), at: holdTime(it) });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Learn colours: when the end recap starts and its colours (null when there is none). */
export function recapOf(doc: ProjectDocument): { start: number; colours: string[] } | null {
  const cs = learnedColours(doc);
  const total = drawAnimTotal(doc);
  return cs.length && total > 0 ? { start: total + FINISH_DELAY, colours: cs.map((c) => c.colour) } : null;
}

/**
 * Guessing game sounds: a tick for each count-down number, a buzz on the wrong colour, a happy chime on the right one.
 * `asks`: each question (its shape, colour and whether the step already has its own story voice line).
 */
export function guessSoundTimes(doc: ProjectDocument): { tick: number[]; wrong: number[]; right: number[]; asks: { at: number; colour: string; ownLine: boolean }[] } {
  const out = { tick: [] as number[], wrong: [] as number[], right: [] as number[], asks: [] as { at: number; colour: string; ownLine: boolean }[] };
  const wait = guessWait(doc);
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (!hasDrawAnim(l) || !l.drawAnim.palette || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) {
      if (!it.guess) continue;
      for (let i = 0; i < wait; i++) out.tick.push(it.pickStart + i);
      out.wrong.push(it.pickStart + wait + WRONG_LEN * WRONG_DIP);
      out.right.push(dipTime(it));
      out.asks.push({ at: it.pickStart, colour: colorOfPaint(doc.objects[it.objectId].fill, '#888888'), ownLine: voiceLength(doc, it.objectId) > 0 });
    }
  }
  return out;
}

/** How the picked colour moves `since` seconds after the dip: wiggle angle and splash progress. */
export function pickFx(since: number): { wiggle: number; splash: number } | null {
  if (since < -0.05 || since > 0.8) return null;
  const s = Math.max(0, since);
  return { wiggle: 14 * Math.sin(s * 34) * Math.exp(-s * 5), splash: clamp01(s / 0.7) };
}

/** Paint drops and sparkles bursting out of a colour at `p`, progress f (0..1). */
export function splashMarkup(p: Vec2, r: number, colour: string, f: number, seed: number): string {
  if (f <= 0 || f >= 1) return '';
  const rand = rng(seed * 7919 + 13);
  const fade = 1 - f;
  let out = '';
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI / 2 + (rand() - 0.5) * Math.PI * 1.3;
    const v = r * (1.6 + rand() * 1.8);
    const d = v * (1 - (1 - f) ** 2);
    const x = p.x + Math.cos(a) * d;
    // Drops fly out and fall back a little.
    const y = p.y + Math.sin(a) * d + r * 2.2 * f * f;
    out += `<circle cx="${n2(x)}" cy="${n2(y)}" r="${n2(r * (0.16 + rand() * 0.16) * (1 - f * 0.5))}" fill="${colour}" opacity="${fade.toFixed(3)}"/>`;
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + rand();
    const d = r * (1.2 + 1.4 * f);
    const k = Math.sin(Math.PI * f);
    out += STAR(p.x + Math.cos(a) * d, p.y - r * 0.6 + Math.sin(a) * d, r * 0.38 * k, i * 20, '#ffe14d');
  }
  return `<g class="fun-splash" pointer-events="none">${out}</g>`;
}

/** Scale of the picture at time t (a happy bounce when it is finished), around the page centre. */
export function finishScale(doc: ProjectDocument, t: number): number {
  const s = finishStart(doc);
  // In 3D the picture jumps instead.
  if (s === null || t < s || t > s + 0.9 || popupOn(doc)) return 1;
  const p = (t - s) / 0.9;
  return 1 + 0.06 * Math.sin(p * Math.PI * 2) * (1 - p);
}

/** Confetti, popping stars and the big text, drawn over everything at time t. */
export function finishMarkup(doc: ProjectDocument, t: number): string {
  const r = recapOf(doc);
  const c = countRecapOf(doc);
  const gp = picturePause(doc);
  return friendMarkup(doc, t) + rainbowMarkup(doc, t) + nameTraceMarkup(doc, t) + (gp ? pictureGameMarkup(doc, gp.drawFrom, gp.at, t) : '') + (r ? recapMarkup(doc, r.colours, t - r.start) : '') + (c ? countRecapMarkup(doc, c.groups, t - c.start) : '') + shapeCard(doc, t) + guessCardMarkup(doc, t) + magicMarkup(doc, t) + finishShowMarkup(doc, t);
}

function shapeCard(doc: ProjectDocument, t: number): string {
  const sr = shapeRecapOf(doc);
  return sr ? shapeRecapMarkup(doc, sr.kinds, t - sr.start) : '';
}

function finishShowMarkup(doc: ProjectDocument, t: number): string {
  const s = finishStart(doc);
  if (s === null || t < s) return '';
  const e = t - s;
  const { width: W, height: H } = doc.canvas;
  const u = Math.min(W, H);
  const rand = rng(42);
  let out = '';
  // Confetti falls from the top and is gone at the end of the show.
  const gone = clamp01((e - (FINISH_LEN - 0.6)) / 0.6);
  if (gone < 1) {
    for (let i = 0; i < 70; i++) {
      const x0 = rand() * W;
      const delay = rand() * 0.8;
      const speed = H * (0.35 + rand() * 0.35);
      const sway = u * (0.01 + rand() * 0.03);
      const spin = 200 + rand() * 500;
      const c = KID_COLOURS[i % KID_COLOURS.length];
      const w = u * (0.008 + rand() * 0.01);
      const k = e - delay;
      if (k < 0) continue;
      const y = -u * 0.03 + speed * k;
      if (y > H + u * 0.05) continue;
      const x = x0 + Math.sin(k * 5 + i) * sway;
      const shape = i % 3 === 0 ? `<circle r="${n2(w * 0.6)}" fill="${c}"/>` : `<rect x="${n2(-w / 2)}" y="${n2(-w * 0.8)}" width="${n2(w)}" height="${n2(w * 1.6)}" fill="${c}"/>`;
      out += `<g transform="translate(${n2(x)} ${n2(y)}) rotate(${n2(k * spin)}) scale(1 ${Math.cos(k * 6 + i).toFixed(2)})" opacity="${(1 - gone).toFixed(3)}">${shape}</g>`;
    }
  }
  // Stars pop around the picture, one after another, and twinkle.
  const spots: [number, number][] = [
    [0.18, 0.3],
    [0.82, 0.28],
    [0.12, 0.7],
    [0.88, 0.68],
    [0.3, 0.12],
    [0.7, 0.14],
  ];
  spots.forEach(([fx, fy], i) => {
    const k = e - 0.25 - i * 0.12;
    if (k < 0) return;
    const pop = k < 0.3 ? Math.sin((k / 0.3) * Math.PI * 0.75) * 1.25 : 1 + 0.08 * Math.sin(k * 9 + i);
    out += STAR(W * fx, H * fy, u * 0.045 * pop, i * 12 + k * 40, KID_COLOURS[(i + 1) % KID_COLOURS.length]);
  });
  // Big text jumps in and stays.
  const text = (themeOf(doc).finishText ?? 'Well done!').trim();
  if (text && e > 0.35) {
    const k = e - 0.35;
    const sc = k < 0.25 ? (k / 0.25) * 1.25 : k < 0.45 ? 1.25 - ((k - 0.25) / 0.2) * 0.25 : 1 + 0.03 * Math.sin((k - 0.45) * 6);
    const fs = Math.min(u * 0.16, (W * 0.8) / Math.max(4, text.length * 0.55));
    const esc = (ch: string) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', ' ': '&#160;' })[ch] ?? ch;
    // Each letter its own colour (escaped one by one, so "&lt;" is never split).
    const letters = [...text].map((ch, i) => `<tspan fill="${KID_COLOURS[i % KID_COLOURS.length]}">${esc(ch)}</tspan>`).join('');
    out +=
      `<g transform="translate(${n2(W / 2)} ${n2(H * 0.2)}) scale(${sc.toFixed(3)})">` +
      `<text text-anchor="middle" dominant-baseline="middle" font-family="'Comic Sans MS','Chalkboard SE','Baloo 2','Trebuchet MS',sans-serif" font-weight="900" font-size="${n2(fs)}" stroke="#ffffff" stroke-width="${n2(fs * 0.14)}" stroke-linejoin="round" paint-order="stroke" fill="#ff595e">${letters}</text></g>`;
  }
  return `<g class="fun-finish" pointer-events="none">${out}</g>`;
}

/** Sounds for the fun animations, made from the built-in sounds (not saved in the project). */
export function funClips(doc: ProjectDocument): AudioClip[] {
  const clip = (id: string, src: string, start: number, length: number, volume: number): AudioClip => ({
    id,
    name: 'Fun sound',
    kind: 'effect',
    src,
    length,
    start,
    duration: length,
    trimStart: 0,
    volume,
    fadeIn: 0,
    fadeOut: 0,
    loop: false,
    muted: false,
    auto: true,
  });
  const out = pickTimes(doc).map((t, i) => clip(`fun-pop-${i}`, 'sfx:pop', t, 0.25, 0.55));
  glitterTimes(doc).forEach((t, i) => out.push(clip(`fun-sparkle-${i}`, 'sfx:sparkle', t, 1.2, 0.45)));
  const g = guessSoundTimes(doc);
  g.tick.forEach((t, i) => out.push(clip(`game-tick-${i}`, 'sfx:tick', t, 0.2, 0.5)));
  g.wrong.forEach((t, i) => out.push(clip(`game-wrong-${i}`, 'sfx:wrong', t, 0.7, 0.55)));
  g.right.forEach((t, i) => out.push(clip(`game-right-${i}`, 'sfx:yes', t, 1, 0.6)));
  // The game's voice: "What colour is this?" (unless the step has its own story line), "Oops!", then praise and the colour's name.
  if (guessVoiceOn(doc)) {
    const lang = learnLang(doc);
    const v = guessClips(lang);
    const say = (id: string, c: { src: string; length: number }, at: number) => out.push({ ...clip(id, c.src, at, c.length, 1), name: 'Game voice', kind: 'voice' });
    g.asks.forEach((a, i) => {
      if (!a.ownLine) say(`game-say-ask-${i}`, v.ask, a.at + 0.1);
      say(`game-say-wrong-${i}`, v.wrong, g.wrong[i] + 0.15);
      const p = v.praise[i % v.praise.length];
      say(`game-say-right-${i}`, p, g.right[i] + 0.25);
      const name = sayNamesOn(doc) ? null : colourVoice(a.colour, lang);
      if (name) say(`game-say-name-${i}`, name, g.right[i] + 0.25 + p.length + 0.1);
    });
  }
  // Colour names: a ding when the name pops up, then the name is said.
  const say = sayNamesOn(doc);
  const lang = learnLang(doc);
  const voice = (id: string, colour: string, at: number) => {
    const v = say ? colourVoice(colour, lang) : null;
    if (v) out.push({ ...clip(id, v.src, at, v.length, 1), name: 'Colour name', kind: 'voice' });
  };
  learnedColours(doc).forEach((c, i) => {
    out.push(clip(`learn-ding-${i}`, 'sfx:ding', c.at, 1.5, say ? 0.3 : 0.45));
    voice(`learn-say-${i}`, c.colour, c.at + 0.15);
  });
  const r = recapOf(doc);
  const per = recapPer(doc);
  r?.colours.forEach((c, i) => {
    out.push(clip(`learn-pop-${i}`, 'sfx:pop', r.start + 0.4 + i * per, 0.25, 0.6));
    voice(`learn-recap-say-${i}`, c, r.start + 0.45 + i * per);
  });
  countGroups(doc).forEach((g, gi) => g.at.forEach((t, i) => out.push(clip(`count-${gi}-${i}`, 'sfx:pop', t, 0.25, 0.6))));
  const gp = picturePause(doc);
  if (gp) {
    for (let i = 0; i < pictureWait(doc); i++) out.push(clip(`picture-tick-${i}`, 'sfx:tick', gp.at + i, 0.2, 0.5));
    out.push(clip('picture-tada', 'sfx:tada', gp.at + pictureWait(doc), 1.8, 0.6));
  }
  sillyTimes(doc).forEach((x, i) => out.push(clip(`silly-oops-${i}`, 'sfx:wrong', x.oops, 0.7, 0.55), clip(`silly-wipe-${i}`, 'sfx:whoosh', x.wipe, 0.8, 0.45)));
  talkSounds(doc).forEach((x, i) => out.push(clip(`talk-move-${i}`, x.sound, x.at, x.length, 0.35)));
  friendPops(doc).forEach((at, i) => out.push(clip(`talk-pen-${i}`, 'sfx:pop', at, 0.25, 0.4)));
  namedShapes(doc).forEach((n, i) => out.push(clip(`shape-ding-${i}`, 'sfx:ding', n.at, 1.5, 0.45)));
  const sr = shapeRecapOf(doc);
  sr?.kinds.forEach((_, i) => out.push(clip(`shape-card-${i}`, 'sfx:pop', sr.start + 0.4 + i * SHAPE_RECAP_PER, 0.25, 0.6)));
  const cr = countRecapOf(doc);
  cr?.groups.forEach((_, i) => out.push(clip(`count-card-${i}`, 'sfx:ding', cr.start + 0.4 + i * COUNT_RECAP_PER, 1.5, 0.4)));
  const s = finishStart(doc);
  if (s !== null) out.push(clip('fun-tada', 'sfx:tada', s, 1.8, 0.6), clip('fun-clap', 'sfx:clap', s + 0.5, 2.4, 0.6));
  const pop = popupStart(doc);
  if (pop !== null) out.push(clip('popup-magic', 'sounds/fx/magic.mp3', Math.max(0, pop - 0.1), 2.52, 0.6), clip('popup-puff', 'sounds/fx/xylo-up.mp3', pop + POPUP_PUFF, 1.584, 0.7), clip('popup-jump', 'sounds/fx/bounce.mp3', pop + POPUP_SHOW - 0.1, 1.608, 0.7));
  const fx = drawSfxTimes(doc);
  const pen = fx.marker ? 'sfx:marker' : 'sfx:pencil';
  fx.scratch.forEach(([a, b], i) => out.push({ ...clip(`sfx-scratch-${i}`, pen, a, 2, 0.55), duration: b - a, trimStart: ((i * 0.37) % 1) * 1, fadeIn: 0.05, fadeOut: 0.12, loop: true }));
  fx.pops.forEach((t, i) => out.push(clip(`sfx-pop-${i}`, 'sfx:bubble', t - 0.05, 0.3, 0.6)));
  const c = cheerAt(doc);
  if (c !== null) out.push(clip('sfx-cheer', CHEER_SRC, c, CHEER_LEN, 0.85));
  // Magic effects: a sparkle when a colour is picked, a pop for each firework.
  if (magicPickOn(doc)) magicPickTimes(doc).forEach((t, i) => out.push(clip(`magic-pick-${i}`, 'sfx:sparkle', t, 1.2, 0.35)));
  const m = magicStart(doc);
  if (m !== null) fireworkBursts().forEach((t, i) => out.push(clip(`magic-firework-${i}`, 'sfx:pop', m + t, 0.25, 0.7), clip(`magic-sparkle-${i}`, 'sfx:sparkle', m + t + 0.1, 1.2, 0.4)));
  return out;
}

// ---------------------------------------------------------------- glitter

/** Shapes coloured with the Glitter finish, or a shiny texture that twinkles. */
export const isGlitter = (o: PathObject | undefined) => !!o && o.fill.kind === 'texture' && (o.fill.texture === 'glitter' || (isShiny(o.fill.texture) && !!SHINY[o.fill.texture].twinkles));

/** Glitter shapes twinkle, shine and pop stars (on unless turned off in the theme). */
export const glitterOn = (doc: Pick<ProjectDocument, 'theme'>) => doc.theme?.glitterFx !== false;

/** Times glitter shapes finish colouring (for the sparkle sound). */
export function glitterTimes(doc: ProjectDocument): number[] {
  if (!glitterOn(doc)) return [];
  const out: number[] = [];
  for (const id of doc.layerOrder) {
    const l = doc.layers[id];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) if (isGlitter(doc.objects[it.objectId]) && doc.objects[it.objectId].visible) out.push(it.fillEnd);
  }
  return out.sort((a, b) => a - b);
}

const spotCache = new WeakMap<PathObject, { x: number; y: number; period: number; phase: number; size: number }[]>();

/** Where the sparkles of a glitter shape sit: random spots inside the shape (same every frame). */
function sparkleSpots(o: PathObject) {
  const hit = spotCache.get(o);
  if (hit) return hit;
  const b = worldBounds(o);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const rings = objectRings(o).map((r) => r.pts);
  let seed = 0;
  for (let i = 0; i < o.id.length; i++) seed = Math.imul(seed ^ o.id.charCodeAt(i), 16777619) >>> 0;
  const rand = rng(seed || 1);
  const cand: Vec2[] = [];
  for (let i = 0; i < 240; i++) {
    const p = { x: b.minX + rand() * w, y: b.minY + rand() * h };
    if (insideRings(rings, p)) cand.push(p);
  }
  // About one sparkle per 9000 px² of the real shape area.
  const area = (w * h * cand.length) / 240;
  const n = Math.min(cand.length, Math.max(3, Math.min(16, Math.round(area / 9000))));
  const step = cand.length / Math.max(1, n);
  const spots = Array.from({ length: n }, (_, i) => {
    const p = cand[Math.floor(i * step)];
    const period = 1.1 + rand() * 1.2;
    return { x: p.x, y: p.y, period, phase: rand() * period, size: 0.6 + rand() * 0.6 };
  });
  spotCache.set(o, spots);
  return spots;
}

const SHINE_LEN = 0.9;
const POP_LEN = 0.8;

const sparkle = (x: number, y: number, r: number) => {
  const w = r * 0.2;
  return (
    `<circle cx="${n2(x)}" cy="${n2(y)}" r="${n2(r * 0.45)}" fill="#ffffff" opacity="0.35"/>` +
    `<path d="M${n2(x)} ${n2(y - r)}L${n2(x + w)} ${n2(y - w)}L${n2(x + r)} ${n2(y)}L${n2(x + w)} ${n2(y + w)}L${n2(x)} ${n2(y + r)}L${n2(x - w)} ${n2(y + w)}L${n2(x - r)} ${n2(y)}L${n2(x - w)} ${n2(y - w)}Z" fill="#ffffff"/>`
  );
};

/**
 * Glitter fun for one shape at time t, after it is coloured at `doneAt`:
 * `inside` (clipped to the shape): twinkling sparkles and a shine that sweeps across once;
 * `outside`: stars that pop out of the shape once.
 */
export function glitterFx(o: PathObject, doneAt: number, t: number): { inside: string; outside: string } {
  const since = t - doneAt;
  if (since < 0) return { inside: '', outside: '' };
  const b = worldBounds(o);
  const w = b.maxX - b.minX;
  const h = b.maxY - b.minY;
  const size = Math.sqrt(w * h);
  if (!(size > 4)) return { inside: '', outside: '' };
  const cid = `glit-${o.id.replace(/[^\w-]/g, '')}`;
  let inside = '';
  // Twinkles: each sparkle grows and shrinks on its own beat, forever.
  const r0 = Math.max(4, Math.min(22, size * 0.06));
  for (const sp of sparkleSpots(o)) {
    const k = Math.sin((((since + sp.phase) % sp.period) / sp.period) * Math.PI) ** 3;
    if (k > 0.05) inside += sparkle(sp.x, sp.y, r0 * sp.size * k);
  }
  // Shine: a soft white band sweeps across once.
  if (since < SHINE_LEN) {
    const f = since / SHINE_LEN;
    const band = size * 0.35;
    const x = b.minX - band * 2 + (w + band * 4) * f;
    const cy = (b.minY + b.maxY) / 2;
    inside +=
      `<linearGradient id="${cid}-g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
      `<rect x="${n2(x - band / 2)}" y="${n2(cy - h)}" width="${n2(band)}" height="${n2(h * 2)}" fill="url(#${cid}-g)" transform="rotate(20 ${n2(x)} ${n2(cy)})"/>`;
  }
  if (inside) {
    const clip = `<clipPath id="${cid}" clipPathUnits="userSpaceOnUse"><path d="${toSvgPathData(o.geometry)}" transform="${toSvgMatrix(fromTransform(o.transform))}" fill-rule="${o.fillRule}"/></clipPath>`;
    inside = `${clip}<g class="glitter-fx" clip-path="url(#${cid})" pointer-events="none">${inside}</g>`;
  }
  // Star pop: stars fly out from the middle and fade.
  let outside = '';
  if (since < POP_LEN) {
    const f = since / POP_LEN;
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    const rr = Math.max(8, Math.min(30, size * 0.09));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      const d = (size * 0.35 + rr) * (1 - (1 - f) ** 2);
      const k = Math.sin(Math.PI * Math.min(1, f * 1.2));
      outside += STAR(cx + Math.cos(a) * d, cy + Math.sin(a) * d, rr * k, i * 15, i % 2 ? '#ffffff' : '#ffe14d');
    }
    outside = `<g class="glitter-pop" pointer-events="none" opacity="${(1 - f * f).toFixed(3)}">${outside}</g>`;
  }
  return { inside, outside };
}
