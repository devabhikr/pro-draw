import type { ToolId } from '@/stores/toolStore';
import { toolStore } from '@/stores/toolStore';
import type { Tool } from './types';
import { MoveTool, SelectTool } from './SelectTool';
import { PenTool } from './PenTool';
import { NodeTool } from './NodeTool';
import { EyedropperTool, FillTool, GradientTool, HandTool, ShapeTool, TextTool } from './BasicTools';
import { BrushTool, EraserTool, PencilTool } from './PaintTools';
import { RevealTool } from './RevealTool';
import { StepsTool } from './StepsTool';
import { PictureTool } from './PictureTool';

export const TOOLS: Record<ToolId, Tool> = {
  select: SelectTool,
  move: MoveTool,
  picture: PictureTool,
  pen: PenTool,
  node: NodeTool,
  pencil: PencilTool,
  brush: BrushTool,
  eraser: EraserTool,
  reveal: RevealTool,
  steps: StepsTool,
  shape: ShapeTool,
  fill: FillTool,
  gradient: GradientTool,
  eyedropper: EyedropperTool,
  text: TextTool,
  hand: HandTool,
};

/** Toolbar order and single-key shortcuts. */
export const TOOL_ORDER: { id: ToolId; key: string }[] = [
  { id: 'select', key: 'V' },
  { id: 'move', key: 'M' },
  { id: 'picture', key: 'Q' },
  { id: 'pen', key: 'P' },
  { id: 'node', key: 'A' },
  { id: 'pencil', key: 'N' },
  { id: 'brush', key: 'B' },
  { id: 'eraser', key: 'E' },
  { id: 'reveal', key: 'R' },
  { id: 'steps', key: 'D' },
  { id: 'shape', key: 'U' },
  { id: 'fill', key: 'K' },
  { id: 'gradient', key: 'G' },
  { id: 'eyedropper', key: 'I' },
  { id: 'text', key: 'T' },
  { id: 'hand', key: 'H' },
];

export const getActiveTool = (): Tool => TOOLS[toolStore.getState().active];

// Run activate/deactivate hooks whenever the tool changes.
toolStore.subscribe((s, prev) => {
  if (s.active === prev.active) return;
  TOOLS[prev.active].onDeactivate?.();
  toolStore.getState().resetInteraction();
  TOOLS[s.active].onActivate?.();
});
