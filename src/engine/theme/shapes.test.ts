import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@/types/document';
import { SHAPE_HOLD, shapeKind } from './shapes';
import type { ProjectDocument } from '@/types/document';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawSchedule } from '../animation/drawAnim';
import { audibleClips } from '../audio/audioMix';
import { DEFAULT_THEME } from './theme';
import { namedShapes, shapeRecapOf } from './fun';

const poly = (n: number, r = 100, rot = 0, rr?: (i: number) => number, steps = 12): Vec2[] => {
  const corners = Array.from({ length: n }, (_, i) => {
    const a = rot + (i / n) * Math.PI * 2;
    const R = rr ? rr(i) : r;
    return { x: 300 + Math.cos(a) * R, y: 300 + Math.sin(a) * R };
  });
  // Many points along each side, like a flattened path.
  const out: Vec2[] = [];
  corners.forEach((c, i) => {
    const d = corners[(i + 1) % n];
    for (let k = 0; k < steps; k++) out.push({ x: c.x + ((d.x - c.x) * k) / steps, y: c.y + ((d.y - c.y) * k) / steps });
  });
  return out;
};
const ellipse = (rx: number, ry: number, rot = 0): Vec2[] =>
  Array.from({ length: 80 }, (_, i) => {
    const a = (i / 80) * Math.PI * 2;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry;
    return { x: 300 + x * Math.cos(rot) - y * Math.sin(rot), y: 300 + x * Math.sin(rot) + y * Math.cos(rot) };
  });
const rect = (w: number, h: number): Vec2[] => {
  const c = [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ];
  const out: Vec2[] = [];
  c.forEach((p, i) => {
    const q = c[(i + 1) % 4];
    for (let k = 0; k < 10; k++) out.push({ x: p.x + ((q.x - p.x) * k) / 10, y: p.y + ((q.y - p.y) * k) / 10 });
  });
  return out;
};

describe('shape finder', () => {
  it('finds simple shapes', () => {
    expect(shapeKind(ellipse(100, 100))).toBe('circle');
    expect(shapeKind(ellipse(160, 80))).toBe('oval');
    expect(shapeKind(ellipse(160, 80, Math.PI / 4))).toBe('oval');
    expect(shapeKind(poly(3))).toBe('triangle');
    expect(shapeKind(rect(200, 200))).toBe('square');
    expect(shapeKind(rect(300, 120))).toBe('rectangle');
    expect(shapeKind(poly(4, 100, Math.PI / 4))).toBe('square');
    expect(shapeKind(poly(5))).toBe('pentagon');
    expect(shapeKind(poly(6))).toBe('hexagon');
    expect(shapeKind(poly(10, 100, -Math.PI / 2, (i) => (i % 2 ? 45 : 100)))).toBe('star');
  });

  it('says nothing for other shapes', () => {
    // A rhombus (no right angles), an L shape, a squiggle.
    expect(shapeKind([...poly(4, 100, 0, (i) => (i % 2 ? 50 : 120))])).toBeNull();
    const L = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 40 },
      { x: 40, y: 40 },
      { x: 40, y: 120 },
      { x: 0, y: 120 },
    ];
    expect(shapeKind(L)).toBeNull();
    // A long bar with round ends, and a window with a round top.
    const stadium: Vec2[] = [];
    for (let i = 0; i <= 20; i++) stadium.push({ x: 400 + Math.cos(-Math.PI / 2 + (i / 20) * Math.PI) * 15, y: 300 + Math.sin(-Math.PI / 2 + (i / 20) * Math.PI) * 15 });
    for (let i = 0; i <= 20; i++) stadium.push({ x: 100 + Math.cos(Math.PI / 2 + (i / 20) * Math.PI) * 15, y: 300 + Math.sin(Math.PI / 2 + (i / 20) * Math.PI) * 15 });
    expect(shapeKind(stadium)).toBeNull();
    const arch: Vec2[] = [{ x: 0, y: 200 }, { x: 0, y: 100 }];
    for (let i = 0; i <= 30; i++) arch.push({ x: 50 - Math.cos((i / 30) * Math.PI) * 50, y: 100 - Math.sin((i / 30) * Math.PI) * 50 });
    arch.push({ x: 100, y: 200 });
    expect(shapeKind(arch)).toBeNull();
    expect(shapeKind(Array.from({ length: 60 }, (_, i) => ({ x: i * 5, y: 300 + Math.sin(i) * 80 + (i % 7) * 9 })))).toBeNull();
  });
});


const style = { fill: { kind: 'solid' as const, color: '#ff0000' }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } };
function doc(on: boolean): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  const opts = { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never;
  for (const [kind, x] of [['rectangle', 100], ['ellipse', 400], ['rectangle', 700]] as const) d = addObject(d, createPathObject(buildShape(kind, 200, 200, opts), lid, style, 'S', false, { x, y: 300 }));
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM } });
  return { ...d, theme: { ...DEFAULT_THEME, shapes: on }, timeline: { ...d.timeline, duration: 90 } };
}
const items = (d: ProjectDocument) => drawSchedule(d, d.layers[d.layerOrder[0]] as never).items;

describe('shapes video', () => {
  it('names the first of each shape and waits', () => {
    expect(items(doc(false)).every((i) => !i.shape)).toBe(true);
    const off = items(doc(false));
    const d = doc(true);
    const on = items(d);
    expect(on.map((i) => i.shape ?? null)).toEqual(['square', 'circle', null]);
    expect(on[1].drawStart - off[1].drawStart).toBeCloseTo(SHAPE_HOLD, 5);
    expect(namedShapes(d).map((n) => n.kind)).toEqual(['square', 'circle']);
    expect(shapeRecapOf(d)!.kinds).toEqual(['square', 'circle']);
    expect(audibleClips(d).filter((c) => c.src === 'sfx:ding')).toHaveLength(2);
  });

  it('follows a new drawing order', () => {
    const d = doc(true);
    expect(namedShapes(d).map((n) => n.kind)).toEqual(['square', 'circle']);
    const l = d.layers[d.layerOrder[0]];
    const [a, b, c] = l.objectIds;
    const turned = updateLayer(d, l.id, { drawAnim: { ...l.drawAnim!, order: [c, b, a], orderPreset: 'custom' } });
    expect(items(turned).map((i) => [i.objectId, i.shape ?? null])).toEqual([[c, 'square'], [b, 'circle'], [a, null]]);
  });
});
