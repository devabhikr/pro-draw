/**
 * Pure operations on Bezier path geometry. None of these mutate their input.
 */
import type { Anchor, AnchorType, Id, PathGeometry, Vec2 } from '@/types/document';
import { uid } from '@/utils/id';
import { add, dist, isZero, len, neg, normalize, scale, sub } from '../math/vec';
import { bounds as cubicBounds, flatten, split, type Cubic, type Rect } from '../bezier/cubic';
import { fitCurve } from '../bezier/fit';

export const anchorPos = (a: Anchor): Vec2 => ({ x: a.x, y: a.y });
export const handleInPos = (a: Anchor): Vec2 => (a.hin ? { x: a.x + a.hin.x, y: a.y + a.hin.y } : anchorPos(a));
export const handleOutPos = (a: Anchor): Vec2 => (a.hout ? { x: a.x + a.hout.x, y: a.y + a.hout.y } : anchorPos(a));

export function makeAnchor(x: number, y: number, hin: Vec2 | null = null, hout: Vec2 | null = null, type?: AnchorType): Anchor {
  return {
    id: uid('a'),
    x,
    y,
    hin: isZero(hin) ? null : hin,
    hout: isZero(hout) ? null : hout,
    type: type ?? (hin || hout ? 'smooth' : 'corner'),
  };
}

export function segmentCount(g: PathGeometry): number {
  const n = g.anchors.length;
  if (n < 2) return 0;
  return g.closed ? n : n - 1;
}

/** Segment i runs from anchor i to anchor (i+1) % n. */
export function segment(g: PathGeometry, i: number): Cubic {
  const a = g.anchors[i];
  const b = g.anchors[(i + 1) % g.anchors.length];
  return [anchorPos(a), handleOutPos(a), handleInPos(b), anchorPos(b)];
}

export function segments(g: PathGeometry): Cubic[] {
  const out: Cubic[] = [];
  for (let i = 0; i < segmentCount(g); i++) out.push(segment(g, i));
  return out;
}

const f = (v: number) => +v.toFixed(3);

/** SVG path data. Straight segments become L commands; curves become C. */
export function toSvgPathData(g: PathGeometry): string {
  const as = g.anchors;
  if (as.length === 0) return '';
  let d = `M${f(as[0].x)} ${f(as[0].y)}`;
  const n = segmentCount(g);
  for (let i = 0; i < n; i++) {
    const a = as[i];
    const b = as[(i + 1) % as.length];
    if (!a.hout && !b.hin) {
      if (g.closed && i === n - 1) break; // Z draws the final straight edge
      d += `L${f(b.x)} ${f(b.y)}`;
    } else {
      const c1 = handleOutPos(a);
      const c2 = handleInPos(b);
      d += `C${f(c1.x)} ${f(c1.y)} ${f(c2.x)} ${f(c2.y)} ${f(b.x)} ${f(b.y)}`;
    }
  }
  if (g.closed) d += 'Z';
  // Compound paths: extra closed rings (holes, with the even-odd fill rule).
  if (g.holes) for (const ring of g.holes) if (ring.length >= 2) d += toSvgPathData({ anchors: ring, closed: true });
  return d;
}

export function emptyRect(): Rect {
  return { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
}

export function unionRect(a: Rect, b: Rect): Rect {
  return { minX: Math.min(a.minX, b.minX), minY: Math.min(a.minY, b.minY), maxX: Math.max(a.maxX, b.maxX), maxY: Math.max(a.maxY, b.maxY) };
}

export const isEmptyRect = (r: Rect) => !(r.maxX >= r.minX && r.maxY >= r.minY);

/** Tight local bounds of the geometry. */
export function geometryBounds(g: PathGeometry): Rect {
  let r = emptyRect();
  if (g.anchors.length === 1) {
    const a = g.anchors[0];
    return { minX: a.x, minY: a.y, maxX: a.x, maxY: a.y };
  }
  for (const s of segments(g)) r = unionRect(r, cubicBounds(s));
  return r;
}

/** Shift every anchor by -offset (used to re-centre geometry around its local origin). */
export function translateGeometry(g: PathGeometry, offset: Vec2): PathGeometry {
  const move = (a: Anchor) => ({ ...a, x: a.x + offset.x, y: a.y + offset.y });
  return { ...g, anchors: g.anchors.map(move), ...(g.holes ? { holes: g.holes.map((r) => r.map(move)) } : {}) };
}

export function updateAnchors(g: PathGeometry, ids: Set<Id>, fn: (a: Anchor) => Anchor): PathGeometry {
  return { ...g, anchors: g.anchors.map((a) => (ids.has(a.id) ? fn(a) : a)) };
}

/**
 * Inserts a new anchor at parameter t of segment i, preserving the exact curve shape.
 * Returns the new geometry and the inserted anchor id.
 */
export function insertAnchor(g: PathGeometry, segIndex: number, t: number): { geometry: PathGeometry; anchorId: Id } {
  const n = g.anchors.length;
  const ia = segIndex;
  const ib = (segIndex + 1) % n;
  const a = g.anchors[ia];
  const b = g.anchors[ib];
  const seg = segment(g, segIndex);
  const straight = !a.hout && !b.hin;
  let mid: Anchor;
  let na = a;
  let nb = b;
  if (straight) {
    const p = add(anchorPos(a), scale(sub(anchorPos(b), anchorPos(a)), t));
    mid = makeAnchor(p.x, p.y);
  } else {
    const [l, r] = split(seg, t);
    const m = l[3];
    mid = makeAnchor(m.x, m.y, sub(l[2], m), sub(r[1], m), 'smooth');
    na = { ...a, hout: isZero(sub(l[1], l[0])) ? null : sub(l[1], l[0]) };
    nb = { ...b, hin: isZero(sub(r[2], r[3])) ? null : sub(r[2], r[3]) };
  }
  const anchors = g.anchors.slice();
  anchors[ia] = na;
  anchors[ib] = nb;
  anchors.splice(ia + 1, 0, mid);
  return { geometry: { ...g, anchors }, anchorId: mid.id };
}

/** Removes anchors. Returns null when too few anchors remain to form a path. */
export function deleteAnchors(g: PathGeometry, ids: Set<Id>): PathGeometry | null {
  const anchors = g.anchors.filter((a) => !ids.has(a.id));
  if (anchors.length < 2) return null;
  return { ...g, anchors, closed: g.closed && anchors.length >= 3 };
}

/** Converts an anchor between corner / smooth / symmetric, generating handles when needed. */
export function convertAnchor(g: PathGeometry, id: Id, type: AnchorType): PathGeometry {
  const idx = g.anchors.findIndex((a) => a.id === id);
  if (idx < 0) return g;
  const a = g.anchors[idx];
  let next: Anchor;
  if (type === 'corner') {
    next = { ...a, type, hin: null, hout: null };
  } else if (!a.hin && !a.hout) {
    next = { ...autoSmoothAnchor(g, idx), type };
  } else {
    // Keep existing handles but enforce the new constraint, driven by the out-handle.
    const driver = a.hout ?? neg(a.hin!);
    const dir = normalize(driver);
    const outLen = a.hout ? len(a.hout) : len(a.hin!);
    const inLen = type === 'symmetric' ? outLen : a.hin ? len(a.hin) : outLen;
    next = { ...a, type, hout: scale(dir, outLen), hin: scale(dir, -inLen) };
  }
  const anchors = g.anchors.slice();
  anchors[idx] = next;
  return { ...g, anchors };
}

/** Catmull-Rom style tangent for anchor idx (handles at ~1/3 of neighbour distance). */
export function autoSmoothAnchor(g: PathGeometry, idx: number, tension = 1): Anchor {
  const n = g.anchors.length;
  const a = g.anchors[idx];
  const hasPrev = g.closed || idx > 0;
  const hasNext = g.closed || idx < n - 1;
  const prev = hasPrev ? g.anchors[(idx - 1 + n) % n] : null;
  const next = hasNext ? g.anchors[(idx + 1) % n] : null;
  const p = anchorPos(a);
  if (!prev && !next) return a;
  const pp = prev ? anchorPos(prev) : p;
  const np = next ? anchorPos(next) : p;
  const tangent = normalize(sub(np, pp));
  const k = tension / 3;
  return {
    ...a,
    type: 'smooth',
    hin: prev ? scale(tangent, -dist(p, pp) * k) : null,
    hout: next ? scale(tangent, dist(p, np) * k) : null,
  };
}

/** Auto-smooths the given anchors (all when ids is empty). */
export function smoothAnchors(g: PathGeometry, ids?: Set<Id>, tension = 1): PathGeometry {
  return {
    ...g,
    anchors: g.anchors.map((a, i) => (!ids || ids.size === 0 || ids.has(a.id) ? autoSmoothAnchor(g, i, tension) : a)),
  };
}

/**
 * Applies a handle drag respecting the anchor type.
 * `which` is the handle being dragged; `value` is its new offset relative to the anchor.
 * With `breakHandles` the anchor becomes a corner and only the dragged handle moves.
 */
export function setHandle(a: Anchor, which: 'in' | 'out', value: Vec2, breakHandles = false): Anchor {
  const v = isZero(value) ? null : value;
  if (breakHandles || a.type === 'corner') {
    return which === 'in' ? { ...a, hin: v, type: breakHandles ? 'corner' : a.type } : { ...a, hout: v, type: breakHandles ? 'corner' : a.type };
  }
  const other = which === 'in' ? a.hout : a.hin;
  let mirrored: Vec2 | null = other;
  if (v) {
    const dir = normalize(v);
    if (a.type === 'symmetric') mirrored = scale(dir, -len(v));
    else if (other) mirrored = scale(dir, -len(other));
  }
  return which === 'in' ? { ...a, hin: v, hout: mirrored } : { ...a, hout: v, hin: mirrored };
}

/** Closes an open path. */
export function closePath(g: PathGeometry): PathGeometry {
  if (g.closed || g.anchors.length < 3) return g;
  return { ...g, closed: true };
}

/**
 * Opens a closed path. With an anchor id, the path is cut at that anchor
 * (producing two coincident endpoints); otherwise the closing segment is removed.
 */
export function openPath(g: PathGeometry, atAnchorId?: Id): PathGeometry {
  if (!g.closed) return g;
  const idx = atAnchorId ? g.anchors.findIndex((a) => a.id === atAnchorId) : -1;
  if (idx < 0) return { ...g, closed: false };
  const rotated = [...g.anchors.slice(idx), ...g.anchors.slice(0, idx)];
  const cut = rotated[0];
  const start: Anchor = { ...cut, hin: null, type: 'corner' };
  const end: Anchor = { ...cut, id: uid('a'), hout: null, type: 'corner' };
  return { ...g, anchors: [start, ...rotated.slice(1), end], closed: false };
}

/** Reverses path direction. */
export function reversePath(g: PathGeometry): PathGeometry {
  return { ...g, anchors: g.anchors.slice().reverse().map((a) => ({ ...a, hin: a.hout, hout: a.hin })) };
}

/** Polyline of the path in local coordinates (used by simplify and hit tests). */
export function flattenGeometry(g: PathGeometry, tolerance = 0.5): Vec2[] {
  const out: Vec2[] = [];
  for (const s of segments(g)) {
    const pts = flatten(s, tolerance);
    if (out.length) pts.shift();
    out.push(...pts);
  }
  return out;
}

/**
 * Simplifies a path: re-fits it with as few Bezier segments as the tolerance allows.
 * Sharp corners (angle change above `cornerAngle` degrees at corner anchors) are preserved.
 */
export function simplifyGeometry(g: PathGeometry, tolerance: number, cornerAngle = 50): PathGeometry {
  if (g.anchors.length < 3) return g;
  const n = g.anchors.length;
  const segs = segments(g);
  // Determine which anchors are hard corners that must be kept.
  const isCorner = (i: number): boolean => {
    if (!g.closed && (i === 0 || i === n - 1)) return true;
    const a = g.anchors[i];
    const inDir = normalize(a.hin ? neg(a.hin) : sub(anchorPos(a), anchorPos(g.anchors[(i - 1 + n) % n])));
    const outDir = normalize(a.hout ? a.hout : sub(anchorPos(g.anchors[(i + 1) % n]), anchorPos(a)));
    const cos = inDir.x * outDir.x + inDir.y * outDir.y;
    return Math.acos(Math.max(-1, Math.min(1, cos))) * (180 / Math.PI) > cornerAngle;
  };
  const corners = g.anchors.map((_, i) => isCorner(i));
  let startIdx = corners.findIndex(Boolean);
  const allSmoothClosed = startIdx < 0;
  if (allSmoothClosed) startIdx = 0;

  // Build runs of polyline between corners.
  const runs: Vec2[][] = [];
  let run: Vec2[] = [];
  const total = segs.length;
  for (let k = 0; k < total; k++) {
    const si = (startIdx + k) % n;
    const pts = flatten(segs[si], Math.max(0.25, tolerance / 4));
    if (run.length) pts.shift();
    run.push(...pts);
    const endAnchor = (si + 1) % n;
    if (corners[endAnchor] || k === total - 1) {
      runs.push(run);
      run = [];
    }
  }

  const anchors: Anchor[] = [];
  const offset = (from: Vec2, to: Vec2): Vec2 | null => (isZero(sub(to, from)) ? null : sub(to, from));
  for (const r of runs) {
    fitCurve(r, tolerance).forEach((c, ci) => {
      const out = offset(c[0], c[1]);
      if (anchors.length === 0) {
        anchors.push(makeAnchor(c[0].x, c[0].y, null, out, 'corner'));
      } else {
        const last = anchors[anchors.length - 1];
        // Joints inside a run are tangent-continuous; run boundaries are corners.
        anchors[anchors.length - 1] = { ...last, hout: out, type: ci === 0 ? 'corner' : 'smooth' };
      }
      anchors.push(makeAnchor(c[3].x, c[3].y, offset(c[3], c[2]), null, 'smooth'));
    });
  }
  if (anchors.length < 2) return g;

  if (g.closed) {
    // The final anchor coincides with the first: merge them.
    const last = anchors.pop()!;
    const first = anchors[0];
    anchors[0] = { ...first, hin: last.hin, type: allSmoothClosed ? 'smooth' : 'corner' };
    if (anchors.length < 2) return g;
  } else {
    anchors[anchors.length - 1] = { ...anchors[anchors.length - 1], type: 'corner' };
  }
  return { ...g, anchors, closed: g.closed };
}

/** Finds the segment and parameter closest to point p (local coordinates). */
export function nearestOnPath(g: PathGeometry, p: Vec2, nearestT: (c: Cubic, p: Vec2) => { t: number; point: Vec2; distance: number }) {
  let best = { segment: -1, t: 0, point: p, distance: Infinity };
  segments(g).forEach((s, i) => {
    const r = nearestT(s, p);
    if (r.distance < best.distance) best = { segment: i, t: r.t, point: r.point, distance: r.distance };
  });
  return best;
}
