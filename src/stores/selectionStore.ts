import { createStore } from 'zustand/vanilla';
import type { Id } from '@/types/document';
import { documentStore } from './documentStore';

/** Anchor selection keys are `${objectId}:${anchorId}`. */
export const anchorKey = (objectId: Id, anchorId: Id) => `${objectId}:${anchorId}`;

export interface SelectionState {
  objectIds: Id[];
  anchors: Set<string>;
  activeLayerId: Id;
  setObjects(ids: Id[]): void;
  toggleObject(id: Id): void;
  clear(): void;
  setAnchors(keys: Iterable<string>): void;
  setActiveLayer(id: Id): void;
  anchorIdsFor(objectId: Id): Set<Id>;
}

export const selectionStore = createStore<SelectionState>((set, get) => ({
  objectIds: [],
  anchors: new Set(),
  activeLayerId: documentStore.getState().doc.layerOrder[0],
  setObjects(ids) {
    const keep = new Set(ids);
    const anchors = new Set([...get().anchors].filter((k) => keep.has(k.split(':')[0])));
    set({ objectIds: ids, anchors });
    // Selecting an object makes its layer active.
    const first = documentStore.getState().doc.objects[ids[ids.length - 1]];
    if (first && first.layerId !== get().activeLayerId) set({ activeLayerId: first.layerId });
  },
  toggleObject(id) {
    const cur = get().objectIds;
    get().setObjects(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  },
  clear() {
    set({ objectIds: [], anchors: new Set() });
  },
  setAnchors(keys) {
    set({ anchors: new Set(keys) });
  },
  setActiveLayer(id) {
    set({ activeLayerId: id });
  },
  anchorIdsFor(objectId) {
    const out = new Set<Id>();
    const prefix = `${objectId}:`;
    for (const k of get().anchors) if (k.startsWith(prefix)) out.add(k.slice(prefix.length));
    return out;
  },
}));

// Keep the selection consistent with the document (undo, delete, load…).
documentStore.subscribe((s, prev) => {
  if (s.doc === prev.doc) return;
  const sel = selectionStore.getState();
  const objs = sel.objectIds.filter((id) => s.doc.objects[id]);
  const anchors = [...sel.anchors].filter((k) => {
    const [oid, aid] = k.split(':');
    return s.doc.objects[oid]?.geometry.anchors.some((a) => a.id === aid);
  });
  const patch: Partial<SelectionState> = {};
  if (objs.length !== sel.objectIds.length) patch.objectIds = objs;
  if (anchors.length !== sel.anchors.size) patch.anchors = new Set(anchors);
  if (!s.doc.layers[sel.activeLayerId]) patch.activeLayerId = s.doc.layerOrder[s.doc.layerOrder.length - 1];
  if (Object.keys(patch).length) selectionStore.setState(patch);
});
