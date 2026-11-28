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

const HISTORY_LIMIT = 300;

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
  apply(label: string, fn: (doc: ProjectDocument) => ProjectDocument): void;
  begin(): void;
  preview(fn: (doc: ProjectDocument) => ProjectDocument): void;
  commit(label: string): void;
  cancel(): void;
  undo(): void;
  redo(): void;
  markSaved(revision: number): void;
}

export const documentStore = createStore<DocumentState>((set, get) => ({
  doc: createDocument(),
  past: [],
  future: [],
  txBase: null,
  revision: 0,
  savedRevision: 0,

  load(doc) {
    set({ doc, past: [], future: [], txBase: null, revision: 0, savedRevision: 0 });
  },

  apply(label, fn) {
    const s = get();
    if (s.txBase) s.commit('Edit');
    const before = get().doc;
    const after = fn(before);
    if (after === before) return;
    const patch = diffDocuments(before, after, label);
    if (!patch) return;
    set({
      doc: { ...after, updatedAt: Date.now() },
      past: [...get().past, patch].slice(-HISTORY_LIMIT),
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
    const next = fn(get().doc);
    if (next !== get().doc) set({ doc: next });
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
    set({
      doc: applyPatch(get().doc, patch, 0),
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
    set({
      doc: applyPatch(get().doc, patch, 1),
      past: [...get().past, patch],
      future: rest,
      revision: get().revision + 1,
    });
  },

  markSaved(revision) {
    set({ savedRevision: revision });
  },
}));

export const getDoc = () => documentStore.getState().doc;
