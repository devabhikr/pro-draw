/**
 * Node editing (direct selection) tool.
 *  - Click a shape to edit its nodes. Click / Shift-click anchors to select; drag to move.
 *  - Drag a handle to reshape; Alt-drag breaks a smooth node into a corner.
 *  - Drag a segment to bend it. Double-click a segment to insert a node.
 *  - Double-click a node to toggle corner ↔ smooth. Delete removes selected nodes.
 *  - Drag on empty canvas for a marquee; arrow keys nudge (Shift = 10px).
 */
import { layerLocked } from '../document/groups';
import type { Id, ProjectDocument, SceneObject, Vec2 } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { anchorKey, selectionStore } from '@/stores/selectionStore';
import { toolStore } from '@/stores/toolStore';
import { applyToVector, invert, fromTransform } from '../math/matrix';
import { snapAngle, sub } from '../math/vec';
import { nearestT } from '../bezier/cubic';
import { convertAnchor, deleteAnchors, insertAnchor, nearestOnPath, segment, setHandle } from '../paths/pathOps';
import { hitAnchor, hitHandle, visibleNodes } from '../selection/nodeHandles';
import { hitTestDocument, normalizeRect, rectContainsPoint, toLocal } from '../selection/geometry';
import { removeObjects, updateObject } from '../document/mutations';
import { screenTol, snap } from './helpers';
import type { Tool, ToolPointer } from './types';

type Drag =
  | { kind: 'anchors'; base: ProjectDocument; start: Vec2; primary: { objectId: Id; anchorId: Id } }
  | { kind: 'handle'; base: ProjectDocument; objectId: Id; anchorId: Id; which: 'in' | 'out' }
  | { kind: 'segment'; base: ProjectDocument; objectId: Id; segment: number; t: number; start: Vec2 }
  | { kind: 'marquee'; start: Vec2; additive: boolean; prior: Set<string> }
  | null;

let drag: Drag = null;
let moved = false;

const HIT_PX = 7;

function nodes() {
  const doc = documentStore.getState().doc;
  const sel = selectionStore.getState();
  return visibleNodes(doc, sel.objectIds, sel.anchors);
}

function editableSelected(): SceneObject[] {
  const doc = documentStore.getState().doc;
  return selectionStore
    .getState()
    .objectIds.map((id) => doc.objects[id])
    .filter((o): o is SceneObject => !!o && !o.locked && !(doc.layers[o.layerId] && layerLocked(doc, doc.layers[o.layerId])));
}

/** Nearest segment of any selected path under the point. */
function hitSegment(p: Vec2, tolPx = HIT_PX) {
  let best: { objectId: Id; segment: number; t: number; point: Vec2; distance: number } | null = null;
  for (const o of editableSelected()) {
    const local = toLocal(o, p);
    const r = nearestOnPath(o.geometry, local, nearestT);
    if (r.segment < 0) continue;
    // Compare distances in world units (account for object scale).
    const avg = (Math.abs(o.transform.scaleX) + Math.abs(o.transform.scaleY)) / 2;
    const d = r.distance * avg;
    if (d <= screenTol(tolPx) && (!best || d < best.distance)) best = { objectId: o.id, segment: r.segment, t: r.t, point: r.point, distance: d };
  }
  return best;
}

export function deleteSelectedAnchors(): boolean {
  const sel = selectionStore.getState();
  if (!sel.anchors.size) return false;
  documentStore.getState().apply('Delete points', (d) => {
    let doc = d;
    for (const oid of sel.objectIds) {
      const ids = sel.anchorIdsFor(oid);
      if (!ids.size) continue;
      const o = doc.objects[oid];
      if (!o) continue;
      const g = deleteAnchors(o.geometry, ids);
      doc = g ? updateObject(doc, oid, (obj) => ({ ...obj, geometry: g })) : removeObjects(doc, [oid]);
    }
    return doc;
  });
  selectionStore.getState().setAnchors([]);
  return true;
}

function nudgeAnchors(dx: number, dy: number) {
  const sel = selectionStore.getState();
  documentStore.getState().apply('Nudge points', (d) => moveAnchors(d, sel.anchors, { x: dx, y: dy }));
}

function moveAnchors(doc: ProjectDocument, keys: Set<string>, worldDelta: Vec2): ProjectDocument {
  const byObject = new Map<Id, Set<Id>>();
  for (const k of keys) {
    const [oid, aid] = k.split(':');
    if (!byObject.has(oid)) byObject.set(oid, new Set());
    byObject.get(oid)!.add(aid);
  }
  let d = doc;
  for (const [oid, ids] of byObject) {
    d = updateObject(d, oid, (o) => {
      const ld = applyToVector(invert(fromTransform(o.transform)), worldDelta);
      return { ...o, geometry: { ...o.geometry, anchors: o.geometry.anchors.map((a) => (ids.has(a.id) ? { ...a, x: a.x + ld.x, y: a.y + ld.y } : a)) } };
    });
  }
  return d;
}

export const NodeTool: Tool = {
  id: 'node',
  label: 'Node Edit',
  hint: 'Drag nodes or handles. Alt-drag a handle to break it. Drag a curve to bend it. Double-click a curve to add a node, a node to toggle corner/smooth.',
  cursor: () => (toolStore.getState().interaction.hoverSegment ? 'copy' : 'default'),

  onDeactivate() {
    selectionStore.getState().setAnchors([]);
  },

  onDown(p: ToolPointer) {
    if (p.button !== 0) return;
    moved = false;
    const doc = documentStore.getState().doc;
    const sel = selectionStore.getState();
    const tol = screenTol(HIT_PX);
    const { anchors, handles } = nodes();
    const editable = new Set(editableSelected().map((o) => o.id));

    const h = hitHandle(handles, p.doc, tol);
    if (h && editable.has(h.objectId)) {
      drag = { kind: 'handle', base: doc, objectId: h.objectId, anchorId: h.anchorId, which: h.which };
      documentStore.getState().begin();
      return;
    }
    const a = hitAnchor(anchors, p.doc, tol);
    if (a && editable.has(a.objectId)) {
      const key = anchorKey(a.objectId, a.anchorId);
      if (p.shift) {
        const next = new Set(sel.anchors);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        sel.setAnchors(next);
      } else if (!sel.anchors.has(key)) {
        sel.setAnchors([key]);
      }
      if (selectionStore.getState().anchors.has(key)) {
        drag = { kind: 'anchors', base: doc, start: p.doc, primary: { objectId: a.objectId, anchorId: a.anchorId } };
        documentStore.getState().begin();
      }
      return;
    }
    const seg = hitSegment(p.doc);
    if (seg) {
      drag = { kind: 'segment', base: doc, objectId: seg.objectId, segment: seg.segment, t: seg.t, start: p.doc };
      documentStore.getState().begin();
      return;
    }
    const hit = hitTestDocument(doc, p.doc, { tolerance: tol, interiorOfClosed: true });
    if (hit) {
      if (p.shift) sel.toggleObject(hit.id);
      else if (!sel.objectIds.includes(hit.id)) sel.setObjects([hit.id]);
      sel.setAnchors(p.shift ? sel.anchors : []);
      return;
    }
    drag = { kind: 'marquee', start: p.doc, additive: p.shift, prior: new Set(sel.anchors) };
  },

  onMove(p: ToolPointer, dragging: boolean) {
    if (!dragging || !drag) {
      const seg = hitAnchor(nodes().anchors, p.doc, screenTol(HIT_PX)) ? null : hitSegment(p.doc);
      const prev = toolStore.getState().interaction.hoverSegment;
      if (seg || prev) {
        toolStore.getState().setInteraction({
          hoverSegment: seg ? { objectId: seg.objectId, point: p.doc } : null,
          status: seg ? 'Drag to bend this curve · double-click to add a node' : '',
        });
      }
      return;
    }
    moved = true;
    const d = drag;
    if (d.kind === 'marquee') {
      toolStore.getState().setInteraction({ marquee: normalizeRect(d.start, p.doc) });
      return;
    }
    if (d.kind === 'anchors') {
      let delta = sub(p.doc, d.start);
      if (p.shift) delta = snapAngle(delta, 45);
      // Snap the grabbed anchor to the grid, carry the others along.
      const po = d.base.objects[d.primary.objectId];
      const pa = po?.geometry.anchors.find((x) => x.id === d.primary.anchorId);
      if (po && pa) {
        const m = fromTransform(po.transform);
        const world = { x: m[0] * pa.x + m[2] * pa.y + m[4], y: m[1] * pa.x + m[3] * pa.y + m[5] };
        const target = snap({ x: world.x + delta.x, y: world.y + delta.y });
        delta = sub(target, world);
      }
      const keys = selectionStore.getState().anchors;
      documentStore.getState().preview(() => moveAnchors(d.base, keys, delta));
      return;
    }
    if (d.kind === 'handle') {
      documentStore.getState().preview(() =>
        updateObject(d.base, d.objectId, (o) => {
          const local = toLocal(o, p.doc);
          return {
            ...o,
            geometry: {
              ...o.geometry,
              anchors: o.geometry.anchors.map((a) => {
                if (a.id !== d.anchorId) return a;
                let v = sub(local, a);
                if (p.shift) v = snapAngle(v, 45);
                return setHandle(a, d.which, v, p.alt);
              }),
            },
          };
        }),
      );
      return;
    }
    if (d.kind === 'segment') {
      documentStore.getState().preview(() =>
        updateObject(d.base, d.objectId, (o) => {
          const g = o.geometry;
          const n = g.anchors.length;
          const ia = d.segment;
          const ib = (d.segment + 1) % n;
          const t = Math.min(0.9, Math.max(0.1, d.t));
          const ld = applyToVector(invert(fromTransform(o.transform)), sub(p.doc, d.start));
          // Move both control points so the grabbed point B(t) follows the cursor exactly:
          // ΔB = 3t(1-t)c[(1-t)² + t²]·D  with  Δp1 = (1-t)c·D,  Δp2 = t·c·D.
          const c = 1 / (3 * t * (1 - t) * ((1 - t) ** 2 + t ** 2));
          const [p0, , , p3] = segment(g, ia);
          // Straight segments get handles at 1/3 before bending.
          const out0 = g.anchors[ia].hout ?? { x: (p3.x - p0.x) / 3, y: (p3.y - p0.y) / 3 };
          const in1 = g.anchors[ib].hin ?? { x: (p0.x - p3.x) / 3, y: (p0.y - p3.y) / 3 };
          const anchors = g.anchors.slice();
          anchors[ia] = setHandle(anchors[ia], 'out', { x: out0.x + ld.x * (1 - t) * c, y: out0.y + ld.y * (1 - t) * c });
          anchors[ib] = setHandle(anchors[ib], 'in', { x: in1.x + ld.x * t * c, y: in1.y + ld.y * t * c });
          return { ...o, geometry: { ...g, anchors } };
        }),
      );
    }
  },

  onUp(p: ToolPointer) {
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.kind === 'marquee') {
      toolStore.getState().setInteraction({ marquee: null });
      const sel = selectionStore.getState();
      if (!moved) {
        if (!d.additive) {
          sel.setAnchors([]);
          sel.clear();
        }
        return;
      }
      const r = normalizeRect(d.start, p.doc);
      const next = d.additive ? new Set(d.prior) : new Set<string>();
      for (const a of nodes().anchors) if (rectContainsPoint(r, a.pos)) next.add(anchorKey(a.objectId, a.anchorId));
      sel.setAnchors(next);
      return;
    }
    const label = d.kind === 'anchors' ? 'Move points' : d.kind === 'handle' ? 'Adjust handle' : 'Bend curve';
    if (moved) documentStore.getState().commit(label);
    else documentStore.getState().cancel();
  },

  onDoubleClick(p: ToolPointer) {
    const tol = screenTol(HIT_PX);
    const a = hitAnchor(nodes().anchors, p.doc, tol);
    const editable = new Set(editableSelected().map((o) => o.id));
    if (a && editable.has(a.objectId)) {
      documentStore.getState().apply('Convert point', (d) =>
        updateObject(d, a.objectId, (o) => ({ ...o, geometry: convertAnchor(o.geometry, a.anchorId, a.type === 'corner' ? 'smooth' : 'corner') })),
      );
      return;
    }
    const seg = hitSegment(p.doc);
    if (seg) {
      let newId = '';
      documentStore.getState().apply('Add point', (d) =>
        updateObject(d, seg.objectId, (o) => {
          const r = insertAnchor(o.geometry, seg.segment, seg.t);
          newId = r.anchorId;
          return { ...o, geometry: r.geometry };
        }),
      );
      if (newId) selectionStore.getState().setAnchors([anchorKey(seg.objectId, newId)]);
    }
  },

  onKeyDown(e: KeyboardEvent) {
    const sel = selectionStore.getState();
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel.anchors.size) return deleteSelectedAnchors();
    if (e.key === 'Escape' && sel.anchors.size) {
      sel.setAnchors([]);
      return true;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a' && sel.objectIds.length) {
      const doc = documentStore.getState().doc;
      sel.setAnchors(sel.objectIds.flatMap((oid) => doc.objects[oid]?.geometry.anchors.map((a) => anchorKey(oid, a.id)) ?? []));
      return true;
    }
    if (e.key.startsWith('Arrow') && sel.anchors.size) {
      const step = e.shiftKey ? 10 : 1;
      const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
      const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
      nudgeAnchors(dx, dy);
      return true;
    }
    return false;
  },
};
