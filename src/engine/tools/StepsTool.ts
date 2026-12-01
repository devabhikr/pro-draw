/**
 * Steps tool: draw a picture by hand, one line at a time (each line is one
 * numbered step), then switch to Colour and tap the parts in the order they
 * should be painted. Works with a finger, a pen or a mouse.
 */
import type { Vec2 } from '@/types/document';
import { toolStore } from '@/stores/toolStore';
import { viewStore } from '@/stores/viewStore';
import { addStepLine, colourPartAt, focusStepsLayer, stopPlayback } from '@/app/steps';
import type { Tool, ToolPointer } from './types';

let draft: Vec2[] | null = null;

const mode = () => toolStore.getState().steps.mode;

export const StepsTool: Tool = {
  id: 'steps',
  label: 'Steps (draw by hand)',
  hint: '1 Draw: drag over each line of your sketch. Each line is one step; end where you started to close a shape. 2 Colour: pick a colour, then tap the parts in the order you want.',
  cursor: () => (mode() === 'colour' ? 'cell' : 'crosshair'),
  onActivate() {
    focusStepsLayer(mode());
  },
  onDeactivate() {
    draft = null;
  },
  onDown(p: ToolPointer) {
    if (p.button !== 0) return;
    stopPlayback();
    if (mode() === 'colour') {
      colourPartAt(p.doc);
      return;
    }
    draft = [p.doc];
    toolStore.getState().setInteraction({ stepDraft: draft });
  },
  onMove(p, dragging) {
    if (!dragging || !draft) return;
    for (const c of p.coalesced ?? [p]) draft.push(c.doc);
    toolStore.getState().setInteraction({ stepDraft: draft.slice() });
  },
  onUp(p) {
    if (!draft) return;
    const pts = draft;
    draft = null;
    const last = pts[pts.length - 1];
    if (!last || last.x !== p.doc.x || last.y !== p.doc.y) pts.push(p.doc);
    toolStore.getState().setInteraction({ stepDraft: null });
    // (A second finger for pinch zoom ends the line here; the workspace then undoes it.)
    addStepLine(pts, viewStore.getState().zoom);
  },
  onKeyDown(e) {
    if (e.key === 'Escape' && draft) {
      draft = null;
      toolStore.getState().setInteraction({ stepDraft: null });
      return true;
    }
    return false;
  },
};
