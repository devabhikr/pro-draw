/**
 * Editor commands: the single place UI buttons, menus and shortcuts call into.
 * Commands talk to the framework-agnostic stores and the pure engine modules.
 */
import type { AnchorType, Id, ProjectDocument, SceneObject } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { viewStore } from '@/stores/viewStore';
import { toolStore } from '@/stores/toolStore';
import { prefsStore } from '@/stores/prefsStore';
import { toast, uiStore } from '@/stores/uiStore';
import {
  addLayer,
  duplicateLayer as dupLayer,
  duplicateObjects,
  moveLayer,
  removeLayer,
  removeObjects,
  reorderObjects,
  updateLayer,
  updateObjects,
  addObject,
  type ZOrderOp,
} from '@/engine/document/mutations';
import { closePath, convertAnchor, openPath, simplifyGeometry, smoothAnchors } from '@/engine/paths/pathOps';
import { createDocument, createLayer } from '@/services/projectService';
import * as storage from '@/services/storageService';
import { deleteSelectedAnchors } from '@/engine/tools/NodeTool';
import { selectableIds } from '@/engine/tools/SelectTool';
import { uid } from '@/utils/id';

const doc = () => documentStore.getState().doc;
const sel = () => selectionStore.getState();
const apply = (label: string, fn: (d: ProjectDocument) => ProjectDocument) => documentStore.getState().apply(label, fn);

// ---------------------------------------------------------------- history
export const undo = () => documentStore.getState().undo();
export const redo = () => documentStore.getState().redo();

// ---------------------------------------------------------------- view
export const zoomIn = () => viewStore.getState().stepZoom(1);
export const zoomOut = () => viewStore.getState().stepZoom(-1);
export const fitToScreen = () => viewStore.getState().fit(doc().canvas.width, doc().canvas.height);
export const actualSize = () => {
  const v = viewStore.getState();
  v.zoomAt(1, { x: v.viewportW / 2, y: v.viewportH / 2 });
};

// ---------------------------------------------------------------- project
export function loadDocument(d: ProjectDocument) {
  documentStore.getState().load(d);
  selectionStore.setState({ objectIds: [], anchors: new Set(), activeLayerId: d.layerOrder[d.layerOrder.length - 1] });
  toolStore.getState().resetInteraction();
  requestAnimationFrame(fitToScreen);
  try {
    localStorage.setItem('prodraw.lastProject', d.id);
  } catch {
    /* ignore */
  }
}

export function newProject(name = 'Untitled', width = 1920, height = 1080) {
  loadDocument(createDocument(name, { width, height, background: '#ffffff', transparent: false }));
  toast('New project created', 'success');
}

export async function saveNow(silent = false): Promise<boolean> {
  const s = documentStore.getState();
  if (s.txBase) s.commit('Edit');
  const rev = documentStore.getState().revision;
  try {
    await storage.saveProject(documentStore.getState().doc);
    documentStore.getState().markSaved(rev);
    try {
      localStorage.setItem('prodraw.lastProject', doc().id);
    } catch {
      /* ignore */
    }
    if (!silent) toast('Project saved to this browser', 'success');
    return true;
  } catch (e) {
    toast(`Save failed: ${(e as Error).message}`, 'error');
    return false;
  }
}

export async function openStoredProject(id: string) {
  try {
    loadDocument(await storage.loadProject(id));
    toast('Project opened', 'success');
  } catch (e) {
    toast(`Could not open project: ${(e as Error).message}`, 'error');
  }
}

/** Restores the most recent project on startup. */
export async function restoreLastProject() {
  try {
    const last = localStorage.getItem('prodraw.lastProject');
    const list = await storage.listProjects();
    const id = list.find((p) => p.id === last)?.id ?? list[0]?.id;
    if (id) loadDocument(await storage.loadProject(id));
  } catch {
    /* first run or storage unavailable: keep the blank project */
  }
}

let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
let saving = false;
/** Debounced autosave: only after real changes, never mid-drag, never concurrently. */
export function startAutosave() {
  documentStore.subscribe((s, prev) => {
    if (s.revision === prev.revision || !prefsStore.getState().autosave) return;
    clearTimeout(autosaveTimer);
    autosaveTimer = setTimeout(async function run() {
      const cur = documentStore.getState();
      if (cur.txBase || saving) {
        autosaveTimer = setTimeout(run, 800);
        return;
      }
      if (cur.revision === cur.savedRevision) return;
      saving = true;
      await saveNow(true);
      saving = false;
    }, 1500);
  });
  window.addEventListener('beforeunload', (e) => {
    const s = documentStore.getState();
    if (s.revision !== s.savedRevision) {
      e.preventDefault();
    }
  });
}

// ---------------------------------------------------------------- objects
let clipboard: SceneObject[] = [];

export function deleteSelection(): boolean {
  if (toolStore.getState().active === 'node' && deleteSelectedAnchors()) return true;
  const ids = selectableIds(sel().objectIds);
  if (!ids.length) return false;
  apply(ids.length > 1 ? `Delete ${ids.length} objects` : 'Delete object', (d) => removeObjects(d, ids));
  sel().clear();
  return true;
}

export function copySelection(): boolean {
  const ids = sel().objectIds;
  if (!ids.length) return false;
  clipboard = ids.map((id) => structuredClone(doc().objects[id])).filter(Boolean);
  toast(`Copied ${clipboard.length} object${clipboard.length > 1 ? 's' : ''}`);
  return true;
}

export function cutSelection(): boolean {
  if (!copySelection()) return false;
  return deleteSelection();
}

export function paste(): boolean {
  if (!clipboard.length) return false;
  const d0 = doc();
  const layerId = d0.layers[sel().activeLayerId] && d0.layers[sel().activeLayerId].type === 'vector' && !d0.layers[sel().activeLayerId].locked ? sel().activeLayerId : null;
  if (!layerId) {
    toast('Select an unlocked vector layer to paste into.', 'warning');
    return false;
  }
  const ids: Id[] = [];
  apply('Paste', (d) => {
    let out = d;
    for (const o of clipboard) {
      const copy: SceneObject = {
        ...structuredClone(o),
        id: uid('o'),
        layerId,
        transform: { ...o.transform, x: o.transform.x + 20, y: o.transform.y + 20 },
      };
      copy.geometry = { ...copy.geometry, anchors: copy.geometry.anchors.map((a) => ({ ...a, id: uid('a') })) };
      out = addObject(out, copy);
      ids.push(copy.id);
    }
    return out;
  });
  // Next paste cascades further.
  clipboard = clipboard.map((o) => ({ ...o, transform: { ...o.transform, x: o.transform.x + 20, y: o.transform.y + 20 } }));
  sel().setObjects(ids);
  return true;
}

export function duplicateSelection(): boolean {
  const ids = selectableIds(sel().objectIds);
  if (!ids.length) return false;
  let out: Id[] = [];
  apply('Duplicate', (d) => {
    const r = duplicateObjects(d, ids);
    out = r.ids;
    return r.doc;
  });
  sel().setObjects(out);
  return true;
}

export function selectAll() {
  const d = doc();
  const ids: Id[] = [];
  for (const lid of d.layerOrder) {
    const l = d.layers[lid];
    if (!l.visible || l.locked) continue;
    for (const id of l.objectIds) if (d.objects[id] && !d.objects[id].locked && d.objects[id].visible) ids.push(id);
  }
  sel().setObjects(ids);
}

export function zOrder(op: ZOrderOp) {
  const ids = selectableIds(sel().objectIds);
  if (ids.length) apply('Arrange', (d) => reorderObjects(d, ids, op));
}

export function updateSelected(label: string, fn: (o: SceneObject) => SceneObject) {
  const ids = selectableIds(sel().objectIds);
  if (ids.length) apply(label, (d) => updateObjects(d, ids, fn));
}

// ---------------------------------------------------------------- path operations
const selectedAnchorsOf = (oid: Id) => sel().anchorIdsFor(oid);

export function closeSelectedPaths() {
  updateSelected('Close path', (o) => {
    const g = closePath(o.geometry);
    return g === o.geometry ? o : { ...o, geometry: g, fill: o.fill.kind === 'none' ? toolStore.getState().fill : o.fill };
  });
}

export function openSelectedPaths() {
  updateSelected('Open path', (o) => {
    const at = [...selectedAnchorsOf(o.id)][0];
    return { ...o, geometry: openPath(o.geometry, at) };
  });
}

export function convertSelectedAnchors(type: AnchorType) {
  const s = sel();
  if (!s.anchors.size) {
    toast('Select one or more nodes with the Node tool first.', 'info');
    return;
  }
  updateSelected(`Convert to ${type}`, (o) => {
    let g = o.geometry;
    for (const aid of selectedAnchorsOf(o.id)) g = convertAnchor(g, aid, type);
    return g === o.geometry ? o : { ...o, geometry: g };
  });
}

export function smoothSelectedPaths() {
  updateSelected('Smooth path', (o) => {
    const ids = selectedAnchorsOf(o.id);
    return { ...o, geometry: smoothAnchors(o.geometry, ids.size ? ids : undefined) };
  });
}

/** strength 0..100 maps to a fitting tolerance in local units. */
export function simplifySelectedPaths(strength: number) {
  const tol = 0.25 + (strength / 100) ** 2 * 24;
  let before = 0;
  let after = 0;
  updateSelected('Simplify path', (o) => {
    before += o.geometry.anchors.length;
    const g = simplifyGeometry(o.geometry, tol);
    after += g.anchors.length;
    return { ...o, geometry: g };
  });
  sel().setAnchors([]);
  if (before) toast(`Simplified: ${before} → ${after} nodes`, 'success');
}

// ---------------------------------------------------------------- layers
export function addVectorLayer() {
  const d = doc();
  const l = createLayer(`Layer ${d.layerOrder.length + 1}`);
  apply('Add layer', (x) => addLayer(x, l, sel().activeLayerId));
  sel().setActiveLayer(l.id);
}

export function deleteLayer(id: Id) {
  if (doc().layerOrder.length <= 1) {
    toast('A project needs at least one layer.', 'warning');
    return;
  }
  const name = doc().layers[id]?.name;
  apply(`Delete layer ${name}`, (d) => removeLayer(d, id));
}

export function duplicateLayer(id: Id) {
  let nid = id;
  apply('Duplicate layer', (d) => {
    const r = dupLayer(d, id);
    nid = r.layerId;
    return r.doc;
  });
  sel().setActiveLayer(nid);
}

export const setLayer = (id: Id, patch: Parameters<typeof updateLayer>[2], label = 'Layer change') => apply(label, (d) => updateLayer(d, id, patch));

export function moveLayerBy(id: Id, delta: number) {
  const idx = doc().layerOrder.indexOf(id);
  apply('Reorder layers', (d) => moveLayer(d, id, idx + delta));
}

export const moveLayerTo = (id: Id, index: number) => apply('Reorder layers', (d) => moveLayer(d, id, index));

export const openDialog = (d: Parameters<ReturnType<typeof uiStore.getState>['openDialog']>[0]) => uiStore.getState().openDialog(d);

// ---------------------------------------------------------------- live edits
let liveTimer: ReturnType<typeof setTimeout> | undefined;
let liveLabel = '';
/**
 * Continuous edits (colour picker drags, sliders) preview immediately and are
 * committed as one history entry once input settles.
 */
export function liveEdit(label: string, fn: (d: ProjectDocument) => ProjectDocument) {
  const ds = documentStore.getState();
  if (ds.txBase && liveLabel !== label) ds.commit(liveLabel || 'Edit');
  liveLabel = label;
  documentStore.getState().preview(fn);
  clearTimeout(liveTimer);
  liveTimer = setTimeout(() => {
    documentStore.getState().commit(liveLabel);
    liveLabel = '';
  }, 450);
}

export function liveEditSelected(label: string, fn: (o: SceneObject) => SceneObject) {
  const ids = selectableIds(sel().objectIds);
  if (ids.length) liveEdit(label, (d) => updateObjects(d, ids, fn));
}

/** Commits a pending live edit immediately (called before canvas interactions). */
export function flushLiveEdit() {
  if (!liveLabel) return;
  clearTimeout(liveTimer);
  documentStore.getState().commit(liveLabel);
  liveLabel = '';
}
