import { createStore } from 'zustand/vanilla';

/** Pointer position in document coordinates (status bar readout). */
export const cursorStore = createStore<{ x: number; y: number; inside: boolean }>(() => ({ x: 0, y: 0, inside: false }));
