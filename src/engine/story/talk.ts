/**
 * Talking picture: the picture gets a face and says the story lines itself.
 *
 * Each line is said right after its step (a tickle while the part is coloured).
 * This file works out, from the time alone, how the face looks (eyes that follow
 * the pen, a mouth that opens with the voice) and how the whole picture moves: it
 * leans, stretches and squashes like rubber, standing on its foot. So play, scrub
 * and video export match.
 */
import type { Feeling, Id, ProjectDocument, TalkMove, Vec2 } from '@/types/document';
import { drawAnimTotal, drawSchedule, FACE_POP, frameOf, hasDrawAnim, objectRings, pointAlong, scribbleIn } from '../animation/drawAnim';
import type { ActiveMove } from '../animation/shapeMoves';
import { layerShown } from '../document/groups';
import { multiply, type Matrix } from '../math/matrix';
import { sillyPhase } from '../theme/silly';
import { worldBounds } from '../selection/geometry';
import { friendLook, TALK_SHOW } from './friend';
import { sayLength, storySteps, talkOn, type StoryStep } from './story';


export interface Cue {
  id: Id;
  feel: Feeling;
  move: TalkMove;
  start: number;
  end: number;
  /** A tickle goes on, with no words, until the part is coloured. */
  until: number;
  /** Said while the part is coloured: the picture moves only a little, the brush is on it. */
  painting: boolean;
  /** Seconds the words take. */
  said: number;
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
  const nth: Partial<Record<Feeling, number>> = {};
  const cues = steps
    .filter((s) => s.say && !s.pen)
    .sort((a, b) => a.say!.start - b.say!.start)
    .map((s): Cue => {
      const line = story.lines[s.id];
      const feel = line?.feel ?? 'happy';
      const { start, end } = s.say!;
      const painting = start < s.end;
      // While the brush is on it, it only wriggles a little.
      const move = painting ? REST[feel] : line?.move ?? MIX[feel][(nth[feel] = (nth[feel] ?? -1) + 1) % MIX[feel].length];
      return { id: s.id, feel, move, start, end, until: painting ? Math.max(s.end, end) : end, painting, said: sayLength(doc, s.id), env: line?.audio?.env };
    });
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
function actAt(p: Plan, t: number): { feel: Feeling; move: TalkMove; k: number; len: number; painting: boolean; cue: Cue | null } | null {
  const cue = p.cues.find((c) => t >= c.start && t < c.until);
  if (cue) return { feel: cue.feel, move: cue.move, k: t - cue.start, len: cue.until - cue.start, painting: cue.painting, cue };
  const k = t - p.total;
  if (p.cues.length && k >= 0 && k < TALK_SHOW) return k < SPIN ? { feel: 'happy', move: 'spin', k, len: SPIN + 0.3, painting: false, cue: null } : { feel: 'happy', move: 'jump', k: k - SPIN, len: TALK_SHOW - SPIN, painting: false, cue: null };
  return null;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const wave = (k: number, perSecond: number) => Math.sin(k * perSecond * Math.PI * 2);
const smooth = (x: number) => x * x * (3 - 2 * x);
/** A soft bump from `a` to `b` (0 outside, 1 in the middle). */
const bump = (k: number, a: number, b: number) => (k <= a || k >= b ? 0 : Math.sin((Math.PI * (k - a)) / (b - a)));

/** Seconds of one big jump, of a spin, and of the first "boing" of a surprise. */
const JUMP = 1;
const SPIN = 1.1;
const BOING = 0.9;

/**
 * How the picture stands: lean (sideways per unit of height), stretch and shift around its foot,
 * `up` (0..1 of a big jump) and `turn` (around its middle, radians).
 */
interface Pose {
  lean?: number;
  sx?: number;
  sy?: number;
  dx?: number;
  up?: number;
  turn?: number;
}

/** When a faint starts to fall, lies down, and gets up again; null when the line is too short for it. */
function faintTimes(len: number): { fall: number; flat: number; rise: number } | null {
  if (len < 1.5) return null;
  const fall = Math.min(0.8, len * 0.3);
  return { fall, flat: fall + 0.22, rise: len - 0.6 };
}

/** The pose `k` seconds into a move that takes `len` seconds. */
function pose(move: TalkMove, k: number, len: number, feel: Feeling): Pose {
  switch (move) {
    case 'shiver':
      // Shrinks back and trembles.
      return { lean: -0.07 + wave(k, 0.6) * 0.015, sx: 1.04, sy: 0.93 + wave(k, 3) * 0.01, dx: wave(k, 9) * 0.006 };
    case 'stamp': {
      // Leans in and stamps.
      const stamp = Math.max(0, wave(k, 1.9)) ** 3;
      return { lean: 0.07 + wave(k, 0.95) * 0.05, sx: 1.02 + stamp * 0.06, sy: 1.03 - stamp * 0.1 };
    }
    case 'giggle':
      return { lean: wave(k, 3.1) * 0.085, sx: 1 + wave(k, 4.3) * 0.025, sy: 1 - wave(k, 4.3) * 0.035, dx: wave(k, 3.1) * 0.006 };
    case 'hop': {
      // Little hops with a squashy landing, swaying from side to side.
      const h = Math.abs(wave(k, 0.8));
      const land = (1 - Math.min(1, h * 3)) ** 2;
      return { lean: wave(k, 0.8) * 0.06, sx: 1 + land * 0.05 - h * 0.015, sy: 1 - land * 0.07 + h * 0.025, up: h * 0.2 };
    }
    case 'jump': {
      // Two big jumps: down low, high up and long, a squashy landing. Then little hops.
      if (k >= 2 * JUMP) return pose('hop', k - 2 * JUMP, len, feel);
      const n = Math.floor(k / JUMP);
      const q = (k % JUMP) / JUMP;
      const air = clamp01((q - 0.24) / 0.48);
      const squash = 0.2 * bump(q, 0, 0.28) + 0.2 * bump(q, 0.7, 0.98);
      const stretch = 0.12 * bump(q, 0.22, 0.5);
      return { lean: (n ? -0.05 : 0.05) * bump(q, 0.2, 0.75), sx: 1 + squash * 0.75 - stretch * 0.6, sy: 1 - squash + stretch, up: 4 * air * (1 - air) };
    }
    case 'dance': {
      // Swings wide from side to side and dips on every beat.
      const beat = Math.abs(wave(k, 0.9));
      return { lean: wave(k, 0.9) * 0.15, dx: wave(k, 0.9) * 0.018, sx: 1 + (1 - beat) * 0.05, sy: 1.02 - (1 - beat) * 0.09, up: beat * 0.12 };
    }
    case 'spin': {
      const time = Math.min(SPIN, len);
      return k < time ? { turn: Math.PI * 2 * smooth(k / time), up: 0.4 * bump(k, 0, time) } : pose('dance', k - time, len, feel);
    }
    case 'surprise': {
      // Shoots up like a spring and wobbles, then goes on as it feels.
      if (k >= BOING) return pose(REST[feel], k - BOING, len, feel);
      const spring = k < 0.14 ? -0.75 * bump(k, 0, 0.28) : Math.exp(-3.4 * (k - 0.14)) * Math.cos((k - 0.14) * 17 + Math.PI * 0.9) * -1.05;
      return { sx: 1 - spring * 0.14, sy: 1 + spring * 0.24, up: 0.55 * bump(k, 0.12, 0.55) };
    }
    case 'faint': {
      // Sways, drops flat like a pancake, and springs back at the end.
      const f = faintTimes(len);
      if (!f) return pose('shiver', k, len, feel);
      if (k < f.fall) return { lean: wave(k, 1.25) * 0.13 * (k / f.fall + 0.3) };
      const down = k < f.flat ? ((k - f.fall) / (f.flat - f.fall)) ** 2 : k < f.rise ? 1 + 0.06 * Math.exp(-7 * (k - f.flat)) * wave(k - f.flat, 3) : 1 - smooth(clamp01((k - f.rise) / 0.22)) * (1 + 0.25 * bump(k, f.rise + 0.1, f.rise + 0.45));
      return { lean: 0.1 * down, sx: 1 + 0.17 * down, sy: 1 - 0.52 * down };
    }
    case 'no': {
      // Turns itself from side to side: no, no, no!
      const s = wave(k, 1.9);
      const calm = 0.65 + 0.35 * Math.exp(-k);
      return { lean: Math.sign(s) * Math.abs(s) ** 0.6 * 0.14 * calm, dx: s * 0.014 * calm, sx: 0.97, sy: 1.03 };
    }
  }
}

/** What each feeling looks like when nothing special is going on. */
const REST: Record<Feeling, TalkMove> = { happy: 'hop', scared: 'shiver', angry: 'stamp', ticklish: 'giggle' };
/** The moves the app goes through by itself, so two lines with the same feeling do not look the same. */
const MIX: Record<Feeling, TalkMove[]> = { happy: ['jump', 'dance', 'spin', 'hop'], scared: ['surprise', 'shiver', 'faint'], angry: ['stamp', 'no'], ticklish: ['giggle'] };

/** Size at which a box turned by `a` still fits on the page (1 when it is not turned). */
function fitTurned(w: number, h: number, a: number, W: number, H: number): number {
  const fit = (x: number) => {
    const c = Math.abs(Math.cos(x));
    const s = Math.abs(Math.sin(x));
    return Math.min(1, (W * 0.97) / (w * c + h * s), (H * 0.97) / (w * s + h * c));
  };
  return fit(a) / fit(0);
}

/** The move of the whole picture (and its face) at time t; null when it stands still. */
export function talkMove(doc: ProjectDocument, t: number): ActiveMove | null {
  const p = planOf(doc);
  const act = p && actAt(p, t);
  if (!p || !act || !p.members.size) return null;
  // Eases in and out, so the picture is back in place when the pen returns.
  const amount = smooth(clamp01(act.k / 0.3)) * smooth(clamp01((act.len - act.k) / 0.3)) * (act.painting ? 0.3 : 1);
  if (amount <= 0) return null;
  const m = pose(act.move, act.k, act.len, act.feel);
  const { box } = p;
  const { width: W, height: H } = doc.canvas;
  const page = Math.min(W, H);
  const tall = Math.max(1, box.maxY - box.minY);
  // A tall picture leans less far for its height; the top never swings out more than a little.
  const lean = (m.lean ?? 0) * amount * Math.min(1, (page * 0.9) / tall);
  // A wide picture is not squashed out over the edges of the page.
  const sx = Math.min(1 + ((m.sx ?? 1) - 1) * amount, Math.max(1, (W * 0.96) / Math.max(1, box.maxX - box.minX)));
  const sy = 1 + ((m.sy ?? 1) - 1) * amount;
  // A picture that fills the page jumps lower, so its face stays in the video.
  const high = Math.min(page * 0.15, Math.max(page * 0.05, box.minY - tall * 0.13));
  const up = (m.up ?? 0) * amount * high;
  const foot = { x: (box.minX + box.maxX) / 2, y: box.maxY };
  // x' = foot.x + sx·(x − foot.x) − lean·(y − foot.y) + dx ;  y' = foot.y + sy·(y − foot.y) − up
  let matrix: Matrix = [sx, 0, -lean, sy, foot.x - sx * foot.x + lean * foot.y + (m.dx ?? 0) * page * amount, foot.y - sy * foot.y - up];
  if (!m.turn) {
    // Leaning or squashed flat near the edge of the page: it moves in a little, so nothing is cut off.
    const xs = [box.minX, box.maxX].flatMap((x) => [box.minY, box.maxY].map((y) => matrix[0] * x + matrix[2] * y + matrix[4]));
    const over = Math.max(0, Math.max(...xs) - Math.max(W * 0.99, box.maxX)) - Math.max(0, Math.min(W * 0.01, box.minX) - Math.min(...xs));
    matrix = [matrix[0], matrix[1], matrix[2], matrix[3], matrix[4] - over, matrix[5]];
  } else {
    const wide = box.maxX - box.minX;
    const cx = foot.x;
    const cy = (box.minY + box.maxY) / 2;
    const s = fitTurned(wide, tall, m.turn, W, H);
    const cos = Math.cos(m.turn);
    const sin = Math.sin(m.turn);
    // Near an edge of the page it moves in while it is turned.
    const halfW = ((wide * Math.abs(cos) + tall * Math.abs(sin)) * s) / 2;
    const halfH = ((wide * Math.abs(sin) + tall * Math.abs(cos)) * s) / 2;
    const inside = (c: number, half: number, size: number) => (Math.max(half, Math.min(size - half, c)) - c) * Math.min(1, Math.abs(sin) * 1.5 + (cos < 0 ? 1 : 0));
    matrix = multiply([cos * s, sin * s, -sin * s, cos * s, cx + inside(cx, halfW, W) - s * (cos * cx - sin * cy), cy + inside(cy, halfH, H) - s * (sin * cx + cos * cy)], matrix);
  }
  return { id: '', layerId: '', matrix, members: p.members, shared: new Set(), beside: [] };
}

/** The little sounds of the moves. */
export function talkSounds(doc: ProjectDocument): { sound: string; at: number; length: number }[] {
  const p = planOf(doc);
  if (!p?.cues.length) return [];
  const out: { sound: string; at: number; length: number }[] = [];
  const boing = (at: number) => out.push({ sound: 'sfx:boing', at, length: 0.6 });
  const whoosh = (at: number) => out.push({ sound: 'sfx:whoosh', at, length: 0.8 });
  const add = (move: TalkMove, start: number, len: number) => {
    if (move === 'jump') for (let n = 0; n < 2 && (n + 0.75) * JUMP < len; n++) boing(start + (n + 0.22) * JUMP);
    else if (move === 'surprise') boing(start + 0.1);
    else if (move === 'spin') whoosh(start + 0.1);
    else if (move === 'faint') {
      const f = faintTimes(len);
      if (f) (whoosh(start + f.fall - 0.1), boing(start + f.rise));
    }
  };
  for (const c of p.cues) if (!c.painting) add(c.move, c.start, c.end - c.start);
  add('spin', p.total, SPIN);
  add('jump', p.total + SPIN, TALK_SHOW - SPIN);
  return out;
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
  /** Fainted: its eyes are crosses. */
  out?: boolean;
  /** Surprised: the mouth is a round O. */
  round?: boolean;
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
      if (it.silly && t < it.pickStart + (it.guess ?? 0) + it.silly) {
        const ph = sillyPhase(t - it.pickStart - (it.guess ?? 0), it.sillyPaint!, it.sillyOops);
        if (ph.phase === 'paint') return pointAlong(scribbleIn(doc, o), ph.f);
        if (ph.phase === 'oops') return pointAlong(scribbleIn(doc, o), 1);
      }
      if (f.fill > 0 && f.fill < 1) return pointAlong(scribbleIn(doc, o), f.fill);
    }
  }
  return null;
}

/** Blinks about every 3 seconds (both eyes together). */
export function blink(t: number): number {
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
    // It listens to the pen.
    const friend = p && friendLook(doc, t);
    if (friend) return { feel: null, open: blink(t), wide: 1, pupil: 1, arc: 0, look: friend, mouth: 0 };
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
  // With no voice yet, it chatters only as long as the text takes to say.
  const mouth = cue && !env && k > cue.said ? 0 : cue ? clamp01(loud) : 0.55 + 0.15 * wave(k, 1.6);
  if (act.move === 'surprise' && k < BOING) return { feel: 'scared', open: 1, wide: 1.28, pupil: 0.5, arc: 0, look: { x: 0, y: 0 }, mouth: 0.6 + mouth * 0.4, round: true };
  if (act.move === 'faint' && cue) {
    const f = faintTimes(act.len);
    if (f && k >= f.fall && k < f.rise + 0.15) return { feel, open: 1, wide: 1, pupil: 1, arc: 0, look: { x: 0, y: 0 }, mouth: Math.max(0.25, mouth * 0.8), out: true };
  }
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
