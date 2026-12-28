import { createStore } from 'zustand/vanilla';
import type { Vec2 } from '@/types/document';

export type DialogId = 'open' | 'canvas' | 'export' | 'settings' | 'shortcuts' | 'new' | 'trace' | 'export-video' | 'text' | 'ai' | 'audio' | 'theme' | 'story' | 'realbrush' | 'outlinekey' | 'style' | 'stickers' | 'talk' | 'save' | 'painter' | 'letters' | null;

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
  /** Story voices being made in the background (null: not now), and why the last try stopped. */
  voices: { msg: string; frac: number; done: number; total: number } | null;
  voiceError: string | null;
  /** Where the Text tool was clicked (document coordinates). */
  textAt: Vec2 | null;
  /** "Click shapes in order" mode: each click on a shape of this layer gives it the next number. */
  orderPick: { layerId: string; picked: string[] } | null;
  /** Show drawing-order numbers on the shapes of the active animated layer. */
  showOrderNumbers: boolean;
  /** Shape under the pointer in the drawing-order list (outlined on the canvas). */
  orderHover: string | null;
  /** Sound clip picked in the Audio panel / timeline. */
  audioClipId: string | null;
  /** Moving the colour name pop-up: drag it on the picture. */
  moveName: boolean;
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
  voices: null,
  voiceError: null,
  textAt: null,
  orderPick: null,
  showOrderNumbers: true,
  orderHover: null,
  audioClipId: null,
  moveName: false,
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
