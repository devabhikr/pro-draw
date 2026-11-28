/**
 * Viewport transform: screen = doc * zoom + pan  (screen relative to the workspace element).
 */
import { createStore } from 'zustand/vanilla';
import type { Vec2 } from '@/types/document';
import { clamp } from '@/engine/math/vec';

export const MIN_ZOOM = 0.02;
export const MAX_ZOOM = 64;
const ZOOM_STEPS = [0.02, 0.05, 0.1, 0.125, 0.167, 0.25, 0.333, 0.5, 0.667, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];

export interface ViewState {
  zoom: number;
  panX: number;
  panY: number;
  viewportW: number;
  viewportH: number;
  setViewport(w: number, h: number): void;
  setPan(x: number, y: number): void;
  panBy(dx: number, dy: number): void;
  zoomAt(zoom: number, screen: Vec2): void;
  stepZoom(dir: 1 | -1, screen?: Vec2): void;
  fit(docW: number, docH: number, padding?: number): void;
  toDoc(screen: Vec2): Vec2;
  toScreen(doc: Vec2): Vec2;
}

export const viewStore = createStore<ViewState>((set, get) => ({
  zoom: 1,
  panX: 0,
  panY: 0,
  viewportW: 800,
  viewportH: 600,
  setViewport(w, h) {
    set({ viewportW: w, viewportH: h });
  },
  setPan(x, y) {
    set({ panX: x, panY: y });
  },
  panBy(dx, dy) {
    set({ panX: get().panX + dx, panY: get().panY + dy });
  },
  zoomAt(zoom, screen) {
    const s = get();
    const z = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    // Keep the doc point under the cursor fixed.
    const dx = (screen.x - s.panX) / s.zoom;
    const dy = (screen.y - s.panY) / s.zoom;
    set({ zoom: z, panX: screen.x - dx * z, panY: screen.y - dy * z });
  },
  stepZoom(dir, screen) {
    const s = get();
    const center = screen ?? { x: s.viewportW / 2, y: s.viewportH / 2 };
    const next =
      dir > 0 ? ZOOM_STEPS.find((z) => z > s.zoom * 1.001) ?? MAX_ZOOM : [...ZOOM_STEPS].reverse().find((z) => z < s.zoom * 0.999) ?? MIN_ZOOM;
    s.zoomAt(next, center);
  },
  fit(docW, docH, padding = 48) {
    const s = get();
    const z = clamp(Math.min((s.viewportW - padding * 2) / docW, (s.viewportH - padding * 2) / docH), MIN_ZOOM, MAX_ZOOM);
    set({ zoom: z, panX: (s.viewportW - docW * z) / 2, panY: (s.viewportH - docH * z) / 2 });
  },
  toDoc(p) {
    const s = get();
    return { x: (p.x - s.panX) / s.zoom, y: (p.y - s.panY) / s.zoom };
  },
  toScreen(p) {
    const s = get();
    return { x: p.x * s.zoom + s.panX, y: p.y * s.zoom + s.panY };
  },
}));
