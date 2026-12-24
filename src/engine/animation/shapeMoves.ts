/**
 * Shape moves: when a part of the picture is coloured in, it does a little
 * move (jump, spin, wiggle, …) and settles back exactly where it was.
 *
 * The move is a transform worked out from the time alone, so play, scrub and
 * video export match. The parts that sit on the shape (a face's eyes) and its
 * outline, which a traced picture keeps on another layer, move with it.
 */
import type { Id, Layer, PathObject, ProjectDocument, ShapeMove, Vec2 } from '@/types/document';
import { multiply, type Matrix } from '../math/matrix';
import { layerShown } from '../document/groups';
import { worldBounds } from '../selection/geometry';
import { drawOrder, drawSchedule, hasDrawAnim, insideRings, objectRings } from './drawAnim';

/** Seconds a move takes. The next part is not coloured before it ends. */
export const MOVE_LEN = 1;

export const SHAPE_MOVES: { value: ShapeMove; label: string }[] = [
  { value: 'jump', label: 'Jump' },
  { value: 'pop', label: 'Pop' },
  { value: 'wiggle', label: 'Wiggle' },
  { value: 'shake', label: 'Shake' },
  { value: 'spin', label: 'Spin' },
  { value: 'jelly', label: 'Jelly' },
  { value: 'flip', label: 'Flip' },
  { value: 'swing', label: 'Swing' },
  { value: 'heartbeat', label: 'Heartbeat' },
];

/** The moves "A mix" goes through, one part after another. */
const MIX: ShapeMove[] = ['jump', 'wiggle', 'pop', 'spin', 'jelly', 'swing', 'heartbeat', 'shake'];

type Box = { minX: number; minY: number; maxX: number; maxY: number };

/** A shape as wide or as high as the page (sky, grass): only moves when it is picked itself. */
const isBackdrop = (doc: ProjectDocument, b: Box) => b.maxX - b.minX >= doc.canvas.width * 0.92 || b.maxY - b.minY >= doc.canvas.height * 0.92;

/** The move of a shape: its own choice, else the choice for all parts; null = stays still. */
export function moveOf(doc: ProjectDocument, layer: Layer, id: Id): ShapeMove | null {
  if (!hasDrawAnim(layer)) return null;
  const own = layer.drawAnim.overrides[id]?.move;
  if (own) return own === 'none' ? null : own;
  const all = doc.theme?.partMove;
  const o = doc.objects[id];
  if (!all || !o || isBackdrop(doc, worldBounds(o))) return null;
  if (all !== 'mix') return all;
  const n = drawOrder(doc, layer).indexOf(id);
  return MIX[Math.max(0, n) % MIX.length];
}

const smooth = (p: number) => p * p * p * (p * (p * 6 - 15) + 10);

/** Transform of a move, `k` seconds after the colour is done; null when the shape is at rest. */
export function moveMatrix(move: ShapeMove, k: number, b: Box, page: number): Matrix | null {
  if (k <= 0 || k >= MOVE_LEN) return null;
  const p = k / MOVE_LEN;
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const h = b.maxY - b.minY;
  const w = b.maxX - b.minX;
  /** Fades the move out so it ends at rest. */
  const calm = (1 - p) ** 1.5;
  /** Scale and turn around a point, then shift. */
  const around = (c: Vec2, sx: number, sy: number, turn = 0, dx = 0, dy = 0): Matrix => {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const m: Matrix = [cos * sx, sin * sx, -sin * sy, cos * sy, 0, 0];
    return [m[0], m[1], m[2], m[3], c.x + dx - (m[0] * c.x + m[2] * c.y), c.y + dy - (m[1] * c.x + m[3] * c.y)];
  };
  const mid = { x: cx, y: cy };
  const foot = { x: cx, y: b.maxY };
  // Big parts turn less, so they do not swing across the page.
  const size = Math.max(w, h) / page;
  const turn = size > 0.4 ? 0.4 / size : 1;
  switch (move) {
    case 'jump': {
      // Crouch, a high hop, a squashy landing, a small hop.
      // Big parts hop lower, so they do not leave the picture.
      const high = size > 0.3 ? page * 0.05 : Math.min(page * 0.1, Math.max(page * 0.045, h * 0.45));
      const hop = (from: number, to: number) => (p <= from || p >= to ? 0 : 4 * ((p - from) / (to - from)) * (1 - (p - from) / (to - from)));
      const dent = (at: number, half: number) => Math.max(0, Math.cos((Math.PI / 2) * Math.min(1, Math.abs(p - at) / half)));
      const squash = 0.16 * dent(0.08, 0.08) + 0.14 * dent(0.62, 0.07) + 0.05 * dent(0.92, 0.07);
      const up = hop(0.14, 0.58) + 0.28 * hop(0.66, 0.89);
      return around(foot, 1 + squash * 0.7, 1 - squash, 0, 0, -high * up);
    }
    case 'pop': {
      const s = 1 + 0.3 * Math.sin(p * Math.PI * 3) * calm;
      return around(mid, s, s);
    }
    case 'wiggle':
      return around(mid, 1, 1, 0.26 * turn * Math.sin(p * Math.PI * 6) * calm);
    case 'shake':
      return around(mid, 1, 1, 0, Math.min(page * 0.03, Math.max(page * 0.012, w * 0.12)) * Math.sin(p * Math.PI * 10) * calm);
    case 'spin': {
      const s = 1 + 0.12 * Math.sin(p * Math.PI);
      return around(mid, s, s, Math.PI * 2 * smooth(p));
    }
    case 'jelly': {
      const s = 0.2 * Math.sin(p * Math.PI * 6) * calm;
      return around(foot, 1 + s, 1 - s);
    }
    case 'flip': {
      // Like a coin; never quite edge-on, so it does not vanish.
      const c = Math.cos(Math.PI * 2 * smooth(p));
      const s = 1 + 0.1 * Math.sin(p * Math.PI);
      return around(mid, s * (Math.abs(c) < 0.04 ? 0.04 * (c < 0 ? -1 : 1) : c), s);
    }
    case 'swing':
      return around({ x: cx, y: b.minY }, 1, 1, 0.3 * turn * Math.sin(p * Math.PI * 4) * calm);
    case 'heartbeat': {
      const beat = (at: number) => Math.exp(-(((p - at) / 0.075) ** 2));
      const s = 1 + (0.2 * beat(0.22) + 0.26 * beat(0.52)) * smooth(Math.min(1, p / 0.12)) * smooth(Math.min(1, (1 - p) / 0.2));
      return around(mid, s, s);
    }
  }
}

export interface ActiveMove {
  /** The coloured shape that moves. */
  id: Id;
  layerId: Id;
  matrix: Matrix;
  /** Everything that moves along: the shape, the parts on it, its own lines. */
  members: Set<Id>;
  /** Lines it shares with a neighbour: they stay, and a copy moves along. */
  shared: Set<Id>;
  /** Parts of its layer next to it that do not belong to it, and whether they are stacked above it. */
  beside: { id: Id; above: boolean }[];
}

interface Plan {
  objects: ProjectDocument['objects'];
  layers: ProjectDocument['layers'];
  groups: Map<Id, Omit<ActiveMove, 'matrix' | 'id' | 'layerId'>>;
}
let plan: Plan | null = null;

const near = (a: Box, b: Box, tol: number) => a.minX - tol <= b.maxX && b.minX - tol <= a.maxX && a.minY - tol <= b.maxY && b.minY - tol <= a.maxY;

/** Points spread along a shape's outline. */
function samples(o: PathObject, n = 16): Vec2[] {
  const pts = objectRings(o).flatMap((r) => r.pts);
  if (pts.length <= n) return pts;
  return Array.from({ length: n }, (_, i) => pts[Math.floor((i * pts.length) / n)]);
}

function onEdge(ring: Vec2[], closed: boolean, p: Vec2, tol: number): boolean {
  for (let i = closed ? 0 : 1; i < ring.length; i++) {
    const a = ring[(i + ring.length - 1) % ring.length];
    const b = ring[i];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const f = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    if ((a.x + dx * f - p.x) ** 2 + (a.y + dy * f - p.y) ** 2 <= tol * tol) return true;
  }
  return false;
}

/** The outline of a rubber band around the points. */
function convexHull(points: Vec2[]): Vec2[] {
  const pts = [...points].sort((p, q) => p.x - q.x || p.y - q.y);
  if (pts.length < 3) return pts;
  const half = (list: Vec2[]) => {
    const out: Vec2[] = [];
    for (const p of list) {
      while (out.length >= 2) {
        const a = out[out.length - 2];
        const b = out[out.length - 1];
        if ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(pts), ...half(pts.reverse())];
}

/** What moves together with shape `id`. */
function groupOf(doc: ProjectDocument, layer: Layer, id: Id): Omit<ActiveMove, 'matrix' | 'id' | 'layerId'> {
  if (!plan || plan.objects !== doc.objects || plan.layers !== doc.layers) plan = { objects: doc.objects, layers: doc.layers, groups: new Map() };
  const hit = plan.groups.get(id);
  if (hit) return hit;
  const o = doc.objects[id];
  const b = worldBounds(o);
  const outer = objectRings(o)[0]?.pts ?? [];
  const hull = convexHull(outer);
  const members = new Set<Id>([id]);
  const shared = new Set<Id>();
  const base = doc.canvas.width * 0.006;
  const lines: { o: PathObject; tol: number }[] = [];
  const beside: { id: Id; above: boolean }[] = [];
  const mine = samples(o);
  const level = layer.objectIds.indexOf(id);
  for (const lid of doc.layerOrder) {
    const l = doc.layers[lid];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    l.objectIds.forEach((uid, i) => {
      const u = doc.objects[uid];
      if (!u || !u.visible || uid === id) return;
      const tol = base + (u.stroke.paint.kind !== 'none' ? u.stroke.width : 0);
      const ub = worldBounds(u);
      if (!near(ub, b, tol)) return;
      const line = u.fill.kind === 'none';
      const pts = samples(u);
      const on = pts.filter((p) => insideRings([outer], p) || onEdge(outer, true, p, tol)).length;
      // Also a part that sits in a notch of the shape, like a door at the foot of a wall.
      const inside = pts.length > 0 && (on >= pts.length * 0.95 || (on >= pts.length * 0.4 && pts.every((p) => insideRings([hull], p) || onEdge(hull, true, p, tol))));
      if (line) {
        // A bigger ring around the shape (the eye around a pupil) stays.
        const ring = objectRings(u)[0]?.pts ?? [];
        if (Math.max(ub.maxX - ub.minX, ub.maxY - ub.minY) > 1.15 * Math.max(b.maxX - b.minX, b.maxY - b.minY) && mine.filter((p) => insideRings([ring], p)).length >= mine.length * 0.7) return;
        // Whiskers: a line that sticks out of the shape still belongs to it.
        if (inside || on >= pts.length * 0.35) lines.push({ o: u, tol });
        else if (l.id !== layer.id) shared.add(uid);
      } else if (inside && (l.id !== layer.id || i > level)) members.add(uid);
      else if (l.id === layer.id) {
        // A part all around it (the sky) is what it moves on, not a neighbour.
        const ring = objectRings(u)[0]?.pts ?? [];
        if (mine.filter((p) => insideRings([ring], p) || onEdge(ring, true, p, tol)).length < mine.length * 0.95) beside.push({ id: uid, above: i > level });
      }
    });
  }
  /** Whether a neighbour lies partly over or under the shape (not just side by side). */
  const overlaps = (n: PathObject) => {
    const ring = objectRings(n)[0]?.pts ?? [];
    const deep = (pts: Vec2[], r: Vec2[]) => pts.filter((p) => insideRings([r], p) && !onEdge(r, true, p, base * 2)).length > pts.length * 0.05;
    return deep(samples(n), outer) || deep(mine, ring);
  };
  // A line that is also a neighbour's edge: of two parts that overlap, the upper one owns it; side by side, they share it.
  for (const { o: line, tol } of lines) {
    const pts = samples(line);
    const also =
      line.layerId === layer.id
        ? []
        : beside.filter(({ id: nid }) => {
            const n = doc.objects[nid];
            return near(worldBounds(n), worldBounds(line), tol) && pts.filter((p) => objectRings(n).some((r) => onEdge(r.pts, true, p, tol))).length > pts.length * 0.6;
          });
    const side = also.map((n) => (overlaps(doc.objects[n.id]) ? (n.above ? 'theirs' : 'mine') : 'both'));
    if (side.includes('theirs')) continue;
    (side.includes('both') ? shared : members).add(line.id);
  }
  const res = { members, shared, beside };
  plan.groups.set(id, res);
  return res;
}

/** The moves going on at time t, in all draw & colour layers. */
export function activeMoves(doc: ProjectDocument, t: number): ActiveMove[] {
  const out: ActiveMove[] = [];
  const page = Math.min(doc.canvas.width, doc.canvas.height);
  for (const lid of doc.layerOrder) {
    const l = doc.layers[lid];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) {
      if (!it.move || t <= it.fillEnd || t >= it.fillEnd + MOVE_LEN) continue;
      const matrix = moveMatrix(it.move, t - it.fillEnd, worldBounds(doc.objects[it.objectId]), page);
      if (matrix) out.push({ id: it.objectId, layerId: lid, matrix, ...groupOf(doc, l, it.objectId) });
    }
  }
  return out;
}

/** The transform of an object at this moment, or null when nothing moves it. */
export function movedBy(moves: ActiveMove[], id: Id): Matrix | null {
  let m: Matrix | null = null;
  for (const mv of moves) if (mv.members.has(id)) m = m ? multiply(mv.matrix, m) : mv.matrix;
  return m;
}
