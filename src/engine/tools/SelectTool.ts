/**
 * Selection tool: click / Shift-click to select, marquee, drag to move (Alt-drag duplicates),
 * scale handles (Shift = proportional, Alt = from centre), rotate handle (Shift = 15° steps).
 * Double-click a shape to edit its nodes.
 */
import type { Id, ProjectDocument, Transform, Vec2 } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { toolStore } from '@/stores/toolStore';
import { sub } from '../math/vec';
import { layerLocked } from '../document/groups';
import { duplicateObjects, updateObjects, updateObject } from '../document/mutations';
import { hitTestDocument, normalizeRect, objectsInRect, selectionBounds } from '../selection/geometry';
import { boxHandles, centerOf, hitBoxHandle, rotateTransform, scaleTransform } from '../selection/transformBox';
import { screenTol, snap } from './helpers';
import type { Tool, ToolPointer } from './types';

export const ROTATE_HANDLE_PX = 26;

type Drag =
  | { kind: 'move'; base: ProjectDocument; start: Vec2; ids: Id[]; duplicated: boolean }
  | { kind: 'scale'; base: ProjectDocument; id: Id; t0: Transform; hx: number; hy: number }
  | { kind: 'rotate'; base: ProjectDocument; id: Id; t0: Transform; startAngle: number; center: Vec2 }
  | { kind: 'marquee'; start: Vec2; additive: boolean; prior: Id[] }
  | null;

let drag: Drag = null;
let moved = false;

export function selectableIds(ids: Id[], doc = documentStore.getState().doc): Id[] {
  return ids.filter((id) => {
    const o = doc.objects[id];
    const l = o && doc.layers[o.layerId];
    return o && !o.locked && !(l && layerLocked(doc, l));
  });
}

/** Starts a move drag for the current selection. */
export function beginMove(p: ToolPointer): void {
  const ids = selectableIds(selectionStore.getState().objectIds);
  if (!ids.length) return;
  drag = { kind: 'move', base: documentStore.getState().doc, start: p.doc, ids, duplicated: false };
  moved = false;
  documentStore.getState().begin();
}

function previewMove(p: ToolPointer) {
  if (!drag || drag.kind !== 'move') return;
  const d = drag;
  if (p.alt && !d.duplicated) {
    // Alt-drag duplicates: move the copies, leave originals in place.
    const r = duplicateObjects(d.base, d.ids, { x: 0, y: 0 });
    d.base = r.doc;
    d.ids = r.ids;
    d.duplicated = true;
    selectionStore.getState().setObjects(r.ids);
  }
  let delta = sub(p.doc, d.start);
  if (p.shift) delta = Math.abs(delta.x) > Math.abs(delta.y) ? { x: delta.x, y: 0 } : { x: 0, y: delta.y };
  const b = selectionBounds(d.base, d.ids);
  if (b) {
    const target = snap({ x: b.minX + delta.x, y: b.minY + delta.y });
    delta = { x: target.x - b.minX, y: target.y - b.minY };
  }
  const set = new Set(d.ids);
  documentStore.getState().preview(() =>
    updateObjects(d.base, set, (o) => ({ ...o, transform: { ...o.transform, x: o.transform.x + delta.x, y: o.transform.y + delta.y } })),
  );
}

function endMove() {
  if (!drag || drag.kind !== 'move') return;
  const dup = drag.duplicated;
  drag = null;
  if (moved) documentStore.getState().commit(dup ? 'Duplicate' : 'Move');
  else documentStore.getState().cancel();
}

export function nudgeSelection(dx: number, dy: number): boolean {
  const ids = selectableIds(selectionStore.getState().objectIds);
  if (!ids.length) return false;
  documentStore.getState().apply('Nudge', (d) => updateObjects(d, ids, (o) => ({ ...o, transform: { ...o.transform, x: o.transform.x + dx, y: o.transform.y + dy } })));
  return true;
}

function arrowKeys(e: KeyboardEvent): boolean {
  if (!e.key.startsWith('Arrow')) return false;
  const step = e.shiftKey ? 10 : 1;
  const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
  const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
  return nudgeSelection(dx, dy);
}

export const SelectTool: Tool = {
  id: 'select',
  label: 'Select',
  hint: 'Click to select, Shift-click to add, drag to move (Alt-drag duplicates). Drag handles to scale or rotate. Double-click to edit nodes.',
  cursor: 'default',

  onDown(p) {
    if (p.button !== 0) return;
    moved = false;
    const doc = documentStore.getState().doc;
    const sel = selectionStore.getState();
    const tol = screenTol(6);
    const ids = selectableIds(sel.objectIds);
    if (ids.length === 1) {
      const o = doc.objects[ids[0]];
      const h = hitBoxHandle(boxHandles(o, screenTol(ROTATE_HANDLE_PX)), p.doc, screenTol(7));
      if (h?.kind === 'scale') {
        drag = { kind: 'scale', base: doc, id: o.id, t0: o.transform, hx: h.hx, hy: h.hy };
        documentStore.getState().begin();
        return;
      }
      if (h?.kind === 'rotate') {
        const c = centerOf(o);
        drag = { kind: 'rotate', base: doc, id: o.id, t0: o.transform, center: c, startAngle: Math.atan2(p.doc.y - c.y, p.doc.x - c.x) };
        documentStore.getState().begin();
        return;
      }
    }
    const hit = hitTestDocument(doc, p.doc, { tolerance: tol, interiorOfClosed: true });
    if (hit) {
      if (p.shift) {
        sel.toggleObject(hit.id);
        if (!selectionStore.getState().objectIds.includes(hit.id)) return;
      } else if (!sel.objectIds.includes(hit.id)) {
        sel.setObjects([hit.id]);
      }
      beginMove(p);
      return;
    }
    drag = { kind: 'marquee', start: p.doc, additive: p.shift, prior: sel.objectIds };
    if (!p.shift) sel.clear();
  },

  onMove(p, dragging) {
    if (!dragging || !drag) {
      const hit = hitTestDocument(documentStore.getState().doc, p.doc, { tolerance: screenTol(6), interiorOfClosed: true });
      const cur = toolStore.getState().interaction.hoverObjectId;
      if ((hit?.id ?? null) !== cur) toolStore.getState().setInteraction({ hoverObjectId: hit?.id ?? null });
      return;
    }
    moved = true;
    const d = drag;
    if (d.kind === 'move') return previewMove(p);
    if (d.kind === 'marquee') {
      const r = normalizeRect(d.start, p.doc);
      toolStore.getState().setInteraction({ marquee: r });
      const inRect = objectsInRect(documentStore.getState().doc, r);
      selectionStore.getState().setObjects(d.additive ? [...new Set([...d.prior, ...inRect])] : inRect);
      return;
    }
    if (d.kind === 'scale') {
      const o = d.base.objects[d.id];
      const t = scaleTransform(o, d.t0, d.hx, d.hy, p.doc, p.shift, p.alt);
      documentStore.getState().preview(() => updateObject(d.base, d.id, (obj) => ({ ...obj, transform: t })));
      return;
    }
    if (d.kind === 'rotate') {
      const o = d.base.objects[d.id];
      const a = Math.atan2(p.doc.y - d.center.y, p.doc.x - d.center.x);
      let deg = d.t0.rotation + ((a - d.startAngle) * 180) / Math.PI;
      if (p.shift) deg = Math.round(deg / 15) * 15;
      const t = rotateTransform(o, d.t0, deg);
      documentStore.getState().preview(() => updateObject(d.base, d.id, (obj) => ({ ...obj, transform: t })));
      toolStore.getState().setInteraction({ status: `Rotation ${Math.round(t.rotation)}°` });
    }
  },

  onUp() {
    const d = drag;
    if (!d) return;
    if (d.kind === 'move') return endMove();
    drag = null;
    if (d.kind === 'marquee') {
      toolStore.getState().setInteraction({ marquee: null });
      return;
    }
    if (moved) documentStore.getState().commit(d.kind === 'scale' ? 'Scale' : 'Rotate');
    else documentStore.getState().cancel();
    toolStore.getState().setInteraction({ status: '' });
  },

  onDoubleClick(p) {
    const hit = hitTestDocument(documentStore.getState().doc, p.doc, { tolerance: screenTol(6), interiorOfClosed: true });
    if (hit) {
      selectionStore.getState().setObjects([hit.id]);
      toolStore.getState().setActive('node');
    }
  },

  onKeyDown: arrowKeys,
};

export const MoveTool: Tool = {
  id: 'move',
  label: 'Move',
  hint: 'Drag anywhere to move the selection. Click a shape to pick it. Alt-drag duplicates, Shift constrains.',
  cursor: 'move',
  onDown(p) {
    if (p.button !== 0) return;
    moved = false;
    const doc = documentStore.getState().doc;
    const sel = selectionStore.getState();
    const hit = hitTestDocument(doc, p.doc, { tolerance: screenTol(6), interiorOfClosed: true });
    if (hit && !sel.objectIds.includes(hit.id)) sel.setObjects(p.shift ? [...sel.objectIds, hit.id] : [hit.id]);
    beginMove(p);
  },
  onMove(p, dragging) {
    if (dragging && drag?.kind === 'move') {
      moved = true;
      previewMove(p);
    }
  },
  onUp() {
    endMove();
  },
  onKeyDown: arrowKeys,
};

