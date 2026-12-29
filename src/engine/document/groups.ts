/**
 * Layer groups (folders in the Layers panel).
 *
 * A group is a layer of type 'group' with no content of its own. Its member
 * layers point at it with `parentId` and always sit directly below it in
 * `layerOrder` (bottom → top), so a group and its members form one contiguous
 * block. Groups are one level deep. Hiding, locking or fading a group applies
 * to every layer in it.
 */
import type { Id, Layer, ProjectDocument } from '@/types/document';
import { uid } from '@/utils/id';
import { duplicateLayer, removeLayer } from './mutations';

export const isGroup = (l: Layer | undefined): boolean => !!l && l.type === 'group';

/** The group a layer belongs to, if any. */
export function groupOf(doc: ProjectDocument, l: Layer): Layer | null {
  const p = l.parentId ? doc.layers[l.parentId] : undefined;
  return p && isGroup(p) ? p : null;
}

/** Visible on screen: the layer and its group are both shown. */
export const layerShown = (doc: ProjectDocument, l: Layer) => l.visible && (groupOf(doc, l)?.visible ?? true);
/** Locked by itself or by its group. */
export const layerLocked = (doc: ProjectDocument, l: Layer) => l.locked || !!groupOf(doc, l)?.locked;
/** Opacity including the group's opacity. */
export const layerAlpha = (doc: ProjectDocument, l: Layer) => l.opacity * (groupOf(doc, l)?.opacity ?? 1);

/** Member layer ids of a group, bottom → top. */
export const membersOf = (doc: ProjectDocument, gid: Id) => doc.layerOrder.filter((id) => doc.layers[id]?.parentId === gid);

/** The ids that move together with a layer: a group with its members, or the layer alone (bottom → top). */
export const blockOf = (doc: ProjectDocument, id: Id) => (isGroup(doc.layers[id]) ? [...membersOf(doc, id), id] : [id]);

/** Layers that hold content (everything but group folders). */
export const contentLayerCount = (doc: ProjectDocument) => doc.layerOrder.filter((id) => !isGroup(doc.layers[id])).length;

/**
 * Restores the group invariants: members sit directly below their group,
 * no group nests in another, and a parentId always names an existing group.
 */
export function normalizeGroups(doc: ProjectDocument): ProjectDocument {
  let layers = doc.layers;
  const patch = (id: Id, p: Partial<Layer>) => {
    if (layers === doc.layers) layers = { ...doc.layers };
    layers[id] = { ...layers[id], ...p };
  };
  for (const id of doc.layerOrder) {
    const l = layers[id];
    if (!l || l.parentId === null || l.parentId === undefined) continue;
    const p = layers[l.parentId];
    if (isGroup(l) || !isGroup(p) || !doc.layerOrder.includes(p.id)) patch(id, { parentId: null });
  }
  const order: Id[] = [];
  for (const id of doc.layerOrder) {
    const l = layers[id];
    if (!l || l.parentId) continue;
    if (isGroup(l)) order.push(...doc.layerOrder.filter((m) => layers[m]?.parentId === id));
    order.push(id);
  }
  const same = order.length === doc.layerOrder.length && order.every((id, i) => id === doc.layerOrder[i]);
  if (same && layers === doc.layers) return doc;
  return { ...doc, layers, layerOrder: same ? doc.layerOrder : order };
}

/**
 * Moves a layer (with its members, for a group) so that its block starts at
 * `index` in the order without the block, and sets which group it is in.
 * Groups always stay at the top level.
 */
export function placeLayer(doc: ProjectDocument, id: Id, index: number, parentId: Id | null): ProjectDocument {
  const l = doc.layers[id];
  if (!l) return doc;
  const block = blockOf(doc, id);
  const rest = doc.layerOrder.filter((x) => !block.includes(x));
  const at = Math.max(0, Math.min(rest.length, index));
  const order = [...rest.slice(0, at), ...block, ...rest.slice(at)];
  const parent = isGroup(l) || !isGroup(parentId ? doc.layers[parentId] : undefined) ? null : parentId;
  const layers = l.parentId === parent ? doc.layers : { ...doc.layers, [id]: { ...l, parentId: parent } };
  return normalizeGroups({ ...doc, layers, layerOrder: order });
}

/**
 * Drag & drop in the Layers panel: drop `id` above or below the row `target`.
 * Dropping just below a group's row puts the layer into that group, at its top;
 * dropping next to a member puts it into the same group.
 */
export function dropLayer(doc: ProjectDocument, id: Id, target: Id, where: 'above' | 'below'): ProjectDocument {
  const t = doc.layers[target];
  const l = doc.layers[id];
  if (!t || !l || id === target || t.parentId === id) return doc;
  const block = blockOf(doc, id);
  const rest = doc.layerOrder.filter((x) => !block.includes(x));
  if (isGroup(l)) {
    // A group lands next to the target's whole top-level block.
    const top = t.parentId && doc.layers[t.parentId] ? t.parentId : target;
    const tb = blockOf(doc, top);
    const i = where === 'above' ? rest.indexOf(top) + 1 : rest.indexOf(tb[0]);
    return placeLayer(doc, id, i, null);
  }
  if (isGroup(t)) {
    if (where === 'below') return placeLayer(doc, id, rest.indexOf(target), target);
    return placeLayer(doc, id, rest.indexOf(target) + 1, null);
  }
  const ti = rest.indexOf(target);
  return placeLayer(doc, id, where === 'above' ? ti + 1 : ti, t.parentId ?? null);
}

/**
 * Up/down arrows: swaps a layer with its neighbour at the same level. A member
 * at the edge of its group steps out of the group; a top-level layer next to a
 * group steps over the whole group.
 */
export function stepLayer(doc: ProjectDocument, id: Id, delta: 1 | -1): ProjectDocument {
  const l = doc.layers[id];
  if (!l) return doc;
  const block = blockOf(doc, id);
  const rest = doc.layerOrder.filter((x) => !block.includes(x));
  const lowIdx = doc.layerOrder.indexOf(block[0]);
  if (l.parentId) {
    const members = membersOf(doc, l.parentId);
    const k = members.indexOf(id);
    const g = doc.layers[l.parentId];
    if (delta > 0 && k === members.length - 1) return placeLayer(doc, id, rest.indexOf(g.id) + 1, null);
    if (delta < 0 && k === 0) return placeLayer(doc, id, lowIdx, null);
    return placeLayer(doc, id, lowIdx + delta, l.parentId);
  }
  // Top level: hop over the neighbouring block.
  const neighbourId = doc.layerOrder[delta > 0 ? doc.layerOrder.indexOf(id) + 1 : lowIdx - 1];
  if (!neighbourId) return doc;
  const nb = doc.layers[neighbourId];
  const nTop = nb.parentId ?? neighbourId;
  const nBlock = blockOf(doc, nTop);
  const i = delta > 0 ? rest.indexOf(nTop) + 1 : rest.indexOf(nBlock[0]);
  return placeLayer(doc, id, i, null);
}

/** Puts layers into a new group placed where the topmost of them was. Returns the group id. */
export function groupLayers(doc: ProjectDocument, ids: Id[], name = 'Group'): { doc: ProjectDocument; groupId: Id | null } {
  const pick = doc.layerOrder.filter((id) => ids.includes(id) && doc.layers[id] && !isGroup(doc.layers[id]));
  if (!pick.length) return { doc, groupId: null };
  const top = pick[pick.length - 1];
  const g: Layer = { id: uid('l'), name, type: 'group', visible: true, locked: false, opacity: 1, blendMode: 'normal', objectIds: [], parentId: null };
  const layers = { ...doc.layers, [g.id]: g };
  for (const id of pick) layers[id] = { ...layers[id], parentId: g.id };
  const order = doc.layerOrder.slice();
  order.splice(order.indexOf(top) + 1, 0, g.id);
  // Members of the new group gather directly below it; other layers keep their order.
  const rest = order.filter((id) => !pick.includes(id));
  const gi = rest.indexOf(g.id);
  return { doc: normalizeGroups({ ...doc, layers, layerOrder: [...rest.slice(0, gi), ...pick, ...rest.slice(gi)] }), groupId: g.id };
}

/** Removes a group folder and keeps its layers where they are. */
export function ungroup(doc: ProjectDocument, gid: Id): ProjectDocument {
  if (!isGroup(doc.layers[gid])) return doc;
  const layers = { ...doc.layers };
  for (const id of membersOf(doc, gid)) layers[id] = { ...layers[id], parentId: null };
  delete layers[gid];
  return { ...doc, layers, layerOrder: doc.layerOrder.filter((x) => x !== gid) };
}

/** Deletes a layer, or a group together with all its layers. */
export function deleteLayerBlock(doc: ProjectDocument, id: Id): ProjectDocument {
  let d = doc;
  for (const x of blockOf(doc, id)) d = removeLayer(d, x);
  return d;
}

/** Duplicates a layer, or a group with copies of all its layers. Returns the new top id and copied layer pairs. */
export function duplicateLayerBlock(doc: ProjectDocument, id: Id): { doc: ProjectDocument; layerId: Id; pairs: [Id, Id][] } {
  const l = doc.layers[id];
  if (!isGroup(l)) {
    const r = duplicateLayer(doc, id);
    return { ...r, pairs: [[id, r.layerId]] };
  }
  const g: Layer = { ...l, id: uid('l'), name: `${l.name} copy` };
  const pairs: [Id, Id][] = [];
  let d: ProjectDocument = { ...doc, layers: { ...doc.layers, [g.id]: g } };
  const order = d.layerOrder.slice();
  order.splice(order.indexOf(id) + 1, 0, g.id);
  d = { ...d, layerOrder: order };
  for (const m of membersOf(doc, id)) {
    const r = duplicateLayer(d, m);
    d = r.doc;
    d = { ...d, layers: { ...d.layers, [r.layerId]: { ...d.layers[r.layerId], name: doc.layers[m].name, parentId: g.id } } };
    pairs.push([m, r.layerId]);
  }
  // Inside the copied group, colours wait for the copied lines (not the first ones).
  const copyOf = new Map(pairs);
  for (const [, id2] of pairs) {
    const a = d.layers[id2].drawAnim;
    const after = a?.startAfter ? copyOf.get(a.startAfter) : undefined;
    if (a && after) d = { ...d, layers: { ...d.layers, [id2]: { ...d.layers[id2], drawAnim: { ...a, startAfter: after } } } };
  }
  return { doc: normalizeGroups(d), layerId: g.id, pairs };
}
