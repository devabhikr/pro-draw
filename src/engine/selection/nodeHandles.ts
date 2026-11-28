/** Which anchors / handles the node editor shows, in world space (shared by overlay + hit testing). */
import type { Id, ProjectDocument, Vec2 } from '@/types/document';
import { applyToPoint, fromTransform } from '../math/matrix';
import { dist } from '../math/vec';
import { handleInPos, handleOutPos } from '../paths/pathOps';
import { anchorKey } from '@/stores/selectionStore';

export interface VisibleAnchor {
  objectId: Id;
  anchorId: Id;
  index: number;
  pos: Vec2;
  selected: boolean;
  type: 'corner' | 'smooth' | 'symmetric';
  isStart: boolean;
}

export interface VisibleHandle {
  objectId: Id;
  anchorId: Id;
  which: 'in' | 'out';
  pos: Vec2;
  anchorPos: Vec2;
}

export function visibleNodes(doc: ProjectDocument, objectIds: Id[], selectedAnchors: Set<string>): { anchors: VisibleAnchor[]; handles: VisibleHandle[] } {
  const anchors: VisibleAnchor[] = [];
  const handles: VisibleHandle[] = [];
  for (const oid of objectIds) {
    const o = doc.objects[oid];
    if (!o || !o.visible) continue;
    const m = fromTransform(o.transform);
    const as = o.geometry.anchors;
    const n = as.length;
    const showHandle = new Set<number>(); // indices whose handles are visible
    as.forEach((a, i) => {
      const selected = selectedAnchors.has(anchorKey(oid, a.id));
      anchors.push({ objectId: oid, anchorId: a.id, index: i, pos: applyToPoint(m, a), selected, type: a.type, isStart: i === 0 && !o.geometry.closed });
      if (selected) {
        showHandle.add(i);
        if (o.geometry.closed || i > 0) showHandle.add((i - 1 + n) % n);
        if (o.geometry.closed || i < n - 1) showHandle.add((i + 1) % n);
      }
    });
    // A small path with nothing selected shows all of its handles, which makes editing discoverable.
    if (n <= 12 && ![...showHandle].length) as.forEach((_, i) => showHandle.add(i));
    for (const i of showHandle) {
      const a = as[i];
      const ap = applyToPoint(m, a);
      const hasPrevSeg = o.geometry.closed || i > 0;
      const hasNextSeg = o.geometry.closed || i < n - 1;
      if (a.hin && hasPrevSeg) handles.push({ objectId: oid, anchorId: a.id, which: 'in', pos: applyToPoint(m, handleInPos(a)), anchorPos: ap });
      if (a.hout && hasNextSeg) handles.push({ objectId: oid, anchorId: a.id, which: 'out', pos: applyToPoint(m, handleOutPos(a)), anchorPos: ap });
    }
  }
  return { anchors, handles };
}

export function hitHandle(handles: VisibleHandle[], p: Vec2, tol: number): VisibleHandle | null {
  let best: VisibleHandle | null = null;
  let bd = tol;
  for (const h of handles) {
    const d = dist(h.pos, p);
    if (d <= bd) {
      bd = d;
      best = h;
    }
  }
  return best;
}

export function hitAnchor(anchors: VisibleAnchor[], p: Vec2, tol: number): VisibleAnchor | null {
  let best: VisibleAnchor | null = null;
  let bd = tol;
  for (const a of anchors) {
    const d = dist(a.pos, p);
    if (d <= bd) {
      bd = d;
      best = a;
    }
  }
  return best;
}
