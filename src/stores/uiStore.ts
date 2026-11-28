import { createStore } from 'zustand/vanilla';
import type { Vec2 } from '@/types/document';

export type DialogId = 'open' | 'canvas' | 'export' | 'settings' | 'shortcuts' | 'new' | 'trace' | 'export-video' | 'text' | null;

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error' | 'warning';
  text: string;
}

export interface UiState {
  dialog: DialogId;
  toasts: Toast[];
  contextMenu: { screen: Vec2; objectId: string | null } | null;
  busy: string | null;
  /** Where the Text tool was clicked (document coordinates). */
  textAt: Vec2 | null;
  openDialog(d: DialogId): void;
  toast(text: string, kind?: Toast['kind']): void;
  dismissToast(id: number): void;
  setContextMenu(m: UiState['contextMenu']): void;
  setBusy(b: string | null): void;
}

let nextToast = 1;

export const uiStore = createStore<UiState>((set, get) => ({
  dialog: null,
  toasts: [],
  contextMenu: null,
  busy: null,
  textAt: null,
  openDialog(d) {
    set({ dialog: d });
  },
  toast(text, kind = 'info') {
    const id = nextToast++;
    set({ toasts: [...get().toasts.slice(-3), { id, kind, text }] });
    setTimeout(() => get().dismissToast(id), kind === 'error' ? 6000 : 3000);
  },
  dismissToast(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) });
  },
  setContextMenu(m) {
    set({ contextMenu: m });
  },
  setBusy(b) {
    set({ busy: b });
  },
}));

export const toast = (text: string, kind?: Toast['kind']) => uiStore.getState().toast(text, kind);
