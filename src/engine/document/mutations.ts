/** Pure document mutations: (doc, ...) => newDoc. Untouched entities keep their references. */
import type { Id, Layer, ProjectDocument, SceneObject } from '@/types/document';
import { uid } from '@/utils/id';

export function addObject(doc: ProjectDocument, obj: SceneObject, index?: number): ProjectDocument {
  const layer = doc.layers[obj.layerId];
  if (!layer) return doc;
  const ids = layer.objectIds.slice();
  ids.splice(index ?? ids.length, 0, obj.id);
  return { ...doc, objects: { ...doc.objects, [obj.id]: obj }, layers: { ...doc.layers, [layer.id]: { ...layer, objectIds: ids } } };
}

export function updateObject(doc: ProjectDocument, id: Id, fn: (o: SceneObject) => SceneObject): ProjectDocument {
  const o = doc.objects[id];
  if (!o) return doc;
  const n = fn(o);
  if (n === o) return doc;
  return { ...doc, objects: { ...doc.objects, [id]: n } };
}

export function updateObjects(doc: ProjectDocument, ids: Iterable<Id>, fn: (o: SceneObject) => SceneObject): ProjectDocument {
  let objects: ProjectDocument['objects'] | null = null;
  for (const id of ids) {
    const o = doc.objects[id];
    if (!o) continue;
    const n = fn(o);
    if (n !== o) {
      objects ??= { ...doc.objects };
      objects[id] = n;
    }
  }
  return objects ? { ...doc, objects } : doc;
}

export function removeObjects(doc: ProjectDocument, ids: Iterable<Id>): ProjectDocument {
  const set = new Set(ids);
  if (!set.size) return doc;
  const objects = { ...doc.objects };
  const layers = { ...doc.layers };
  for (const id of set) {
    const o = objects[id];
    if (!o) continue;
    delete objects[id];
    const l = layers[o.layerId];
    if (l) layers[l.id] = { ...l, objectIds: l.objectIds.filter((x) => x !== id) };
  }
  return { ...doc, objects, layers };
}

/** Deep-copies objects (new ids) and inserts them above their originals. Returns new ids. */
export function duplicateObjects(doc: ProjectDocument, ids: Id[], offset = { x: 20, y: 20 }, targetLayerId?: Id): { doc: ProjectDocument; ids: Id[] } {
  let d = doc;
  const out: Id[] = [];
  for (const id of ids) {
    const o = doc.objects[id];
    if (!o) continue;
    const layerId = targetLayerId && doc.layers[targetLayerId] ? targetLayerId : o.layerId;
    const copy: SceneObject = {
      ...structuredClone(o),
      id: uid('o'),
      layerId,
      name: o.name.endsWith(' copy') ? o.name : `${o.name} copy`,
      transform: { ...o.transform, x: o.transform.x + offset.x, y: o.transform.y + offset.y },
    };
    copy.geometry = { ...copy.geometry, anchors: copy.geometry.anchors.map((a) => ({ ...a, id: uid('a') })) };
    const layer = d.layers[layerId];
    const idx = layerId === o.layerId ? layer.objectIds.indexOf(id) + 1 : layer.objectIds.length;
    d = addObject(d, copy, idx);
    out.push(copy.id);
  }
  return { doc: d, ids: out };
}

export type ZOrderOp = 'forward' | 'backward' | 'front' | 'back';

export function reorderObjects(doc: ProjectDocument, ids: Id[], op: ZOrderOp): ProjectDocument {
  const byLayer = new Map<Id, Set<Id>>();
  for (const id of ids) {
    const o = doc.objects[id];
    if (!o) continue;
    if (!byLayer.has(o.layerId)) byLayer.set(o.layerId, new Set());
    byLayer.get(o.layerId)!.add(id);
  }
  const layers = { ...doc.layers };
  for (const [lid, sel] of byLayer) {
    const arr = layers[lid].objectIds.slice();
    if (op === 'front') {
      layers[lid] = { ...layers[lid], objectIds: [...arr.filter((x) => !sel.has(x)), ...arr.filter((x) => sel.has(x))] };
      continue;
    }
    if (op === 'back') {
      layers[lid] = { ...layers[lid], objectIds: [...arr.filter((x) => sel.has(x)), ...arr.filter((x) => !sel.has(x))] };
      continue;
    }
    if (op === 'forward') {
      for (let i = arr.length - 2; i >= 0; i--) if (sel.has(arr[i]) && !sel.has(arr[i + 1])) [arr[i], arr[i + 1]] = [arr[i + 1], arr[i]];
    } else {
      for (let i = 1; i < arr.length; i++) if (sel.has(arr[i]) && !sel.has(arr[i - 1])) [arr[i], arr[i - 1]] = [arr[i - 1], arr[i]];
    }
    layers[lid] = { ...layers[lid], objectIds: arr };
  }
  return { ...doc, layers };
}

export function moveObjectsToLayer(doc: ProjectDocument, ids: Id[], layerId: Id): ProjectDocument {
  const target = doc.layers[layerId];
  if (!target) return doc;
  let d = removeObjects(doc, ids);
  for (const id of ids) {
    const o = doc.objects[id];
    if (o) d = addObject(d, { ...o, layerId }, d.layers[layerId].objectIds.length);
  }
  return d;
}

// ---------------------------------------------------------------------------
// Layers
// ---------------------------------------------------------------------------

export function addLayer(doc: ProjectDocument, layer: Layer, aboveId?: Id): ProjectDocument {
  // Added above a layer inside a group: the new layer joins that group.
  const above = aboveId ? doc.layers[aboveId] : undefined;
  if (above && layer.type !== 'group' && above.parentId && doc.layers[above.parentId]?.type === 'group') layer = { ...layer, parentId: above.parentId };
  const order = doc.layerOrder.slice();
  const idx = aboveId ? order.indexOf(aboveId) + 1 : order.length;
  order.splice(idx <= 0 ? order.length : idx, 0, layer.id);
  return { ...doc, layers: { ...doc.layers, [layer.id]: layer }, layerOrder: order };
}

export function updateLayer(doc: ProjectDocument, id: Id, patch: Partial<Layer>): ProjectDocument {
  const l = doc.layers[id];
  if (!l) return doc;
  return { ...doc, layers: { ...doc.layers, [id]: { ...l, ...patch } } };
}

export function removeLayer(doc: ProjectDocument, id: Id): ProjectDocument {
  const l = doc.layers[id];
  if (!l || doc.layerOrder.length <= 1) return doc;
  const d = removeObjects(doc, l.objectIds);
  const layers = { ...d.layers };
  delete layers[id];
  return { ...d, layers, layerOrder: d.layerOrder.filter((x) => x !== id) };
}

export function duplicateLayer(doc: ProjectDocument, id: Id): { doc: ProjectDocument; layerId: Id } {
  const l = doc.layers[id];
  if (!l) return { doc, layerId: id };
  const copy: Layer = { ...l, id: uid('l'), name: `${l.name} copy`, objectIds: [] };
  let d = addLayer(doc, copy, id);
  const r = duplicateObjects(d, l.objectIds, { x: 0, y: 0 }, copy.id);
  d = r.doc;
  // The drawing order and per-shape settings name shapes by id: point them at the copies.
  if (l.drawAnim) {
    const from = l.objectIds.filter((x) => doc.objects[x]);
    const to = new Map(from.map((x, i) => [x, r.ids[i]]));
    const order = l.drawAnim.order.flatMap((x) => to.get(x) ?? []);
    const overrides = Object.fromEntries(Object.entries(l.drawAnim.overrides).flatMap(([x, v]) => (to.has(x) ? [[to.get(x)!, v]] : [])));
    d = updateLayer(d, copy.id, { drawAnim: { ...l.drawAnim, order, overrides } });
  }
  // duplicateObjects appends "copy" to names; keep original names inside a duplicated layer.
  d = updateObjects(d, d.layers[copy.id].objectIds, (o) => ({ ...o, name: o.name.replace(/ copy$/, '') }));
  return { doc: d, layerId: copy.id };
}

/** Moves a layer to a new index in layerOrder (bottom = 0). */
export function moveLayer(doc: ProjectDocument, id: Id, toIndex: number): ProjectDocument {
  const order = doc.layerOrder.filter((x) => x !== id);
  if (order.length === doc.layerOrder.length) return doc;
  order.splice(Math.max(0, Math.min(order.length, toIndex)), 0, id);
  return { ...doc, layerOrder: order };
}
