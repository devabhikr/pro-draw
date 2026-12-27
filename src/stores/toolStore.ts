import { createStore } from 'zustand/vanilla';
import type { Anchor, Paint, PatternName, RevealBrush, ShinyName, StrokeStyle, TextureName, Vec2 } from '@/types/document';
import { DEFAULT_REVEAL_BRUSH } from '@/engine/animation/reveal';
import type { Rect } from '@/engine/bezier/cubic';
import type { ShapeKind } from '@/engine/paths/primitives';
import { BRUSH_PRESETS, type BrushKind, type BrushSettings } from '@/engine/brushes/brushEngine';

export type BrushToolSettings = Omit<BrushSettings, 'color'>;

export type ToolId =
  | 'select'
  | 'move'
  | 'picture'
  | 'pen'
  | 'node'
  | 'pencil'
  | 'brush'
  | 'eraser'
  | 'reveal'
  | 'steps'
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
  /** Brush cursor position (document coordinates) for painting tools. */
  brushCursor: Vec2 | null;
  /** Live stroke buffer shown above its layer while painting. */
  strokePreview: { layerId: string; canvas: HTMLCanvasElement; opacity: number } | null;
  /** Steps tool: the line being drawn by hand (document coordinates). */
  stepDraft: Vec2[] | null;
  /** Picture tool: where the picture is (document coordinates). */
  pictureBox: { layerId: string; x: number; y: number; w: number; h: number } | null;
}

/** Steps tool: draw the lines one step at a time, then tap the parts to colour them in order. */
export interface StepsSettings {
  mode: 'draw' | 'colour';
  lineWidth: number;
  lineColor: string;
  /** Smart hand tracing: lines snap onto the picture's lines and almost-straight lines become straight (on unless false). */
  snap?: boolean;
}

/** How the Fill tool paints a tapped shape: flat colour, a texture, or a pattern. */
export type FillFinish = 'plain' | TextureName | ShinyName | PatternName;

const TEXTURES: readonly string[] = ['paper', 'crayon', 'canvas', 'watercolor', 'chalk', 'glitter', 'glitterfade', 'metal', 'rainbow', 'bronze', 'gems', 'holo', 'shimmer', 'cream', 'gloss', 'gold'];

/** Paint for a colour in the chosen finish (patterns draw the colour on white). */
export function finishPaint(color: string, finish: FillFinish): Paint {
  if (finish === 'plain') return { kind: 'solid', color };
  if (TEXTURES.includes(finish)) return { kind: 'texture', texture: finish as TextureName | ShinyName, color, scale: 1, strength: 1 };
  return { kind: 'pattern', pattern: finish as PatternName, color, background: '#ffffff', scale: 1, rotation: 0 };
}

/** The finish a paint uses (plain for anything that is not a texture or pattern). */
export const finishOf = (p: Paint): FillFinish => (p.kind === 'texture' ? p.texture : p.kind === 'pattern' ? p.pattern : 'plain');

export interface ToolState {
  active: ToolId;
  /** Tool to return to when a temporary tool (Space → Hand) is released. */
  springBack: ToolId | null;
  fill: Paint;
  stroke: StrokeStyle;
  secondaryColor: string;
  shape: { kind: ShapeKind; sides: number; innerRatio: number; cornerRadius: number };
  /** Per-tool brush settings. The Brush tool switches between brush/soft/marker/airbrush presets. */
  brushes: { pencil: BrushToolSettings; brush: BrushToolSettings; eraser: BrushToolSettings };
  brushPresets: Partial<Record<BrushKind, BrushToolSettings>>;
  /** Paint bucket: colour tolerance (0..255) and whether to sample all visible layers. */
  bucket: { tolerance: number; sampleAll: boolean; gap: number };
  /** Reveal tool brush (snapshotted into each recorded reveal stroke). */
  revealBrush: RevealBrush;
  /** Show the artwork faintly through the reveal cover while editing. */
  revealGhost: boolean;
  steps: StepsSettings;
  setRevealBrush(patch: Partial<RevealBrush>): void;
  interaction: Interaction;
  setBrush(tool: 'pencil' | 'brush' | 'eraser', patch: Partial<BrushToolSettings>): void;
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
  brushCursor: null,
  strokePreview: null,
  stepDraft: null,
  pictureBox: null,
};

export const toolStore = createStore<ToolState>((set, get) => ({
  active: 'select',
  springBack: null,
  fill: { kind: 'solid', color: '#ffcc4d' },
  stroke: { paint: { kind: 'solid', color: '#1d1d24' }, width: 4, cap: 'round', join: 'round', dash: null },
  secondaryColor: '#ff5e8a',
  shape: { kind: 'rectangle', sides: 5, innerRatio: 0.45, cornerRadius: 0 },
  brushes: { pencil: { ...BRUSH_PRESETS.pencil }, brush: { ...BRUSH_PRESETS.brush }, eraser: { ...BRUSH_PRESETS.eraser } },
  brushPresets: {},
  bucket: { tolerance: 32, sampleAll: true, gap: 1 },
  revealBrush: { ...DEFAULT_REVEAL_BRUSH },
  revealGhost: true,
  steps: { mode: 'draw', lineWidth: 6, lineColor: '#1d1d24' },
  setRevealBrush(patch) {
    set({ revealBrush: { ...get().revealBrush, ...patch } });
  },
  interaction: emptyInteraction,
  setBrush(tool, patch) {
    const cur = get().brushes[tool];
    const next = { ...cur, ...patch };
    // Switching the Brush tool's preset restores that preset's remembered settings.
    if (tool === 'brush' && patch.kind && patch.kind !== cur.kind) {
      const saved = get().brushPresets[patch.kind] ?? BRUSH_PRESETS[patch.kind];
      set({ brushPresets: { ...get().brushPresets, [cur.kind]: cur }, brushes: { ...get().brushes, brush: { ...saved } } });
      return;
    }
    set({ brushes: { ...get().brushes, [tool]: next } });
  },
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
  if (p.kind === 'pattern' || p.kind === 'texture') return p.color;
  if (p.kind === 'image') return p.averageColor;
  return fallback;
};
