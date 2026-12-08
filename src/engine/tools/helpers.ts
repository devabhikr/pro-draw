import type { Vec2 } from '@/types/document';
import { layerLocked, layerShown } from '@/engine/document/groups';
import { prefsStore } from '@/stores/prefsStore';
import { viewStore } from '@/stores/viewStore';
import { documentStore } from '@/stores/documentStore';
import { selectionStore } from '@/stores/selectionStore';
import { toast } from '@/stores/uiStore';
import { addLayer } from '@/engine/document/mutations';
import { createLayer } from '@/services/projectService';

/** Snaps to the grid when grid snapping is enabled (or forced). */
export function snap(p: Vec2, force = false): Vec2 {
  const { snapToGrid, gridSize, allTools } = prefsStore.getState();
  if (!(snapToGrid && allTools) && !force) return p;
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
    // A picture or painting layer is active: draw on the drawing layer just above it, or make one.
    const order = doc.layerOrder;
    const above = doc.layers[order[order.indexOf(layer.id) + 1]];
    if (above && above.type === 'vector' && !above.drawAnim && !above.steps && !layerLocked(doc, above) && layerShown(doc, above)) {
      sel.setActiveLayer(above.id);
      return above.id;
    }
    const n = order.filter((id) => doc.layers[id].type === 'vector').length + 1;
    const fresh = createLayer(`Drawing ${n}`, 'vector');
    documentStore.getState().apply('Add drawing layer', (d) => addLayer(d, fresh, layer.id));
    sel.setActiveLayer(fresh.id);
    toast(`Made a new drawing layer "${fresh.name}" above "${layer.name}".`, 'info');
    return fresh.id;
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
