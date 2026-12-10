import { describe, expect, it } from 'vitest';
import type { Layer, ProjectDocument } from '@/types/document';
import { createDocument, createLayer, createPathObject } from '@/services/projectService';
import { addLayer, addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { objectMarkup } from '../rendering/paint';
import { DEFAULT_DRAW_ANIM, drawAnimTotal, drawLayerMarkup, drawSchedule, frameOf, insideRings, objectRings, orderByPreset, outlineLength, paintedPath, scribbleFor, scribbleIn } from './drawAnim';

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

  it('colour-only style: lines show from the start, only colouring takes time', () => {
    const { doc: d0, layer } = docWithSquares();
    const doc = { ...d0, style: 'colour-only' as const };
    const { items, total } = drawSchedule(doc, layer as never);
    expect(items.every((i) => i.drawStart === 0 && i.drawEnd === 0)).toBe(true);
    expect(items[0].fillStart).toBeCloseTo(0, 5);
    expect(total).toBeCloseTo(2, 1);
    expect(frameOf(items[1], 0).draw).toBe(1);
    // Shape by shape too.
    const sbs = { ...layer, drawAnim: { ...layer.drawAnim!, sequence: 'shape-by-shape' as const } };
    const r = drawSchedule(doc, sbs as never);
    expect(r.items.every((i) => i.drawStart === 0 && i.drawEnd === 0)).toBe(true);
    expect(r.total).toBeCloseTo(2, 1);
    // Back to draw then colour: the lines take time again.
    expect(drawSchedule({ ...doc, style: 'draw-fill' }, layer as never).total).toBeCloseTo(4, 1);
  });

  it('skips colouring shapes the same colour as the background, unless turned off', () => {
    const { doc: d0, layer, ids } = docWithSquares();
    // Top square (drawn first) is near-white on a white background.
    const doc = { ...d0, canvas: { ...d0.canvas, background: '#ffffff', transparent: false }, objects: { ...d0.objects, [ids[1]]: { ...d0.objects[ids[1]], fill: { kind: 'solid' as const, color: '#fafafa' } } } } as ProjectDocument;
    const { items, total } = drawSchedule(doc, layer as never);
    expect(items[0].fillEnd).toBe(items[0].fillStart);
    expect(items[1].fillEnd - items[1].fillStart).toBeCloseTo(1);
    expect(total).toBeCloseTo(3, 1);
    // Background changed to blue: the white square is coloured again.
    const blue = { ...doc, canvas: { ...doc.canvas, background: '#2050c0' } };
    expect(drawSchedule(blue, layer as never).total).toBeCloseTo(4, 1);
    // Toggle off: animate it anyway.
    const l = { ...layer, drawAnim: { ...layer.drawAnim!, colourBackgroundShapes: true } };
    expect(drawSchedule(doc, l as never).total).toBeCloseTo(4, 1);
    // Colour from picture: the white square uncovers its part of the picture.
    const pic = { ...layer, drawAnim: { ...layer.drawAnim!, picture: { src: 'data:image/png;base64,AA', x: 0, y: 0, w: 10, h: 10 } } };
    expect(drawSchedule(doc, pic as never).total).toBeCloseTo(4, 1);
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

  it('never paints over shapes above that are not coloured yet, and paints like a person', async () => {
    const { buildShape: bs } = await import('../paths/primitives');
    let { doc } = docWithSquares();
    const lid = doc.layerOrder[0];
    // A big shape under a small one that overlaps it.
    const big = createPathObject(bs('ellipse', 400, 300, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style, 'Big', false, { x: 1000, y: 500 });
    const small = createPathObject(bs('ellipse', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, { ...style, fill: { kind: 'solid', color: '#00aa00' } }, 'Small', false, { x: 1000, y: 500 });
    doc = addObject(addObject(doc, big), small);
    doc = updateLayer(doc, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, startAt: 0, order: [big.id, small.id], orderPreset: 'custom', palette: false } });
    const l = doc.layers[lid] as never;
    const { items } = drawSchedule(doc, l);
    const bigItem = items.find((i) => i.objectId === big.id)!;
    const mid = drawLayerMarkup(doc, l, (bigItem.fillStart + bigItem.fillEnd) / 2, objectMarkup);
    expect(mid).toMatch(/<mask id="paint-[^"]*"[^>]*>.*fill="#000"/);
    // Brush path stays within the big shape's bounds (plus the brush width).
    const sc = scribbleFor(doc.objects[big.id]);
    for (const p of sc.pts) {
      expect(p.x).toBeGreaterThan(800 - sc.width);
      expect(p.x).toBeLessThan(1200 + sc.width);
      expect(p.y).toBeGreaterThan(350 - sc.width);
      expect(p.y).toBeLessThan(650 + sc.width);
    }
    // Once the small shape is coloured, it no longer cuts the big one.
    const end = drawLayerMarkup(doc, l, 100, objectMarkup);
    expect(end).not.toContain('<mask');
  });

  it('does not paint the part of a shape hidden under a shape on top', async () => {
    const { buildShape: bs } = await import('../paths/primitives');
    let { doc } = docWithSquares();
    const lid = doc.layerOrder[0];
    const big = createPathObject(bs('rectangle', 400, 300, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style, 'Big', false, { x: 1000, y: 500 });
    const top = createPathObject(bs('rectangle', 200, 300, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, { ...style, fill: { kind: 'solid', color: '#00aa00' } }, 'Top', false, { x: 1100, y: 500 });
    doc = addObject(addObject(doc, big), top);
    const hidden = (p: { x: number; y: number }) => p.x > 1000 + 20 && p.x < 1200 && p.y > 350 && p.y < 650;
    const painted = (sc: ReturnType<typeof scribbleFor>) => sc.pts.filter((_p, i) => i > 0 && !sc.lifts.has(i) && !sc.lifts.has(i + 1));
    const before = scribbleFor(doc.objects[big.id]);
    const after = scribbleIn(doc, doc.objects[big.id]);
    expect(painted(before).filter(hidden).length).toBeGreaterThan(10);
    expect(painted(after).filter(hidden).length).toBe(0);
    // The visible left half still gets painted all over.
    for (const y of [380, 450, 500, 550, 620]) expect(after.pts.some((p) => p.x < 990 && Math.abs(p.y - y) < 30)).toBe(true);
    expect(after.length).toBeLessThan(before.length * 0.75);
  });

  it.each(Array.from({ length: 10 }, (_, i) => i))('keeps the brush inside a "Λ" roof: it never crosses the empty part under it (%i)', (n) => {
    const doc = createDocument();
    const lid = doc.layerOrder[0];
    // The roof from the house picture: a thin upside-down V band.
    const roof = [
      [110, 450],
      [500, 100],
      [890, 450],
      [813, 450],
      [500, 180],
      [187, 450],
    ];
    const anchors = roof.map(([x, y], i) => ({ id: `a${i}`, x, y, hin: null, hout: null, type: 'corner' as const }));
    const o = { ...createPathObject({ anchors, closed: true } as never, lid, style, 'Roof'), id: `roof${n}` };
    const sc = scribbleFor(o);
    const rings = objectRings(o).map((r) => r.pts);
    // Every brush point is inside the roof.
    const out = sc.pts.filter((p) => !insideRings(rings, p));
    expect(out).toEqual([]);
    // Every painted move (not a lift in the air) stays inside the roof all the way.
    const bad: number[][] = [];
    for (let i = 1; i < sc.pts.length; i++) {
      if (sc.lifts.has(i)) continue;
      const a = sc.pts[i - 1];
      const b = sc.pts[i];
      for (const k of [0.25, 0.5, 0.75]) if (!insideRings(rings, { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k })) bad.push([i, Math.round(a.x), Math.round(a.y), Math.round(b.x), Math.round(b.y)]);
    }
    expect(bad).toEqual([]);
    // One lift only: from the edge to the fill strokes (the roof is painted in one go, no jump across).
    expect(sc.lifts.size).toBe(1);
    // The painted part ends at the brush tip.
    expect(paintedPath(sc, 0.5).startsWith('M')).toBe(true);
  });

  it('keeps the brush out of a hole in a shape', () => {
    const doc = createDocument();
    const a = (pts: number[][]) => pts.map(([x, y], i) => ({ id: `h${x}-${y}-${i}`, x, y, hin: null, hout: null, type: 'corner' as const }));
    const geo = { anchors: a([[100, 100], [500, 100], [500, 500], [100, 500]]), closed: true, holes: [a([[200, 200], [400, 200], [400, 400], [200, 400]])] };
    const o = createPathObject(geo as never, doc.layerOrder[0], style, 'Frame');
    const sc = scribbleFor(o);
    const rings = objectRings(o).map((r) => r.pts);
    expect(sc.pts.filter((p) => !insideRings(rings, p))).toEqual([]);
    for (let i = 1; i < sc.pts.length; i++) {
      if (sc.lifts.has(i)) continue;
      const m = { x: (sc.pts[i - 1].x + sc.pts[i].x) / 2, y: (sc.pts[i - 1].y + sc.pts[i].y) / 2 };
      expect(insideRings(rings, m)).toBe(true);
    }
  });

  it('small black parts are filled in with the pen right after their line, not by the brush', () => {
    let doc = createDocument();
    const linesId = doc.layerOrder[0];
    const colours = createLayer('Colours', 'vector');
    doc = addLayer(doc, colours);
    const rect = (lid: string, x: number, y: number, size: number, color: string | null) =>
      createPathObject(buildShape('rectangle', size, size, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, color ? { ...style, fill: { kind: 'solid' as const, color } } : { ...style, fill: { kind: 'none' as const } }, 'R', false, { x, y });
    // Lines: a big outline (face) and a small one (eye) inside it.
    const face = rect(linesId, 500, 500, 600, null);
    const eye = rect(linesId, 400, 400, 80, null);
    // Colours: the face colour and a black pupil in the eye.
    const skin = rect(colours.id, 500, 500, 600, '#f1c29c');
    const pupil = rect(colours.id, 400, 400, 30, '#111111');
    for (const o of [face, eye, skin, pupil]) doc = addObject(doc, o);
    const base = { ...DEFAULT_DRAW_ANIM, pencil: false, startAt: 0, gap: 0, drawSpeed: 400, minDraw: 0, maxDraw: 10, fillDuration: 1 };
    doc = updateLayer(doc, linesId, { drawAnim: { ...base, palette: false, order: [face.id, eye.id] } });
    doc = updateLayer(doc, colours.id, { drawAnim: { ...base, colourOnly: true, startAfter: linesId, fillStyle: 'wipe', order: [skin.id, pupil.id] } });
    const lines = drawSchedule(doc, doc.layers[linesId] as never);
    const cols = drawSchedule(doc, doc.layers[colours.id] as never);
    const eyeEnd = lines.items.find((i) => i.objectId === eye.id)!.drawEnd;
    const ink = cols.items.find((i) => i.objectId === pupil.id)!;
    expect(ink.ink).toBe(true);
    // Filled right after the eye line, inside the line step.
    expect(ink.fillStart).toBeCloseTo(eyeEnd, 5);
    expect(ink.fillEnd).toBeGreaterThan(ink.fillStart);
    expect(ink.fillEnd).toBeLessThanOrEqual(lines.total + 1e-6);
    // The brush only colours the face, after the lines.
    const skinItem = cols.items.find((i) => i.objectId === skin.id)!;
    expect(skinItem.ink).toBeFalsy();
    expect(skinItem.pickStart).toBeGreaterThanOrEqual(lines.total);
    // The pen is shown filling it in.
    const m = drawLayerMarkup(doc, doc.layers[colours.id] as never, (ink.fillStart + ink.fillEnd) / 2, objectMarkup);
    expect(m).toContain('mask id="ink-');
    // Turned off: the black part is coloured by the brush again.
    const off = updateLayer(doc, colours.id, { drawAnim: { ...doc.layers[colours.id].drawAnim!, blackWithLines: false } });
    const p2 = drawSchedule(off, off.layers[colours.id] as never).items.find((i) => i.objectId === pupil.id)!;
    expect(p2.ink).toBeFalsy();
    expect(p2.fillStart).toBeGreaterThanOrEqual(drawSchedule(off, off.layers[linesId] as never).total);
  });

  it('a bigger brush size paints with wider, fewer strokes', () => {
    let doc = createDocument();
    const lid = doc.layerOrder[0];
    const o = createPathObject(buildShape('ellipse', 400, 300, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style, 'Big', false, { x: 1000, y: 500 });
    doc = addObject(doc, o);
    const normal = scribbleIn(doc, doc.objects[o.id]);
    doc = updateLayer(doc, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, brushSize: 3 } });
    const big = scribbleIn(doc, doc.objects[o.id]);
    expect(big.width).toBeGreaterThan(normal.width * 2);
    expect(big.length).toBeLessThan(normal.length);
  });
});
