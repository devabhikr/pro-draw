/**
 * Talking picture: the picture gets a face and says the story lines itself.
 *
 * Each line is said right after its step (a tickle while the part is coloured).
 * This file works out, from the time alone, how the face looks (eyes that follow
 * the pen, a mouth that opens with the voice) and how the whole picture moves: it
 * leans, stretches and squashes like rubber, standing on its foot. So play, scrub
 * and video export match.
 */
import type { Feeling, Id, ProjectDocument, Vec2 } from '@/types/document';
import { drawAnimTotal, drawSchedule, FACE_POP, frameOf, hasDrawAnim, objectRings, pointAlong, scribbleIn } from '../animation/drawAnim';
import type { ActiveMove } from '../animation/shapeMoves';
import { layerShown } from '../document/groups';
import type { Matrix } from '../math/matrix';
import { worldBounds } from '../selection/geometry';
import { storySteps, talkOn, type StoryStep } from './story';

/** Seconds of happy dancing after the picture is done and has said its last line. */
export const TALK_SHOW = 2.6;

export interface Cue {
  id: Id;
  feel: Feeling;
  start: number;
  end: number;
  /** A tickle goes on, with no words, until the part is coloured. */
  until: number;
  /** Said while the part is coloured: the picture moves only a little, the brush is on it. */
  painting: boolean;
  /** Loudness of the voice, 20 times a second. */
  env?: number[];
}

interface Plan {
  objects: ProjectDocument['objects'];
  layers: ProjectDocument['layers'];
  theme: ProjectDocument['theme'];
  style: ProjectDocument['style'];
  cues: Cue[];
  steps: StoryStep[];
  faceAt: number;
  total: number;
  box: { minX: number; minY: number; maxX: number; maxY: number };
  members: Set<Id>;
}
const plans = new WeakMap<object, Plan>();

/** When and how the picture talks; null when it does not. */
function planOf(doc: ProjectDocument): Plan | null {
  if (!talkOn(doc)) return null;
  const story = doc.story!;
  const hit = plans.get(story);
  if (hit && hit.objects === doc.objects && hit.layers === doc.layers && hit.theme === doc.theme && hit.style === doc.style) return hit;
  const steps = storySteps(doc);
  const cues = steps
    .filter((s) => s.say)
    .map((s) => ({ id: s.id, feel: story.lines[s.id]?.feel ?? 'happy', start: s.say!.start, end: s.say!.end, until: s.say!.start < s.end ? Math.max(s.end, s.say!.end) : s.say!.end, painting: s.say!.start < s.end, env: story.lines[s.id]?.audio?.env }))
    .sort((a, b) => a.start - b.start);
  // Everything that belongs to the picture, not a sky or grass as big as the page.
  const members = new Set<Id>();
  const box = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  const { width, height } = doc.canvas;
  for (const lid of doc.layerOrder) {
    const l = doc.layers[lid];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    for (const id of l.objectIds) {
      const o = doc.objects[id];
      if (!o?.visible) continue;
      const b = worldBounds(o);
      if (b.maxX - b.minX >= width * 0.92 || b.maxY - b.minY >= height * 0.95) continue;
      members.add(id);
      box.minX = Math.min(box.minX, b.minX);
      box.minY = Math.min(box.minY, b.minY);
      box.maxX = Math.max(box.maxX, b.maxX);
      box.maxY = Math.max(box.maxY, b.maxY);
    }
  }
  const plan: Plan = { objects: doc.objects, layers: doc.layers, theme: doc.theme, style: doc.style, cues, steps, faceAt: cues.length ? cues[0].start - FACE_POP : 0, total: drawAnimTotal(doc), box, members };
  plans.set(story, plan);
  return plan;
}

export const talkCues = (doc: ProjectDocument): Cue[] => planOf(doc)?.cues ?? [];

/** When the eyes pop up. */
export const faceAt = (doc: ProjectDocument): number => planOf(doc)?.faceAt ?? 0;

/** End of the happy dance after the picture is done (0 when it does not talk). */
export function talkEnd(doc: ProjectDocument): number {
  const p = planOf(doc);
  return p?.cues.length ? p.total + TALK_SHOW : 0;
}

/** What the picture is doing at time t. `k`: seconds into it, `len`: how long it takes. */
function actAt(p: Plan, t: number): { feel: Feeling; k: number; len: number; painting: boolean; cue: Cue | null } | null {
  const cue = p.cues.find((c) => t >= c.start && t < c.until);
  if (cue) return { feel: cue.feel, k: t - cue.start, len: cue.until - cue.start, painting: cue.painting, cue };
  if (p.cues.length && t >= p.total && t < p.total + TALK_SHOW) return { feel: 'happy', k: t - p.total, len: TALK_SHOW, painting: false, cue: null };
  return null;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const wave = (k: number, perSecond: number) => Math.sin(k * perSecond * Math.PI * 2);

/** Lean (sideways per unit of height), stretch, shift: how the picture moves in each feeling. */
function pose(feel: Feeling, k: number): { lean: number; sx: number; sy: number; dx: number; dy: number } {
  switch (feel) {
    case 'scared':
      // Shrinks back and trembles.
      return { lean: -0.07 + wave(k, 0.6) * 0.015, sx: 1.04, sy: 0.93 + wave(k, 3) * 0.01, dx: wave(k, 9) * 0.006, dy: 0 };
    case 'angry': {
      // Leans in and stamps.
      const stamp = Math.max(0, wave(k, 1.9)) ** 3;
      return { lean: 0.07 + wave(k, 0.95) * 0.05, sx: 1.02 + stamp * 0.06, sy: 1.03 - stamp * 0.1, dx: 0, dy: 0 };
    }
    case 'ticklish':
      return { lean: wave(k, 3.1) * 0.085, sx: 1 + wave(k, 4.3) * 0.025, sy: 1 - wave(k, 4.3) * 0.035, dx: wave(k, 3.1) * 0.006, dy: 0 };
    case 'happy': {
      // Little hops with a squashy landing, swaying from side to side.
      const h = Math.abs(wave(k, 0.8));
      const land = (1 - Math.min(1, h * 3)) ** 2;
      return { lean: wave(k, 0.8) * 0.06, sx: 1 + land * 0.05 - h * 0.015, sy: 1 - land * 0.07 + h * 0.025, dx: 0, dy: -h * 0.028 };
    }
  }
}

/** The move of the whole picture (and its face) at time t; null when it stands still. */
export function talkMove(doc: ProjectDocument, t: number): ActiveMove | null {
  const p = planOf(doc);
  const act = p && actAt(p, t);
  if (!p || !act || !p.members.size) return null;
  // Eases in and out, so the picture is back in place when the pen returns.
  const ease = (x: number) => x * x * (3 - 2 * x);
  const amount = ease(clamp01(act.k / 0.3)) * ease(clamp01((act.len - act.k) / 0.3)) * (act.painting ? 0.3 : 1);
  if (amount <= 0) return null;
  const m = pose(act.feel, act.k);
  const { box } = p;
  const page = Math.min(doc.canvas.width, doc.canvas.height);
  // A wide picture leans less far for its height; the top never swings out more than a little.
  const lean = m.lean * amount * Math.min(1, (page * 0.9) / Math.max(1, box.maxY - box.minY));
  const sx = 1 + (m.sx - 1) * amount;
  const sy = 1 + (m.sy - 1) * amount;
  const foot = { x: (box.minX + box.maxX) / 2, y: box.maxY };
  // x' = foot.x + sx·(x − foot.x) − lean·(y − foot.y) + dx ;  y' = foot.y + sy·(y − foot.y) + dy
  const matrix: Matrix = [sx, 0, -lean, sy, foot.x - sx * foot.x + lean * foot.y + m.dx * page * amount, foot.y - sy * foot.y + m.dy * page * amount];
  return { id: '', layerId: '', matrix, members: p.members, shared: new Set(), beside: [] };
}

export interface Face {
  feel: Feeling | null;
  /** Eyes: 1 = open, 0 = shut. */
  open: number;
  /** Eyes: bigger or smaller than usual. */
  wide: number;
  pupil: number;
  /** Laughing eyes ("^"), 1 or more when shown. */
  arc: number;
  look: Vec2;
  /** 0..1 */
  mouth: number;
}

/** Where the pen or the brush is now (null when nothing is drawn). */
function penAt(doc: ProjectDocument, t: number): Vec2 | null {
  for (const lid of doc.layerOrder) {
    const l = doc.layers[lid];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) {
      const o = doc.objects[it.objectId];
      if (!o) continue;
      const f = frameOf(it, t);
      if (f.draw > 0 && f.draw < 1) {
        const ring = objectRings(o)[0];
        return ring ? pointAlong(ring, f.draw) : null;
      }
      if (f.fill > 0 && f.fill < 1) return pointAlong(scribbleIn(doc, o), f.fill);
    }
  }
  return null;
}

/** Blinks about every 3 seconds (both eyes together). */
function blink(t: number): number {
  const d = Math.abs((t % 3.3) - 3);
  return d < 0.06 ? 0.08 : d < 0.13 ? (d - 0.06) / 0.07 : 1;
}

/** How the face looks at time t. */
export function talkFace(doc: ProjectDocument, t: number): Face {
  const p = planOf(doc);
  const act = p && actAt(p, t);
  if (!p || !act) {
    // Not talking: it smiles and watches the pen (averaged over a moment, so the eyes glide).
    const look = { x: 0, y: 0 };
    const eyes = doc.canvas.width * 0.22;
    const mid = p ? { x: (p.box.minX + p.box.maxX) / 2, y: p.box.minY + (p.box.maxY - p.box.minY) * 0.4 } : look;
    for (const back of [0, 0.1, 0.2, 0.3, 0.4]) {
      const pen = penAt(doc, t - back);
      if (!pen) continue;
      const dx = pen.x - mid.x;
      const dy = pen.y - mid.y;
      const d = Math.max(eyes, Math.hypot(dx, dy));
      look.x += dx / d / 5;
      look.y += dy / d / 5;
    }
    return { feel: null, open: blink(t), wide: 1, pupil: 1, arc: 0, look, mouth: 0 };
  }
  const { feel, k, cue } = act;
  const at = cue?.env ? k * 20 : -1;
  const env = cue?.env;
  // Between two samples of the voice; without a voice, a made-up chatter.
  const loud = env ? (env[Math.floor(at)] ?? 0) * (1 - (at % 1)) + (env[Math.floor(at) + 1] ?? 0) * (at % 1) : 0.2 + 0.75 * Math.abs(Math.sin(k * 9.5)) * (0.7 + 0.3 * Math.sin(k * 3.1));
  const mouth = cue ? clamp01(loud) : 0.55 + 0.15 * wave(k, 1.6);
  switch (feel) {
    case 'scared':
      return { feel, open: 1, wide: 1.1, pupil: 0.62, arc: 0, look: { x: wave(k, 0.9) * 0.7, y: 0.1 }, mouth: mouth * 0.8 };
    case 'angry':
      return { feel, open: 0.72, wide: 1, pupil: 0.9, arc: 0, look: { x: 0, y: 0.1 }, mouth: mouth * 0.8 };
    case 'ticklish':
      return { feel, open: 1, wide: 1, pupil: 1, arc: 1 + Math.abs(wave(k, 4)), look: { x: 0, y: 0 }, mouth: Math.max(0.35, mouth) };
    case 'happy':
      // Opens its eyes wide, and now and then they laugh too.
      return { feel, open: blink(t), wide: 1.04, pupil: 1.12, arc: k % 2 > 1.25 ? 1 : 0, look: { x: 0, y: -0.1 }, mouth };
  }
}
