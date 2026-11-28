import { createStore } from 'zustand/vanilla';
import type { Anchor, Paint, StrokeStyle, Vec2 } from '@/types/document';
import type { Rect } from '@/engine/bezier/cubic';
import type { ShapeKind } from '@/engine/paths/primitives';

export type ToolId =
  | 'select'
  | 'move'
  | 'pen'
  | 'node'
  | 'pencil'
  | 'brush'
  | 'eraser'
  | 'shape'
  | 'fill'
  | 'gradient'
  | 'eyedropper'
  | 'text'
  | 'hand';

/** Transient, render-only interaction state drawn by the overlay. */
export interface Interaction {
  /** Pen tool: anchors placed so far (world coordinates). */
  penDraft: Anchor[] | null;
  penCursor: Vec2 | null;
  penCanClose: boolean;
  /** Pen tool: continuing an existing open path (object id + which end). */
  penContinue: { objectId: string; end: 'start' | 'end' } | null;
  marquee: Rect | null;
  shapePreview: { kind: ShapeKind; rect: Rect; rotation: number } | null;
  gradientLine: { from: Vec2; to: Vec2 } | null;
  hoverObjectId: string | null;
  hoverSegment: { objectId: string; point: Vec2 } | null;
  status: string;
}

export interface ToolState {
  active: ToolId;
  /** Tool to return to when a temporary tool (Space → Hand) is released. */
  springBack: ToolId | null;
  fill: Paint;
  stroke: StrokeStyle;
  secondaryColor: string;
  shape: { kind: ShapeKind; sides: number; innerRatio: number; cornerRadius: number };
  interaction: Interaction;
  setActive(id: ToolId): void;
  setInteraction(patch: Partial<Interaction>): void;
  resetInteraction(): void;
}

const emptyInteraction: Interaction = {
  penDraft: null,
  penCursor: null,
  penCanClose: false,
  penContinue: null,
  marquee: null,
  shapePreview: null,
  gradientLine: null,
  hoverObjectId: null,
  hoverSegment: null,
  status: '',
};

export const toolStore = createStore<ToolState>((set, get) => ({
  active: 'select',
  springBack: null,
  fill: { kind: 'solid', color: '#ffcc4d' },
  stroke: { paint: { kind: 'solid', color: '#1d1d24' }, width: 4, cap: 'round', join: 'round', dash: null },
  secondaryColor: '#ff5e8a',
  shape: { kind: 'rectangle', sides: 5, innerRatio: 0.45, cornerRadius: 0 },
  interaction: emptyInteraction,
  setActive(id) {
    if (id === get().active) return;
    // Interaction state is reset by the tool registry after the old tool's onDeactivate runs.
    set({ active: id });
  },
  setInteraction(patch) {
    set({ interaction: { ...get().interaction, ...patch } });
  },
  resetInteraction() {
    set({ interaction: { ...emptyInteraction } });
  },
}));

export const colorOfPaint = (p: Paint, fallback = '#000000'): string => {
  if (p.kind === 'solid') return p.color;
  if (p.kind === 'linear' || p.kind === 'radial') return p.stops[0]?.color ?? fallback;
  return fallback;
};
