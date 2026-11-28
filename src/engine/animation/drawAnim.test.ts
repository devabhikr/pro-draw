import { describe, expect, it } from 'vitest';
import type { Layer, ProjectDocument } from '@/types/document';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { objectMarkup } from '../rendering/paint';
import { DEFAULT_DRAW_ANIM, drawAnimTotal, drawLayerMarkup, drawSchedule, frameOf, orderByPreset, outlineLength } from './drawAnim';

const style = { fill: { kind: 'solid' as const, color: '#ff0000' }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } };

function docWithSquares(): { doc: ProjectDocument; layer: Layer; ids: string[] } {
  let doc = createDocument();
  const lid = doc.layerOrder[0];
  const ids: string[] = [];
  // Bottom square added first (stack order), top square second.
  for (const [x, y] of [
    [100, 500],
    [100, 100],
  ]) {
    const o = createPathObject(buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style, 'Sq', false, { x: x + 50, y: y + 50 });
    ids.push(o.id);
    doc = addObject(doc, o);
  }
  doc = updateLayer(doc, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, palette: false, fillStyle: 'wipe', pencil: false, startAt: 0, drawSpeed: 400, minDraw: 0, maxDraw: 10, fillDuration: 1, gap: 0, order: orderByPreset(doc, doc.layers[lid].objectIds, 'top-bottom') } });
  return { doc, layer: doc.layers[lid], ids };
}

describe('draw & colour animation', () => {
  it('measures outline length in document px', () => {
    const { doc, ids } = docWithSquares();
    expect(outlineLength(doc.objects[ids[0]])).toBeCloseTo(400, 0);
  });

  it('orders top-to-bottom and draws all lines before colouring', () => {
    const { doc, layer, ids } = docWithSquares();
    const { items, total } = drawSchedule(doc, layer as never);
    expect(items.map((i) => i.objectId)).toEqual([ids[1], ids[0]]);
    expect(items[0]).toMatchObject({ drawStart: 0 });
    expect(items[0].drawEnd).toBeCloseTo(1, 1);
    expect(items[1].drawEnd).toBeCloseTo(2, 1);
    expect(items[0].fillStart).toBeCloseTo(2, 1);
    expect(items[1].fillEnd).toBeCloseTo(4, 1);
    expect(total).toBeCloseTo(4, 1);
    expect(drawAnimTotal(doc)).toBeCloseTo(4, 1);
  });

  it('supports shape-by-shape sequencing and per-shape overrides', () => {
    const { doc, layer, ids } = docWithSquares();
    const l = { ...layer, drawAnim: { ...layer.drawAnim!, sequence: 'shape-by-shape' as const, overrides: { [ids[1]]: { draw: 0.5, fill: 0.25 } } } };
    const { items } = drawSchedule(doc, l as never);
    expect(items[0].drawEnd).toBeCloseTo(0.5);
    expect(items[0].fillEnd).toBeCloseTo(0.75);
    expect(items[1].drawStart).toBeCloseTo(0.75);
  });

  it('renders frames: nothing, partial line, line + partial colour, final', () => {
    const { doc, layer } = docWithSquares();
    const l = layer as never;
    const at = (t: number) => drawLayerMarkup(doc, l, t, objectMarkup);
    expect(at(-1)).toBe('');
    expect(at(0.5)).toMatch(/stroke-dasharray="0\.5/);
    expect(at(2.5)).toMatch(/clip-path="url\(#wipe-/);
    const end = at(10);
    expect(end).not.toMatch(/dasharray|clip-path/);
    expect((end.match(/fill="#ff0000"/g) ?? []).length).toBe(2);
    expect(frameOf({ objectId: 'x', pickStart: 3, drawStart: 1, drawEnd: 2, fillStart: 3, fillEnd: 3 }, 3)).toEqual({ draw: 1, fill: 1 });
  });

  it('visits the palette before painting each shape with brush strokes', () => {
    const { doc, layer } = docWithSquares();
    const l = { ...layer, drawAnim: { ...layer.drawAnim!, palette: true, pickDuration: 0.5, fillStyle: 'brush' as const, pencil: true } };
    const { items, total } = drawSchedule(doc, l as never);
    expect(items[0].pickStart).toBeCloseTo(2, 1);
    expect(items[0].fillStart).toBeCloseTo(2.5, 1);
    expect(total).toBeCloseTo(5, 1);
    const at = (t: number) => drawLayerMarkup(doc, l as never, t, objectMarkup);
    expect(at(0.5)).toContain('#ffb627'); // pencil while drawing lines
    const picking = at(2.25);
    expect(picking).toContain('class="palette"');
    expect(picking).toContain('#8b5a2b'); // brush handle
    const painting = at(2.9);
    expect(painting).toMatch(/<mask id="paint-/);
    expect(painting).toContain('#8b5a2b');
    expect(at(20)).not.toContain('class="palette"');
  });
});
