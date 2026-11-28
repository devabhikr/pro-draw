/**
 * Pen tool (Illustrator-style).
 *  - Click: corner anchor.  Click-drag: smooth (symmetric) anchor; Alt while dragging breaks the handles.
 *  - Shift constrains handles / segments to 45°.
 *  - Click the first anchor to close the path (drag while closing to curve the closing segment).
 *  - Click the last anchor to remove its outgoing handle (sharp turn next).
 *  - Click the endpoint of a selected open path to continue drawing it.
 *  - Enter / Esc finishes an open path, Backspace removes the last anchor.
 */
import type { Anchor, PathGeometry, Vec2 } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { toolStore } from '@/stores/toolStore';
import { add, dist, neg, snapAngle, sub } from '../math/vec';
import { applyToPoint, applyToVector, fromTransform, invert } from '../math/matrix';
import { makeAnchor } from '../paths/pathOps';
import { addObject, updateObject } from '../document/mutations';
import { createPathObject } from '@/services/projectService';
import { screenTol, snap, writableLayerId } from './helpers';
import type { Tool, ToolPointer } from './types';

const CLOSE_PX = 9;

interface PenSession {
  dragging: boolean;
  mode: 'place' | 'close';
  dragIndex: number;
  downAt: Vec2;
}

let session: PenSession | null = null;

const draft = () => toolStore.getState().interaction.penDraft;
const setDraft = (anchors: Anchor[] | null) => toolStore.getState().setInteraction({ penDraft: anchors });

function constrain(from: Vec2, to: Vec2, shift: boolean): Vec2 {
  return shift ? add(from, snapAngle(sub(to, from), 45)) : to;
}

/** Finds an open, selected path whose endpoint is under the cursor. */
function findContinuableEndpoint(p: Vec2): { objectId: string; end: 'start' | 'end' } | null {
  const doc = documentStore.getState().doc;
  const tol = screenTol(CLOSE_PX);
  for (const id of selectionStore.getState().objectIds) {
    const o = doc.objects[id];
    if (!o || o.geometry.closed || o.locked || o.geometry.anchors.length < 1) continue;
    const m = fromTransform(o.transform);
    const as = o.geometry.anchors;
    if (dist(applyToPoint(m, as[as.length - 1]), p) <= tol) return { objectId: id, end: 'end' };
    if (dist(applyToPoint(m, as[0]), p) <= tol) return { objectId: id, end: 'start' };
  }
  return null;
}

function worldAnchors(objectId: string, end: 'start' | 'end'): Anchor[] {
  const o = documentStore.getState().doc.objects[objectId];
  const m = fromTransform(o.transform);
  let as = o.geometry.anchors.map((a) => {
    const p = applyToPoint(m, a);
    return { ...a, x: p.x, y: p.y, hin: a.hin && applyToVector(m, a.hin), hout: a.hout && applyToVector(m, a.hout) };
  });
  if (end === 'start') as = as.reverse().map((a) => ({ ...a, hin: a.hout, hout: a.hin }));
  return as;
}

export function finishPath(closed: boolean): void {
  const anchors = draft();
  const ix = toolStore.getState().interaction;
  session = null;
  toolStore.getState().setInteraction({ penDraft: null, penCanClose: false, penContinue: null });
  if (!anchors) return;
  const cont = ix.penContinue;
  if (cont) {
    const o = documentStore.getState().doc.objects[cont.objectId];
    if (!o) return;
    const inv = invert(fromTransform(o.transform));
    let local = anchors.map((a) => {
      const p = applyToPoint(inv, a);
      return { ...a, x: p.x, y: p.y, hin: a.hin && applyToVector(inv, a.hin), hout: a.hout && applyToVector(inv, a.hout) };
    });
    if (cont.end === 'start') local = local.reverse().map((a) => ({ ...a, hin: a.hout, hout: a.hin }));
    const geometry: PathGeometry = { anchors: local, closed: closed && local.length >= 2 };
    documentStore.getState().apply(closed ? 'Close path' : 'Extend path', (d) =>
      updateObject(d, o.id, (obj) => ({ ...obj, geometry, fill: geometry.closed && obj.fill.kind === 'none' ? toolStore.getState().fill : obj.fill })),
    );
    return;
  }
  if (anchors.length < 2) return;
  const layerId = writableLayerId();
  if (!layerId) return;
  const t = toolStore.getState();
  const geometry: PathGeometry = { anchors, closed };
  const doc = documentStore.getState().doc;
  const count = Object.keys(doc.objects).length + 1;
  const obj = createPathObject(geometry, layerId, { fill: t.fill, stroke: t.stroke }, closed ? `Shape ${count}` : `Path ${count}`);
  documentStore.getState().apply(closed ? 'Draw closed shape' : 'Draw path', (d) => addObject(d, obj));
  selectionStore.getState().setObjects([obj.id]);
}

function cancel() {
  session = null;
  toolStore.getState().setInteraction({ penDraft: null, penCanClose: false, penContinue: null, penCursor: null });
}

export const PenTool: Tool = {
  id: 'pen',
  label: 'Pen',
  hint: 'Click for corners, drag for curves. Click the first point to close. Enter/Esc to finish, Backspace to undo a point. Alt-drag breaks handles.',
  cursor: () => (toolStore.getState().interaction.penCanClose ? 'url("data:image/svg+xml;utf8,<svg xmlns=%27http://www.w3.org/2000/svg%27 width=%2724%27 height=%2724%27><path d=%27M4 2l6 16 2-6 6-2z%27 fill=%27white%27 stroke=%27black%27/><circle cx=%2718%27 cy=%2718%27 r=%274%27 fill=%27none%27 stroke=%27black%27 stroke-width=%272%27/></svg>") 4 2, crosshair' : 'crosshair'),

  onDeactivate() {
    const d = draft();
    if (d && d.length >= 2) finishPath(false);
    else cancel();
  },

  onDown(p: ToolPointer) {
    if (p.button !== 0) return;
    const anchors = draft();
    const tol = screenTol(CLOSE_PX);
    if (!anchors) {
      const cont = findContinuableEndpoint(p.doc);
      if (cont) {
        toolStore.getState().setInteraction({ penDraft: worldAnchors(cont.objectId, cont.end), penContinue: cont });
        session = { dragging: true, mode: 'place', dragIndex: draft()!.length - 1, downAt: p.doc };
        return;
      }
      const pt = snap(p.doc);
      setDraft([makeAnchor(pt.x, pt.y)]);
      session = { dragging: true, mode: 'place', dragIndex: 0, downAt: pt };
      return;
    }
    const first = anchors[0];
    const last = anchors[anchors.length - 1];
    if (anchors.length >= 2 && dist(first, p.doc) <= tol) {
      session = { dragging: true, mode: 'close', dragIndex: 0, downAt: { x: first.x, y: first.y } };
      return;
    }
    if (dist(last, p.doc) <= tol) {
      // Clicking the last anchor retracts its out-handle so the next segment starts sharply.
      setDraft([...anchors.slice(0, -1), { ...last, hout: null, type: 'corner' }]);
      session = { dragging: true, mode: 'place', dragIndex: anchors.length - 1, downAt: { x: last.x, y: last.y } };
      return;
    }
    const pt = constrain(last, snap(p.doc), p.shift);
    setDraft([...anchors, makeAnchor(pt.x, pt.y)]);
    session = { dragging: true, mode: 'place', dragIndex: anchors.length, downAt: pt };
  },

  onMove(p: ToolPointer) {
    const anchors = draft();
    const tol = screenTol(CLOSE_PX);
    if (session?.dragging && anchors) {
      const a = anchors[session.dragIndex];
      let d = sub(p.doc, session.downAt);
      if (p.shift) d = snapAngle(d, 45);
      if (Math.hypot(d.x, d.y) < tol / 3) d = { x: 0, y: 0 };
      const zero = d.x === 0 && d.y === 0;
      let next: Anchor;
      if (session.mode === 'close') {
        next = p.alt || zero ? { ...a, hin: zero ? a.hin : neg(d), type: zero ? a.type : 'corner' } : { ...a, hin: neg(d), hout: d, type: 'symmetric' };
      } else if (p.alt) {
        next = { ...a, hout: zero ? null : d, type: 'corner' };
      } else {
        next = { ...a, hout: zero ? null : d, hin: zero ? a.hin : neg(d), type: zero ? a.type : 'symmetric' };
      }
      const copy = anchors.slice();
      copy[session.dragIndex] = next;
      toolStore.getState().setInteraction({ penDraft: copy, penCursor: p.doc });
      return;
    }
    const canClose = !!anchors && anchors.length >= 2 && dist(anchors[0], p.doc) <= tol;
    const cursor = anchors ? constrain(anchors[anchors.length - 1], snap(p.doc), p.shift) : snap(p.doc);
    const overEndpoint = !anchors && !!findContinuableEndpoint(p.doc);
    toolStore.getState().setInteraction({
      penCursor: cursor,
      penCanClose: canClose,
      status: canClose ? 'Click to close the shape' : overEndpoint ? 'Click to continue this path' : '',
    });
  },

  onUp() {
    if (!session) return;
    const mode = session.mode;
    session.dragging = false;
    if (mode === 'close') finishPath(true);
  },

  onKeyDown(e) {
    const anchors = draft();
    if (!anchors) return false;
    if (e.key === 'Enter' || e.key === 'Escape') {
      if (anchors.length >= 2 || toolStore.getState().interaction.penContinue) finishPath(false);
      else cancel();
      return true;
    }
    if (e.key === 'Backspace' || e.key === 'Delete') {
      if (anchors.length <= 1) cancel();
      else setDraft(anchors.slice(0, -1).map((a, i, arr) => (i === arr.length - 1 ? a : a)));
      return true;
    }
    if (e.key.toLowerCase() === 'c' && !e.ctrlKey && !e.metaKey && anchors.length >= 3) {
      finishPath(true);
      return true;
    }
    return false;
  },
};
