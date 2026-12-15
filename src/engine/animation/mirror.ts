/**
 * "Matching sides one after another": for a picture that is the same on the
 * left and the right (a butterfly, a face), each part is followed straight
 * away by its twin on the other side, so both sides get the same colour
 * before a new colour is picked.
 *
 * Twins are found by the shapes' boxes: same colour, the same size, the same
 * height, and the same distance from the middle line on opposite sides.
 * Parts without a twin (the body in the middle) keep their place.
 */
import type { Id } from '@/types/document';

export interface MirrorItem {
  id: Id;
  b: { minX: number; minY: number; maxX: number; maxY: number };
  /** Fill colour (or line colour for a shape with no fill), as hex. */
  colour: string;
}

const rgb = (c: string): [number, number, number] | null => {
  let h = c.trim().replace(/^#/, '');
  if (h.length === 3 || h.length === 4) h = [...h.slice(0, 3)].map((x) => x + x).join('');
  if (!/^[0-9a-f]{6}/i.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
};

const same = (a: string, b: string) => {
  const x = rgb(a);
  const y = rgb(b);
  if (!x || !y) return a.toLowerCase() === b.toLowerCase();
  return (x[0] - y[0]) ** 2 + (x[1] - y[1]) ** 2 + (x[2] - y[2]) ** 2 <= 28 * 28;
};

/** Pairs of twins (left/right) for a middle line at x = axis. Map goes both ways. */
export function findTwins(items: MirrorItem[], axis: number, width: number): Map<Id, Id> {
  const info = items.map((it) => {
    const w = Math.max(1, it.b.maxX - it.b.minX);
    const h = Math.max(1, it.b.maxY - it.b.minY);
    return { ...it, w, h, cx: (it.b.minX + it.b.maxX) / 2, cy: (it.b.minY + it.b.maxY) / 2 };
  });
  const cands: { a: number; b: number; score: number }[] = [];
  for (let i = 0; i < info.length; i++) {
    const p = info[i];
    for (let j = i + 1; j < info.length; j++) {
      const q = info[j];
      // Opposite sides of the middle line, and not sitting on it.
      const side = Math.max(2, 0.01 * width);
      if ((p.cx - axis) * (q.cx - axis) >= 0 || Math.abs(p.cx - axis) < side || Math.abs(q.cx - axis) < side) continue;
      const big = Math.max(p.w, p.h, q.w, q.h);
      const tol = Math.max(3, 0.12 * big) + 0.01 * width;
      const dx = Math.abs((p.cx + q.cx) / 2 - axis);
      const dy = Math.abs(p.cy - q.cy);
      if (dx > tol || dy > tol) continue;
      const rw = Math.max(p.w, q.w) / Math.min(p.w, q.w);
      const rh = Math.max(p.h, q.h) / Math.min(p.h, q.h);
      if (rw > 1.35 || rh > 1.35) continue;
      if (!same(p.colour, q.colour)) continue;
      cands.push({ a: i, b: j, score: dx / tol + dy / tol + (rw - 1) + (rh - 1) });
    }
  }
  cands.sort((x, y) => x.score - y.score);
  const twin = new Map<Id, Id>();
  for (const c of cands) {
    const a = info[c.a].id;
    const b = info[c.b].id;
    if (twin.has(a) || twin.has(b)) continue;
    twin.set(a, b);
    twin.set(b, a);
  }
  return twin;
}

/**
 * The middle line: first the middle of the whole drawing, then (once twins are
 * found) the average middle of the pairs, and the twins found again with it.
 */
export function mirrorTwins(items: MirrorItem[]): Map<Id, Id> {
  if (items.length < 2) return new Map();
  const minX = Math.min(...items.map((i) => i.b.minX));
  const maxX = Math.max(...items.map((i) => i.b.maxX));
  const width = Math.max(1, maxX - minX);
  let axis = (minX + maxX) / 2;
  let twin = findTwins(items, axis, width);
  for (let round = 0; round < 2 && twin.size; round++) {
    const byId = new Map(items.map((i) => [i.id, i]));
    const mids: number[] = [];
    for (const [a, b] of twin) {
      if (a > b) continue;
      const p = byId.get(a)!.b;
      const q = byId.get(b)!.b;
      mids.push((p.minX + p.maxX + q.minX + q.maxX) / 4);
    }
    mids.sort((x, y) => x - y);
    const next = mids[Math.floor(mids.length / 2)];
    if (Math.abs(next - axis) < 0.5) break;
    axis = next;
    twin = findTwins(items, axis, width);
  }
  return twin;
}

/** The order with each part's twin moved to come straight after it. */
export function mirrorOrder(ids: Id[], twins: Map<Id, Id>): Id[] {
  const out: Id[] = [];
  const done = new Set<Id>();
  const inList = new Set(ids);
  for (const id of ids) {
    if (done.has(id)) continue;
    out.push(id);
    done.add(id);
    const t = twins.get(id);
    if (t && inList.has(t) && !done.has(t)) {
      out.push(t);
      done.add(t);
    }
  }
  return out;
}
