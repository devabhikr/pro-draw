/**
 * Editor commands: the single place UI buttons, menus and shortcuts call into.
 * Commands talk to the framework-agnostic stores and the pure engine modules.
 */
import type { AnchorType, Id, Layer, ProjectDocument, SceneObject } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { viewStore } from '@/stores/viewStore';
import { toolStore } from '@/stores/toolStore';
import { prefsStore } from '@/stores/prefsStore';
import { toast, uiStore } from '@/stores/uiStore';
import { markCopied } from '@/stores/copyStore';
import { downloadBlob, safeFileName } from '@/services/exportService';
import {
  addLayer,
  duplicateObjects,
  removeLayer,
  removeObjects,
  reorderObjects,
  updateLayer,
  updateObjects,
  addObject,
  moveObjectsToLayer,
  type ZOrderOp,
} from '@/engine/document/mutations';
import { closePath, convertAnchor, openPath, simplifyGeometry, smoothAnchors } from '@/engine/paths/pathOps';
import { createDocument, createLayer, createPathObject, validateProject } from '@/services/projectService';
import { aiDrawingToProject, isAiDrawing, parseLooseJson, type AiImportOptions } from '@/services/aiDrawing';
import { blockOf, contentLayerCount, deleteLayerBlock, dropLayer, duplicateLayerBlock, groupLayers, isGroup, layerLocked, layerShown, stepLayer, ungroup } from '@/engine/document/groups';
import * as storage from '@/services/storageService';
import { deleteSelectedAnchors } from '@/engine/tools/NodeTool';
import { selectableIds } from '@/engine/tools/SelectTool';
import { uid } from '@/utils/id';
import { clearAllSurfaces, copySurface, getSurface, loadSurfaceFromBlob, notifySurface, onSurfaceChange, peekSurface, surfaceToBlob, wholeSurface } from '@/engine/raster/surfaces';
import { beginSurfaceEdit } from '@/engine/brushes/brushEngine';
import { renderComposite } from '@/engine/rendering/composite';
import { isRevealCover, renderFullCover, revealTotal } from '@/engine/animation/reveal';
import { deleteKeyframesAt, keyAllProps, keyframesEnd, moveKeyframes, setEasingAt, type Easing } from '@/engine/animation/keyframes';
import { animationStore } from '@/stores/animationStore';
import { painterOn } from '@/engine/painter/show';
import { DEFAULT_DRAW_ANIM, drawAnimTotal, drawOrder, hasDrawAnim, orderByPreset } from '@/engine/animation/drawAnim';
import { addRevealCover as addCover } from '@/engine/tools/RevealTool';
import type { DrawAnimation, DrawOrderPreset, PainterSettings, RevealData, ShapeMove, VideoStyle, VideoTheme } from '@/types/document';
import { storyOf } from '@/engine/story/story';
import { lastStyle, rememberStyle } from '@/engine/theme/style';
import { lastTemplate, rememberTemplate, templateInfo, templateTheme, type TemplateId } from '@/engine/theme/templates';
import { STICKER_BOX, stickersEnd, type StickerInfo } from '@/engine/theme/stickers';
import { nameTraceEnd } from '@/engine/theme/nameTrace';
import { loopEnd } from '@/engine/theme/loop';
import { buildShape } from '@/engine/paths/primitives';
import { themeOf } from '@/engine/theme/theme';
import { finishEnd } from '@/engine/theme/fun';
import { importImageFile } from '@/services/importService';
import { pictureFromFile, tracedPicture } from '@/services/colourPicture';
import { editPicture } from '@/engine/tools/PictureTool';

const doc = () => documentStore.getState().doc;
const sel = () => selectionStore.getState();
const apply = (label: string, fn: (d: ProjectDocument) => ProjectDocument) => documentStore.getState().apply(label, fn);

// ---------------------------------------------------------------- history
/** A slider or colour just moved is its own step: finish it first, so one tap takes back only that. */
export const undo = () => {
  flushLiveEdit();
  documentStore.getState().undo();
};
export const redo = () => {
  flushLiveEdit();
  documentStore.getState().redo();
};

// ---------------------------------------------------------------- view
export const zoomIn = () => viewStore.getState().stepZoom(1);
export const zoomOut = () => viewStore.getState().stepZoom(-1);
export const fitToScreen = () => viewStore.getState().fit(doc().canvas.width, doc().canvas.height);
export const actualSize = () => {
  const v = viewStore.getState();
  v.zoomAt(1, { x: v.viewportW / 2, y: v.viewportH / 2 });
};

// ---------------------------------------------------------------- project
const dirtySurfaces = new Set<Id>();
onSurfaceChange((id) => dirtySurfaces.add(id));
const assetKey = (docId: Id, layerId: Id) => `${docId}:${layerId}`;

/**
 * Loads a document and its painting-layer pixels (from the given data or from IndexedDB).
 */
export async function loadDocument(d: ProjectDocument, rasters?: Record<Id, string | Blob>) {
  clearAllSurfaces();
  // The last project's play position and "click shapes in order" do not belong to this one.
  animationStore.getState().setPlaying(false);
  animationStore.getState().setTime(0);
  uiStore.setState({ orderPick: null });
  documentStore.getState().load(d);
  selectionStore.setState({ objectIds: [], anchors: new Set(), activeLayerId: d.layerOrder[d.layerOrder.length - 1] });
  toolStore.getState().resetInteraction();
  requestAnimationFrame(fitToScreen);
  try {
    localStorage.setItem('prodraw.lastProject', d.id);
  } catch {
    /* ignore */
  }
  for (const lid of d.layerOrder) {
    const l = d.layers[lid];
    if (l.type !== 'raster' && l.type !== 'reference' && l.type !== 'mask') continue;
    try {
      let src: string | Blob | undefined = rasters?.[lid];
      if (!src) src = await storage.getAsset(assetKey(d.id, lid));
      if (src) {
        const blob = typeof src === 'string' ? await (await fetch(src)).blob() : src;
        await loadSurfaceFromBlob(lid, blob, d.canvas.width, d.canvas.height);
      } else if (isRevealCover(l)) renderFullCover(getSurface(lid, d.canvas.width, d.canvas.height), l.reveal);
      else getSurface(lid, d.canvas.width, d.canvas.height);
    } catch (e) {
      toast(`Could not load pixels for layer "${l.name}": ${(e as Error).message}`, 'error');
    }
  }
  dirtySurfaces.clear();
  if (rasters) for (const lid of Object.keys(rasters)) dirtySurfaces.add(lid);
}

/**
 * Opens a project file (JSON with optional embedded painting-layer PNGs), or an
 * "AI drawing" JSON written by an AI chat. Small mistakes in the JSON are fixed
 * and listed in `notes`. Work already in the browser is never replaced: an older
 * or newer copy of a saved project opens next to it as its own project.
 */
export async function importProjectText(text: string, notes: string[] = [], ai: AiImportOptions & { guide?: (doc: ProjectDocument) => { layer: Layer; png: string } | null } = {}) {
  const data = parseLooseJson(text, notes);
  const fromAi = isAiDrawing(data);
  let doc: ProjectDocument;
  let rasters: Record<Id, string> | undefined;
  if (fromAi) doc = withLastLook(aiDrawingToProject(data, notes, ai));
  else {
    const { rasterAssets, ...rest } = data as { rasterAssets?: Record<Id, string> };
    doc = validateProject(rest);
    rasters = rasterAssets;
  }
  const cur = documentStore.getState();
  if (cur.revision !== cur.savedRevision) await saveNow(true);
  if (!fromAi) {
    const mine = await storage.loadProject(doc.id).catch(() => null);
    if (mine && JSON.stringify(mine) !== JSON.stringify(doc)) {
      doc = { ...doc, id: uid('p'), name: doc.name.endsWith(' (from file)') ? doc.name : `${doc.name} (from file)` };
      toast('This project was already here, so both are kept.');
    }
  }
  // The picture the AI traced, as a hidden sketch layer at the bottom (never in the video).
  const g = fromAi && ai.guide ? ai.guide(doc) : null;
  if (g) {
    doc = { ...doc, layers: { ...doc.layers, [g.layer.id]: g.layer }, layerOrder: [g.layer.id, ...doc.layerOrder] };
    rasters = { [g.layer.id]: g.png };
  }
  await loadDocument(doc, rasters);
  if (!fromAi) markCopied(doc.id);
  return doc;
}

/** Imports a picture big on a new page and opens Trace image (cartoon: lines, then colours). */
export async function tracePictureFile(file: File) {
  const s = documentStore.getState();
  if (s.revision !== s.savedRevision) await saveNow(true);
  const { width, height } = doc().canvas;
  await loadDocument(withLastLook(createDocument(file.name.replace(/\.[^.]+$/, '') || 'My picture', { width, height, background: '#ffffff', transparent: false })));
  const id = await importImageFile(file, { big: true });
  sel().setActiveLayer(id);
  uiStore.getState().openDialog('trace');
}

/** Portable project file: document JSON plus painting layers as embedded PNG data. */
export function projectFileBlob(): Blob {
  const d = doc();
  const rasterAssets: Record<Id, string> = {};
  for (const lid of d.layerOrder) {
    const c = wholeSurface(lid);
    if (c && d.layers[lid].type !== 'vector') rasterAssets[lid] = c.toDataURL('image/png');
  }
  return new Blob([JSON.stringify({ ...d, rasterAssets })], { type: 'application/json' });
}

const saveProjectFile = (blob: Blob, id: Id, name: string) => {
  const d = new Date();
  const day = [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
  downloadBlob(blob, `${safeFileName(name)}-${day}.prodraw.json`);
  markCopied(id);
  toast('Copy sent to your downloads', 'success');
};

/** Saves the open project as a file on this phone or computer. */
export function saveCopy() {
  const s = documentStore.getState();
  if (s.txBase) s.commit('Edit');
  try {
    saveProjectFile(projectFileBlob(), doc().id, doc().name);
  } catch (e) {
    toast(`Could not save a copy: ${(e as Error).message}`, 'error');
  }
}

/** Saves any project from the Open list as a file, without opening it. */
export async function saveStoredCopy(id: Id) {
  if (id === doc().id) return saveCopy();
  try {
    const d = await storage.loadProject(id);
    const rasterAssets: Record<Id, string> = {};
    for (const lid of d.layerOrder) {
      const blob = d.layers[lid].type === 'vector' ? undefined : await storage.getAsset(assetKey(id, lid));
      if (blob) rasterAssets[lid] = await blobToDataUrl(blob);
    }
    saveProjectFile(new Blob([JSON.stringify({ ...d, rasterAssets })], { type: 'application/json' }), id, d.name);
  } catch (e) {
    toast(`Could not save a copy: ${(e as Error).message}`, 'error');
  }
}

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error ?? new Error('Could not read the picture.'));
    r.readAsDataURL(blob);
  });

export function newProject(name = 'Untitled', width = 1920, height = 1080, style?: VideoStyle, template?: TemplateId | null) {
  const fresh = createDocument(name, { width, height, background: '#ffffff', transparent: false });
  void loadDocument(template ? withTemplate(fresh, template) : style ? withStyle(fresh, style) : fresh);
  toast('New project created', 'success');
}

/** Clears the whole editor for a new picture: new page, no history, playhead at 0, Select tool. */
export function startFresh(name = 'Untitled', width = 1920, height = 1080, style?: VideoStyle, template?: TemplateId | null) {
  animationStore.getState().setPlaying(false);
  animationStore.getState().setTime(0);
  toolStore.getState().setActive('select');
  uiStore.getState().setContextMenu(null);
  newProject(name, width, height, style, template);
}

/** Shows or hides the colour box on every layer that colours shapes in (not a Lines layer). */
function withColourBox(x: ProjectDocument, palette: boolean): ProjectDocument {
  let d = x;
  for (const id of x.layerOrder) {
    const l = x.layers[id];
    if (!hasDrawAnim(l) || !!l.drawAnim.palette === palette) continue;
    const colours = l.objectIds.some((oid) => {
      const o = x.objects[oid];
      return !!o && o.fill.kind !== 'none';
    });
    if (colours) d = updateLayer(d, id, { drawAnim: { ...l.drawAnim, palette } });
  }
  return d;
}

/**
 * Sets the kind of video and the settings it needs. Teaching turns the story
 * voice on; Colour names turns "learn colours" on (with the colour box, which
 * it needs). Other styles turn those off again. The traced picture stays the same.
 */
export function withStyle(d: ProjectDocument, style: VideoStyle): ProjectDocument {
  let next: ProjectDocument = { ...d, style };
  const theme = themeOf(d);
  const names = style === 'colour-names';
  if (names !== !!theme.learn) next = { ...next, theme: { ...theme, learn: names } };
  if (names) next = withColourBox(next, true);
  // Trace the picture: dotted lines to ink over, and the finished picture in a corner to copy.
  const trace = style === 'trace';
  const th = themeOf(next);
  if (trace) next = { ...next, theme: { ...th, dashed: true, dashKind: 'dot', guide: true, dotNumbers: true } };
  else if (d.style === 'trace') next = { ...next, theme: { ...th, dashed: false, dashKind: undefined, guide: false, dotNumbers: false } };
  const teach = style === 'teaching';
  if (teach) next = { ...next, story: { ...storyOf(d), on: true } };
  else if (d.story?.on) next = { ...next, story: { ...d.story, on: false } };
  return next;
}

/** Changes the kind of video (one undo step). */
export function setVideoStyle(style: VideoStyle) {
  rememberStyle(style);
  rememberTemplate(null);
  apply('Video style', (x) => {
    const d = withoutPainter(x);
    return growTimeline(withStyle(d, style));
  });
}

/** A ready-made video: style, board, colour box, game and effects together. The picture and the story voice stay. */
export function withTemplate(d: ProjectDocument, id: TemplateId): ProjectDocument {
  const t = templateInfo(id);
  if (!t) return d;
  const next = withColourBox(withStyle(d, t.style), true);
  return { ...next, theme: templateTheme(themeOf(d), t), story: d.story };
}

/** Changes the video to a ready-made one (one undo step). */
export function setVideoTemplate(id: TemplateId) {
  const t = templateInfo(id);
  if (!t) return;
  rememberStyle(t.style);
  rememberTemplate(id);
  apply('Video template', (x) => {
    const d = withoutPainter(x);
    const next = withTemplate(d, id);
    // A length that just fits the animation keeps fitting; a length set by hand only grows.
    return d.timeline.duration === fitLength(d) ? { ...next, timeline: { ...next.timeline, duration: fitLength(next) } } : growTimeline(next);
  });
}

/** Turns "Paint like a painter" on (one undo step). `page` also changes the page size. */
export function setPainter(p: Omit<PainterSettings, 'before'>, page: { width: number; height: number } | null) {
  const { width, height } = doc().canvas;
  apply('Paint like a painter', (d) => ({
    ...d,
    painter: { ...p, before: d.painter?.before ?? { duration: d.timeline.duration, width: d.canvas.width, height: d.canvas.height } },
    canvas: page ? { ...d.canvas, ...page } : d.canvas,
    timeline: { ...d.timeline, duration: p.seconds },
  }));
  if (page && (page.width !== width || page.height !== height)) fitToScreen();
}

/** The normal drawing video again, with the length and page it had before. */
function withoutPainter(d: ProjectDocument): ProjectDocument {
  if (!d.painter) return d;
  const { before } = d.painter;
  const next = { ...d, painter: undefined };
  return before ? { ...next, canvas: { ...d.canvas, width: before.width, height: before.height }, timeline: { ...d.timeline, duration: before.duration } } : next;
}

export function removePainter() {
  apply('Paint like a painter off', withoutPainter);
  fitToScreen();
}

/** A new video starts with the template (or style) picked last time. */
function withLastLook(d: ProjectDocument): ProjectDocument {
  const t = lastTemplate();
  return t ? withTemplate(d, t) : withStyle(d, lastStyle());
}

export async function saveNow(silent = false): Promise<boolean> {
  const s = documentStore.getState();
  if (s.txBase) s.commit('Edit');
  const rev = documentStore.getState().revision;
  try {
    const d = documentStore.getState().doc;
    // Store changed painting-layer pixels as PNG assets next to the project JSON.
    for (const lid of [...dirtySurfaces]) {
      if (!d.layers[lid]) continue;
      const blob = await surfaceToBlob(lid);
      if (blob) await storage.putAsset(assetKey(d.id, lid), blob);
      dirtySurfaces.delete(lid);
    }
    await storage.saveProject(d);
    // Another project may have been opened while this one was being written.
    if (doc().id === d.id) documentStore.getState().markSaved(rev);
    try {
      localStorage.setItem('prodraw.lastProject', doc().id);
    } catch {
      /* ignore */
    }
    if (!silent) toast('Saved, only in this browser', 'success');
    return true;
  } catch (e) {
    toast(`Save failed: ${(e as Error).message}`, 'error');
    return false;
  }
}

export async function openStoredProject(id: string) {
  try {
    await loadDocument(await storage.loadProject(id));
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
    if (id) await loadDocument(await storage.loadProject(id));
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
  const layerId = d0.layers[sel().activeLayerId] && d0.layers[sel().activeLayerId].type === 'vector' && !layerLocked(d0, d0.layers[sel().activeLayerId]) ? sel().activeLayerId : null;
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
    if (!layerShown(d, l) || layerLocked(d, l)) continue;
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
  const l = createLayer(`Layer ${contentLayerCount(d) + 1}`);
  apply('Add layer', (x) => addLayer(x, l, sel().activeLayerId));
  sel().setActiveLayer(l.id);
}

export function deleteLayer(id: Id) {
  const d0 = doc();
  const block = blockOf(d0, id);
  if (contentLayerCount(d0) - block.filter((x) => !isGroup(d0.layers[x])).length < 1) {
    toast('A project needs at least one layer.', 'warning');
    return;
  }
  const name = d0.layers[id]?.name;
  apply(isGroup(d0.layers[id]) ? `Delete group ${name}` : `Delete layer ${name}`, (d) => deleteLayerBlock(d, id));
  const d = doc();
  if (!d.layers[sel().activeLayerId]) sel().setActiveLayer(d.layerOrder.find((x) => !isGroup(d.layers[x])) ?? d.layerOrder[0]);
}

export function duplicateLayer(id: Id) {
  let nid = id;
  let pairs: [Id, Id][] = [];
  apply(isGroup(doc().layers[id]) ? 'Duplicate group' : 'Duplicate layer', (d) => {
    const r = duplicateLayerBlock(d, id);
    nid = r.layerId;
    pairs = r.pairs;
    return r.doc;
  });
  const d = doc();
  for (const [from, to] of pairs) if (d.layers[from] && d.layers[from].type !== 'vector') copySurface(from, to, d.canvas.width, d.canvas.height);
  sel().setActiveLayer(nid);
}

/** Puts the active layer into a new group (folder). */
export function groupLayer(id: Id) {
  const l = doc().layers[id];
  if (!l || isGroup(l)) return;
  if (l.parentId) {
    toast('This layer is already in a group. Groups are one level deep.', 'info');
    return;
  }
  let gid: Id | null = null;
  const n = doc().layerOrder.filter((x) => isGroup(doc().layers[x])).length + 1;
  apply('Group layer', (d) => {
    const r = groupLayers(d, [id], `Group ${n}`);
    gid = r.groupId;
    return r.doc;
  });
  if (gid) sel().setActiveLayer(gid);
}

export function ungroupLayer(id: Id) {
  if (!isGroup(doc().layers[id])) return;
  const first = doc().layerOrder.find((x) => doc().layers[x]?.parentId === id);
  apply('Ungroup', (d) => ungroup(d, id));
  const d = doc();
  sel().setActiveLayer(first ?? d.layerOrder.find((x) => !isGroup(d.layers[x])) ?? d.layerOrder[0]);
}

export const setLayer = (id: Id, patch: Parameters<typeof updateLayer>[2], label = 'Layer change') => apply(label, (d) => updateLayer(d, id, patch));

export function moveLayerBy(id: Id, delta: number) {
  apply('Reorder layers', (d) => stepLayer(d, id, delta > 0 ? 1 : -1));
}

/** Drag & drop in the Layers panel. */
export const dropLayerOn = (id: Id, target: Id, where: 'above' | 'below') => apply('Reorder layers', (d) => dropLayer(d, id, target, where));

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

// ---------------------------------------------------------------- painting layers
export function addPaintingLayer() {
  const d = doc();
  const n = d.layerOrder.filter((id) => d.layers[id].type === 'raster').length + 1;
  const l = { ...createLayer(`Paint ${n}`, 'raster'), assetId: null };
  apply('Add painting layer', (x) => addLayer(x, l, sel().activeLayerId));
  sel().setActiveLayer(l.id);
}

/** Merges the active layer into the layer below it. */
export async function mergeDown() {
  const d = doc();
  const id = sel().activeLayerId;
  const idx = d.layerOrder.indexOf(id);
  if (idx <= 0) {
    toast('There is no layer below to merge into.', 'info');
    return;
  }
  const top = d.layers[id];
  const below = d.layers[d.layerOrder[idx - 1]];
  if (layerLocked(d, below) || layerLocked(d, top)) {
    toast('Unlock both layers to merge them.', 'warning');
    return;
  }
  if (isGroup(top) || isGroup(below)) {
    toast('Groups can not be merged. Merge the layers inside the group instead.', 'info');
    return;
  }
  if (top.type === 'mask' || below.type === 'mask') {
    toast('Reveal covers stay separate so the reveal animation remains editable.', 'info');
    return;
  }
  if (below.type === 'vector' && top.type === 'vector') {
    apply('Merge layers', (x) => removeLayer(moveObjectsToLayer(x, top.objectIds, below.id), top.id));
    sel().setActiveLayer(below.id);
    return;
  }
  if (below.type !== 'raster') {
    toast('Pixels can only be merged into a painting layer. Your vector shapes stay editable.', 'warning');
    return;
  }
  const { width, height } = d.canvas;
  const target = getSurface(below.id, width, height);
  const finish = beginSurfaceEdit(target, below.id);
  // Render just the top layer (vector or raster) and draw it onto the layer below.
  // Its own opacity is already in that picture; a group's opacity still comes from the group.
  const only = { ...d, layers: { ...d.layers, [top.id]: { ...top, parentId: null } }, layerOrder: [top.id], canvas: { ...d.canvas, transparent: true } };
  const img = await renderComposite(only, { transparent: true });
  const ctx = target.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  notifySurface(below.id);
  const patch = finish();
  documentStore.getState().pushRaster('Merge down', patch ? [patch] : [], (x) => removeLayer(x, top.id));
  sel().setActiveLayer(below.id);
}

export function clearPaintingLayer(id: Id) {
  const d = doc();
  const l = d.layers[id];
  if (!l || l.type !== 'raster') return;
  const target = getSurface(id, d.canvas.width, d.canvas.height);
  const finish = beginSurfaceEdit(target, id);
  target.getContext('2d')!.clearRect(0, 0, target.width, target.height);
  notifySurface(id);
  const patch = finish();
  if (patch) documentStore.getState().pushRaster('Clear layer', [patch]);
}

export function moveSelectionToActiveLayer() {
  const target = doc().layers[sel().activeLayerId];
  const ids = selectableIds(sel().objectIds).filter((id) => doc().objects[id].layerId !== target?.id);
  if (!target || target.type !== 'vector') {
    toast('Pick a vector layer in the Layers panel first, then move shapes to it.', 'info');
    return;
  }
  if (ids.length) apply(`Move to ${target.name}`, (x) => moveObjectsToLayer(x, ids, target.id));
}

// ---------------------------------------------------------------- reveal animation
export function addRevealCover() {
  addCover();
  toolStore.getState().setActive('reveal');
}

/** Clears every recorded stroke and restores the full cover (undoable). */
export function resetReveal(id: Id) {
  const d = doc();
  const l = d.layers[id];
  if (!isRevealCover(l)) return;
  const target = getSurface(id, d.canvas.width, d.canvas.height);
  const finish = beginSurfaceEdit(target, id);
  const next = { ...l.reveal, strokes: [] };
  renderFullCover(target, next);
  notifySurface(id);
  const patch = finish();
  documentStore.getState().pushRaster('Reset reveal', patch ? [patch] : [], (x) => updateLayer(x, id, { reveal: next }));
}

/** Changes the cover colour and rebuilds the cover from the recorded strokes (undoable). */
export function setRevealCoverColor(id: Id, color: string) {
  const d = doc();
  const l = d.layers[id];
  if (!isRevealCover(l) || l.reveal.coverColor === color) return;
  const target = getSurface(id, d.canvas.width, d.canvas.height);
  const finish = beginSurfaceEdit(target, id);
  const next = { ...l.reveal, coverColor: color };
  renderFullCover(target, next);
  notifySurface(id);
  const patch = finish();
  documentStore.getState().pushRaster('Cover colour', patch ? [patch] : [], (x) => updateLayer(x, id, { reveal: next }));
}

/** Timing settings (speed, max pause, lead-in); coalesced while dragging a field. */
export function setRevealTiming(id: Id, patch: Partial<Pick<RevealData, 'speed' | 'maxGap' | 'leadIn'>>) {
  liveEdit('Reveal timing', (x) => {
    const l = x.layers[id];
    return isRevealCover(l) ? updateLayer(x, id, { reveal: { ...l.reveal, ...patch } }) : x;
  });
}

/** End of every animation in the document (reveal covers and draw & colour layers). */
export const animationTotal = (d: ProjectDocument) => (painterOn(d) ? d.painter!.seconds - 1.5 - 1e-6 : Math.max(revealTotal(d.layers), drawAnimTotal(d), keyframesEnd(d), finishEnd(d), stickersEnd(d), nameTraceEnd(d) + 1, loopEnd(d)));

/** Sets the timeline duration to the end of all animations (plus a short hold on the final picture). */
export function fitTimelineToAnimation() {
  const total = animationTotal(doc());
  if (!total) {
    toast('Nothing is animated yet. Record reveal strokes (R), or use "Animate drawing" on a vector layer.', 'info');
    return;
  }
  const duration = Math.max(1, Math.ceil((total + 1.5) * 10) / 10);
  apply('Fit timeline', (x) => ({ ...x, timeline: { ...x.timeline, duration } }));
}

/** Grows the timeline so the whole animation fits (never shrinks it). */
export const growTimeline = (d: ProjectDocument): ProjectDocument => {
  const need = fitLength(d);
  return need > d.timeline.duration ? { ...d, timeline: { ...d.timeline, duration: need } } : d;
};

/** Sets the video length to just fit the animation. */
export const fitToAnimation = (d: ProjectDocument): ProjectDocument => ({ ...d, timeline: { ...d.timeline, duration: Math.max(1, fitLength(d)) } });

/** Video length that just fits the animation, seconds. */
const fitLength = (d: ProjectDocument) => Math.ceil((animationTotal(d) + 1.5) * 10) / 10;

// ---------------------------------------------------------------- draw & colour animation
/** Turns on the auto "draw the lines, then colour in" animation for a vector layer. */
export function enableDrawAnim(layerId: Id, preset: DrawOrderPreset = 'smart') {
  const d = doc();
  const l = d.layers[layerId];
  if (!l || l.type !== 'vector') {
    toast('Pick a vector layer (for example a traced image) to animate its drawing.', 'info');
    return;
  }
  if (!l.objectIds.length) {
    toast('This layer has no shapes to draw yet.', 'info');
    return;
  }
  apply('Animate drawing', (x) => withDrawAnim(x, layerId, preset));
}

/** Document with the draw & colour animation turned on for a vector layer (timeline grown to fit). */
export function withDrawAnim(d: ProjectDocument, layerId: Id, preset: DrawOrderPreset = 'smart', patch: Partial<DrawAnimation> = {}): ProjectDocument {
  const order = orderByPreset(d, d.layers[layerId].objectIds, preset);
  return growTimeline(updateLayer(d, layerId, { drawAnim: { ...DEFAULT_DRAW_ANIM, order, orderPreset: preset, ...patch } }));
}

/**
 * Animation for a cartoon trace: the Lines layer draws itself first (pencil, no palette),
 * then the Colours layer only colours in (brush and palette), starting when the lines are done.
 */
/** New traced pictures: a hand holds the marker and the brush, like a drawing video. */
const CARTOON_HAND = true;

/** Turns the hand on or off for every draw & colour layer, so lines and colours match. */
export function setHandForAll(hand: boolean) {
  apply(hand ? 'Show hand' : 'Hide hand', (x) => {
    let d = x;
    for (const id of x.layerOrder) {
      const l = x.layers[id];
      if (hasDrawAnim(l)) d = updateLayer(d, id, { drawAnim: { ...l.drawAnim, hand } });
    }
    return d;
  });
}

export function withCartoonAnim(d: ProjectDocument, lines: Id | null, colours: Id | null): ProjectDocument {
  let x = d;
  if (lines) x = withDrawAnim(x, lines, 'smart', { palette: false, pencil: true, pen: 'marker', hand: CARTOON_HAND, keepLines: true, drawSpeed: 380, minDraw: 0.4, gap: 0.25, partPause: 0.7 });
  if (colours) x = withDrawAnim(x, colours, 'smart', { colourOnly: true, hand: CARTOON_HAND, fillSpeed: 700, partPause: 0.3, startAfter: lines, startAt: lines ? 0.4 : 0.5, pencil: false, keepLines: false, palette: true, pickDuration: 0.9, fillDuration: 0.9, gap: 0.15 });
  return x;
}

/** Starts "click shapes in order": the next clicks on this layer's shapes set the drawing order. */
export function startOrderPick(layerId: Id) {
  if (!hasDrawAnim(doc().layers[layerId])) return;
  selectionStore.getState().clear();
  uiStore.setState({ orderPick: { layerId, picked: [] } });
  toast('Click the shapes in the order they should be drawn. Press Esc or Done to finish.', 'info');
}

export function endOrderPick() {
  const p = uiStore.getState().orderPick;
  uiStore.setState({ orderPick: null });
  if (p?.picked.length) toast(`Order set: ${p.picked.length} shape${p.picked.length === 1 ? '' : 's'} first, the rest keep their order.`, 'success');
}

/** In pick mode: the clicked shape becomes the next one drawn. Clicking it again takes it back out. */
export function pickInOrder(objectId: Id) {
  const p = uiStore.getState().orderPick;
  const d = doc();
  const l = p ? d.layers[p.layerId] : undefined;
  if (!p || !hasDrawAnim(l) || d.objects[objectId]?.layerId !== l.id) return;
  const picked = p.picked.includes(objectId) ? p.picked.filter((id) => id !== objectId) : [...p.picked, objectId];
  uiStore.setState({ orderPick: { ...p, picked } });
  const rest = drawOrder(d, l).filter((id) => !picked.includes(id));
  apply('Pick drawing order', (x) => updateLayer(x, l.id, { drawAnim: { ...l.drawAnim, order: [...picked, ...rest], orderPreset: 'custom' } }));
}

/** Sets the whole drawing order of a layer (becomes a custom order). */
export function setDrawOrder(layerId: Id, order: Id[]) {
  const l = doc().layers[layerId];
  if (!hasDrawAnim(l)) return;
  apply('Change drawing order', (x) => updateLayer(x, layerId, { drawAnim: { ...l.drawAnim, order, orderPreset: 'custom' } }));
}

export function removeDrawAnim(layerId: Id) {
  apply('Remove drawing animation', (x) => updateLayer(x, layerId, { drawAnim: undefined }));
}

/** Line-only shapes (a stroke and no fill) on a layer: the traced lines. */
export function lineObjectIds(d: ProjectDocument, layerId: Id): Id[] {
  const l = d.layers[layerId];
  if (!l) return [];
  return l.objectIds.filter((id) => {
    const o = d.objects[id] as SceneObject | undefined;
    return !!o && 'stroke' in o && o.stroke.paint.kind !== 'none' && (!('fill' in o) || o.fill.kind === 'none');
  });
}

/** Sets the thickness of every line on a layer at once (coalesced while dragging). */
export function setLayerLineWidth(layerId: Id, width: number) {
  const w = Math.max(0.5, Math.min(100, width));
  liveEdit('Line thickness', (x) => updateObjects(x, lineObjectIds(x, layerId), (o) => ({ ...o, stroke: { ...o.stroke, width: w } })));
}

/** Changes draw & colour settings (coalesced while dragging). Choosing an order preset re-sorts the shapes. */
export function setDrawAnim(layerId: Id, patch: Partial<DrawAnimation>) {
  liveEdit('Drawing animation', (x) => {
    const l = x.layers[layerId];
    if (!hasDrawAnim(l)) return x;
    const next = { ...l.drawAnim, ...patch };
    if (patch.orderPreset && patch.orderPreset !== 'custom') next.order = orderByPreset(x, l.objectIds, patch.orderPreset);
    return growTimeline(updateLayer(x, layerId, { drawAnim: next }));
  });
}

/** Colour from picture: the shapes of this layer show their part of the traced picture. */
export function colourFromTracedPicture(layerId: Id) {
  const doc = documentStore.getState().doc;
  const p = tracedPicture(doc);
  if (!p) {
    toast('No picture found to colour from. Import the coloured picture first, or pick a file.', 'error');
    return;
  }
  const l = doc.layers[layerId];
  setDrawAnim(layerId, { picture: { ...p, shine: hasDrawAnim(l) ? l.drawAnim.picture?.shine : undefined } });
  toast('Colours now come from the picture', 'success');
}

/** Colour from picture: a coloured picture file (like a coloured version of the line picture). */
export async function colourFromPictureFile(layerId: Id, file: Blob) {
  const doc = documentStore.getState().doc;
  try {
    const p = await pictureFromFile(doc, layerId, file);
    const l = documentStore.getState().doc.layers[layerId];
    setDrawAnim(layerId, { picture: { ...p, shine: hasDrawAnim(l) ? l.drawAnim.picture?.shine : undefined } });
    toast('Colours now come from the picture', 'success');
  } catch (e) {
    toast((e as Error).message, 'error');
  }
}

/** Back to flat colours. */
export function removeColourPicture(layerId: Id) {
  setDrawAnim(layerId, { picture: undefined });
}

/** Moves a shape earlier (-1) or later (+1) in the drawing order. */
export function moveInDrawOrder(objectId: Id, delta: number) {
  const d = doc();
  const o = d.objects[objectId];
  const l = o && d.layers[o.layerId];
  if (!hasDrawAnim(l)) return;
  const order = drawOrder(d, l);
  const i = order.indexOf(objectId);
  const j = Math.max(0, Math.min(order.length - 1, i + delta));
  if (i < 0 || i === j) return;
  order.splice(i, 1);
  order.splice(j, 0, objectId);
  apply('Change drawing order', (x) => updateLayer(x, l.id, { drawAnim: { ...l.drawAnim, order, orderPreset: 'custom' } }));
}

/** Guessing game: ask "what colour?" for this shape (true), never (false), or as the theme says (undefined). */
export function setShapeGuess(objectId: Id, guess: boolean | undefined) {
  const o = doc().objects[objectId];
  if (!o) return;
  apply(guess ? 'Ask colour for shape' : 'No colour question for shape', (x) => {
    const l = x.layers[o.layerId];
    if (!hasDrawAnim(l)) return x;
    const cur = { ...l.drawAnim.overrides[objectId] };
    if (guess === undefined) delete cur.guess;
    else cur.guess = guess;
    const overrides = { ...l.drawAnim.overrides, [objectId]: cur };
    if (!Object.keys(cur).length) delete overrides[objectId];
    return growTimeline(updateLayer(x, l.id, { drawAnim: { ...l.drawAnim, overrides } }));
  });
}

/** The move a shape does when it is coloured: its own move, 'none', or undefined (the same as all parts). */
export function setShapeMove(objectId: Id, move: ShapeMove | 'none' | undefined) {
  const o = doc().objects[objectId];
  if (!o) return;
  apply('Shape move', (x) => {
    const l = x.layers[o.layerId];
    if (!hasDrawAnim(l)) return x;
    const cur = { ...l.drawAnim.overrides[objectId] };
    if (move === undefined) delete cur.move;
    else cur.move = move;
    const overrides = { ...l.drawAnim.overrides, [objectId]: cur };
    if (!Object.keys(cur).length) delete overrides[objectId];
    return growTimeline(updateLayer(x, l.id, { drawAnim: { ...l.drawAnim, overrides } }));
  });
}

/** Per-shape timing override (undefined restores the automatic timing). */
export function setDrawOverride(objectId: Id, patch: { draw?: number; fill?: number }) {
  const o = doc().objects[objectId];
  if (!o) return;
  liveEdit('Shape timing', (x) => {
    const l = x.layers[o.layerId];
    if (!hasDrawAnim(l)) return x;
    const cur = { ...l.drawAnim.overrides[objectId], ...patch };
    for (const k of ['draw', 'fill'] as const) if (cur[k] === undefined) delete cur[k];
    const overrides = { ...l.drawAnim.overrides, [objectId]: cur };
    if (!Object.keys(cur).length) delete overrides[objectId];
    return growTimeline(updateLayer(x, l.id, { drawAnim: { ...l.drawAnim, overrides } }));
  });
}

// ---------------------------------------------------------------- image import & tracing
/** Imports image files as reference layers; offers tracing for the last one. */
export async function importImages(files: FileList | File[]) {
  let last: Id | null = null;
  for (const f of Array.from(files)) {
    try {
      last = await importImageFile(f);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }
  if (last) {
    editPicture(last);
    toast('Picture added. Drag a corner to make it bigger or smaller, drag inside to move it, then tap Done. Use "Trace image" in the Layers panel to turn it into shapes.', 'success');
  }
}

/** Opens the trace dialog for the active (or topmost) pixel layer. */
export function openTraceDialog() {
  const d = doc();
  const active = d.layers[sel().activeLayerId];
  const ok = (id: Id) => d.layers[id] && (d.layers[id].type === 'reference' || d.layers[id].type === 'raster') && !!peekSurface(id);
  const id = active && ok(active.id) ? active.id : [...d.layerOrder].reverse().find(ok);
  if (!id) {
    toast('Import an image first (drop it on the canvas or use the Import image button), or select a painting layer.', 'info');
    return;
  }
  if (id !== active?.id) sel().setActiveLayer(id);
  uiStore.getState().openDialog('trace');
}

/** The pixel layer to trace: the active one, else the topmost one. */
function pixelLayerToTrace(): Id | undefined {
  const d = doc();
  const active = d.layers[sel().activeLayerId];
  const ok = (id: Id) => d.layers[id] && (d.layers[id].type === 'reference' || d.layers[id].type === 'raster') && !!peekSurface(id);
  return active && ok(active.id) ? active.id : [...d.layerOrder].reverse().find(ok);
}

/** Opens "Trace by outline colour". Without a picture yet, the dialog offers to pick one. */
export function openOutlineKeyDialog() {
  const id = pixelLayerToTrace();
  if (id && id !== sel().activeLayerId) sel().setActiveLayer(id);
  uiStore.getState().openDialog('outlinekey');
}

/** Opens an AI picture with coloured outlines big on a new page, then "Trace by outline colour". */
export async function outlineKeyPictureFile(file: File) {
  const s = documentStore.getState();
  if (s.revision !== s.savedRevision) await saveNow(true);
  const { width, height } = doc().canvas;
  await loadDocument(withLastLook(createDocument(file.name.replace(/\.[^.]+$/, '') || 'My picture', { width, height, background: '#ffffff', transparent: false })));
  const id = await importImageFile(file, { big: true });
  sel().setActiveLayer(id);
  uiStore.getState().openDialog('outlinekey');
}

// ---------------------------------------------------------------- keyframes
const playhead = () => animationStore.getState().time;

/** Keyframes position, scale, rotation and opacity of the selected shapes at the playhead. */
export function addKeyframe() {
  const ids = selectableIds(sel().objectIds);
  if (!ids.length) {
    toast('Select one or more shapes first, then add a keyframe at the playhead.', 'info');
    return;
  }
  const t = playhead();
  apply('Add keyframe', (d) => growTimeline(ids.reduce((x, id) => keyAllProps(x, id, t), d)));
  toast(`Keyframe added at ${t.toFixed(2)} s. Move the playhead and change the shape to animate it.`, 'success');
}

export function deleteKeyframe() {
  const ids = selectableIds(sel().objectIds);
  if (ids.length) apply('Delete keyframe', (d) => deleteKeyframesAt(d, ids, playhead()));
}

export function setKeyframeEasing(easing: Easing) {
  const ids = selectableIds(sel().objectIds);
  if (ids.length) apply('Keyframe easing', (d) => setEasingAt(d, ids, playhead(), easing));
}

/** Retimes an object's keyframe (drag on the timeline). */
export function retimeKeyframe(objectId: Id, from: number, to: number) {
  apply('Move keyframe', (d) => growTimeline(moveKeyframes(d, [objectId], from, to)));
}

/** Removes all animation (tracks) from the selected shapes; they keep their current look. */
export function clearAnimation() {
  const ids = new Set(selectableIds(sel().objectIds));
  if (ids.size) apply('Remove keyframes', (d) => ({ ...d, timeline: { ...d.timeline, tracks: d.timeline.tracks.filter((tr) => !ids.has(tr.targetId)) } }));
}

/** Changes the video theme (board, frame, colour box, colouring tool). */
export function setTheme(patch: Partial<VideoTheme>) {
  apply('Video theme', (d) => {
    const next = { ...themeOf(d), ...patch };
    // Picking crayons or pencils also colours with them (the tool can still be changed after).
    if (patch.colourBox && !patch.brush) next.brush = patch.colourBox === 'crayons' ? 'crayon' : patch.colourBox === 'pencils' ? 'pencil' : patch.colourBox === 'markers' ? 'marker' : 'brush';
    // The end show needs a few seconds after the picture is done.
    return growTimeline({ ...d, theme: next });
  });
}

/** Shows or hides the colour box on every draw & colour layer. */
export function setColourBoxForAll(palette: boolean) {
  apply(palette ? 'Show colour box' : 'Hide colour box', (x) => withColourBox(x, palette));
}

/**
 * Adds an animated sticker in the middle of the page (on a "Stickers" layer on top)
 * and picks it, so it can be moved, resized and turned right away.
 */
export function addSticker(info: StickerInfo, appear: 'done' | 'start' = 'done') {
  const d0 = doc();
  const size = Math.round(Math.min(d0.canvas.width, d0.canvas.height) * 0.16);
  let made = '';
  apply('Add sticker', (d) => {
    let x = d;
    let lid = x.layerOrder.find((id) => x.layers[id].name === 'Stickers' && x.layers[id].type === 'vector');
    if (!lid) {
      const l = createLayer('Stickers', 'vector');
      x = { ...x, layers: { ...x.layers, [l.id]: l }, layerOrder: [...x.layerOrder, l.id] };
      lid = l.id;
    }
    const geom = buildShape('rectangle', STICKER_BOX, STICKER_BOX, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never);
    const o = createPathObject(geom, lid, { fill: { kind: 'solid', color: '#ffffff', opacity: 0 }, stroke: { paint: { kind: 'none' }, width: 0, cap: 'round', join: 'round', dash: null } }, info.name, false, {
      x: d.canvas.width / 2,
      y: d.canvas.height / 2,
      scaleX: size / STICKER_BOX,
      scaleY: size / STICKER_BOX,
    });
    made = o.id;
    return growTimeline(addObject(x, { ...o, sticker: { kind: info.kind, variant: info.variant, appear } }));
  });
  if (made) {
    const lid = doc().objects[made].layerId;
    sel().setActiveLayer(lid);
    sel().setObjects([made]);
    toolStore.getState().setActive('select');
  }
  return made;
}

/** Changes the picked sticker(s): look or when it appears. */
export interface StickerPlace {
  x: number;
  y: number;
  /** Times its size now. */
  k: number;
}

/** Moves and resizes stickers (by shape id), in one undo step. */
export function placeStickers(places: Record<string, StickerPlace>) {
  apply('Move sticker', (d) => updateObjects(d, Object.keys(places).filter((id) => d.objects[id]), (o) => ({ ...o, transform: { ...o.transform, x: places[o.id].x, y: places[o.id].y, scaleX: o.transform.scaleX * places[o.id].k, scaleY: o.transform.scaleY * places[o.id].k } })));
}

export function setSticker(patch: Partial<import('@/types/document').StickerData>) {
  updateSelected('Sticker', (o) => (o.sticker ? { ...o, sticker: { ...o.sticker, ...patch } } : o));
}
