import type { Vec2 } from '@/types/document';
import { layerLocked, layerShown } from '@/engine/document/groups';
import { prefsStore } from '@/stores/prefsStore';
import { viewStore } from '@/stores/viewStore';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { toast } from '@/stores/uiStore';

/** Snaps to the grid when grid snapping is enabled (or forced). */
export function snap(p: Vec2, force = false): Vec2 {
  const { snapToGrid, gridSize } = prefsStore.getState();
  if (!snapToGrid && !force) return p;
  return { x: Math.round(p.x / gridSize) * gridSize, y: Math.round(p.y / gridSize) * gridSize };
}

/** Converts a screen-pixel tolerance to document units at the current zoom. */
export const screenTol = (px: number) => px / viewStore.getState().zoom;

/** Returns the active layer id if it can receive new objects, otherwise warns and returns null. */
export function writableLayerId(): string | null {
  const doc = documentStore.getState().doc;
  const sel = selectionStore.getState();
  const layer = doc.layers[sel.activeLayerId] ?? doc.layers[doc.layerOrder[doc.layerOrder.length - 1]];
  if (!layer) return null;
  if (layer.type !== 'vector') {
    toast(`"${layer.name}" is not a vector layer. Select a vector layer to draw shapes.`, 'warning');
    return null;
  }
  if (layerLocked(doc, layer)) {
    toast(`Layer "${layer.name}" is locked.`, 'warning');
    return null;
  }
  if (!layerShown(doc, layer)) {
    toast(`Layer "${layer.name}" is hidden. Show it to draw on it.`, 'warning');
    return null;
  }
  return layer.id;
}
