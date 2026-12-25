/**
 * Document + history store (framework-agnostic; React binds via hooks).
 *
 * - `apply(label, fn)` performs one undoable edit.
 * - `begin()` / `preview(fn)` / `commit(label)` group continuous interactions
 *   (dragging a node, moving an object) into a single history entry.
 */
import { createStore } from 'zustand/vanilla';
import type { ProjectDocument } from '@/types/document';
import { applyPatch, diffDocuments, type Patch } from '@/engine/history/patch';
import { createDocument } from '@/services/projectService';
import { applyRasterPatch, type RasterPatch } from '@/engine/raster/surfaces';
import { autoKey, syncAnimated } from '@/engine/animation/keyframes';
import { animationStore } from './animationStore';

const now = () => animationStore.getState().time;

const HISTORY_LIMIT = 300;
const RASTER_HISTORY_BYTES = 400 * 1024 * 1024;

export interface DocumentState {
  doc: ProjectDocument;
  past: Patch[];
  future: Patch[];
  /** Document at the start of the current interactive transaction. */
  txBase: ProjectDocument | null;
  /** Increments on every committed change (drives autosave). */
  revision: number;
  /** Revision at last successful save. */
  savedRevision: number;

  load(doc: ProjectDocument): void;
  /** One undoable edit. `join`: it becomes part of the last undo step when that one has the same label. */
  apply(label: string, fn: (doc: ProjectDocument) => ProjectDocument, join?: boolean): void;
  begin(): void;
  preview(fn: (doc: ProjectDocument) => ProjectDocument): void;
  commit(label: string): void;
  cancel(): void;
  undo(): void;
  redo(): void;
  markSaved(revision: number): void;
  /** Records a pixel edit (already applied to the surface), optionally with document changes. */
  pushRaster(label: string, raster: RasterPatch[], fn?: (doc: ProjectDocument) => ProjectDocument): void;
}

export const documentStore = createStore<DocumentState>((set, get) => ({
  doc: createDocument(),
  past: [],
  future: [],
  txBase: null,
  revision: 0,
  savedRevision: 0,

  load(doc) {
    set({ doc: syncAnimated(doc, now()), past: [], future: [], txBase: null, revision: 0, savedRevision: 0 });
  },

  apply(label, fn, join) {
    const s = get();
    if (s.txBase) s.commit('Edit');
    const before = get().doc;
    // Edits to animated shapes become keyframes at the playhead.
    const after = autoKey(before, fn(before), now());
    if (after === before) return;
    const past = get().past;
    const last = past[past.length - 1];
    const joined = !!join && last?.label === label && !last.raster;
    const patch = diffDocuments(joined ? applyPatch(before, last, 0) : before, after, label);
    if (!patch) return;
    set({
      doc: { ...after, updatedAt: Date.now() },
      past: [...(joined ? past.slice(0, -1) : past), patch].slice(-HISTORY_LIMIT),
      future: [],
      revision: get().revision + 1,
    });
  },

  begin() {
    const s = get();
    if (s.txBase) return;
    set({ txBase: s.doc });
  },

  preview(fn) {
    const s = get();
    if (!s.txBase) set({ txBase: s.doc });
    const cur = get().doc;
    const next = autoKey(cur, fn(cur), now());
    if (next !== cur) set({ doc: next });
  },

  commit(label) {
    const { txBase, doc } = get();
    if (!txBase) return;
    const patch = diffDocuments(txBase, doc, label);
    if (!patch) {
      set({ txBase: null });
      return;
    }
    set({
      txBase: null,
      doc: { ...doc, updatedAt: Date.now() },
      past: [...get().past, patch].slice(-HISTORY_LIMIT),
      future: [],
      revision: get().revision + 1,
    });
  },

  cancel() {
    const { txBase } = get();
    if (txBase) set({ doc: txBase, txBase: null });
  },

  undo() {
    const s = get();
    if (s.txBase) s.cancel();
    const past = get().past;
    const patch = past[past.length - 1];
    if (!patch) return;
    patch.raster?.slice().reverse().forEach((r) => applyRasterPatch(r, 0));
    set({
      doc: syncAnimated(applyPatch(get().doc, patch, 0), now()),
      past: past.slice(0, -1),
      future: [patch, ...get().future],
      revision: get().revision + 1,
    });
  },

  redo() {
    const s = get();
    if (s.txBase) s.cancel();
    const [patch, ...rest] = get().future;
    if (!patch) return;
    patch.raster?.forEach((r) => applyRasterPatch(r, 1));
    set({
      doc: syncAnimated(applyPatch(get().doc, patch, 1), now()),
      past: [...get().past, patch],
      future: rest,
      revision: get().revision + 1,
    });
  },

  markSaved(revision) {
    set({ savedRevision: revision });
  },

  pushRaster(label, raster, fn) {
    const s = get();
    if (s.txBase) s.commit('Edit');
    const before = get().doc;
    const after = fn ? fn(before) : before;
    const docPatch = diffDocuments(before, after, label);
    const patch = { ...(docPatch ?? { label, time: Date.now(), objects: {}, layers: {}, fields: {} }), raster };
    // Keep pixel history within a memory budget by dropping the oldest steps.
    const past = [...get().past, patch].slice(-HISTORY_LIMIT);
    const bytes = (p: Patch) => (p.raster ?? []).reduce((n, r) => n + r.before.data.length + r.after.data.length, 0);
    let total = past.reduce((n, p) => n + bytes(p), 0);
    while (total > RASTER_HISTORY_BYTES && past.length > 1) total -= bytes(past.shift()!);
    set({
      doc: { ...after, updatedAt: Date.now() },
      past,
      future: [],
      revision: get().revision + 1,
    });
  },
}));

export const getDoc = () => documentStore.getState().doc;

// Keep animated shapes showing their values at the playhead (not an undoable edit).
animationStore.subscribe((s, prev) => {
  if (s.time === prev.time) return;
  const st = documentStore.getState();
  if (st.txBase) return;
  const doc = syncAnimated(st.doc, s.time);
  if (doc !== st.doc) documentStore.setState({ doc });
});
