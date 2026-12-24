import { describe, expect, it } from 'vitest';
import type { Id, ProjectDocument, ShapeMove } from '@/types/document';
import { createDocument, createLayer, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { applyToPoint } from '../math/matrix';
import { buildShape } from '../paths/primitives';
import { objectMarkup } from '../rendering/paint';
import { DEFAULT_THEME } from '../theme/theme';
import { DEFAULT_DRAW_ANIM, drawAnimTotal, drawLayerMarkup, drawSchedule, hasDrawAnim } from './drawAnim';
import { activeMoves, MOVE_LEN, moveMatrix, SHAPE_MOVES } from './shapeMoves';

const fill = (color: string) => ({ fill: { kind: 'solid' as const, color }, stroke: { paint: { kind: 'none' as const }, width: 0, cap: 'round' as const, join: 'round' as const, dash: null } });
const line = { fill: { kind: 'none' as const }, stroke: { paint: { kind: 'solid' as const, color: '#000000' }, width: 6, cap: 'round' as const, join: 'round' as const, dash: null } };

/** Like a traced picture: a colour layer (face, eye on it, box beside) and a lines layer with the face's outline. */
function picture(theme: Record<string, unknown> = {}, anim: Record<string, unknown> = {}) {
  let d: ProjectDocument = createDocument();
  const colours = d.layerOrder[0];
  const lines = createLayer('Lines', 'vector');
  d = { ...d, layers: { ...d.layers, [lines.id]: lines }, layerOrder: [...d.layerOrder, lines.id] };
  const ids: Record<string, Id> = {};
  const add = (name: string, lid: Id, style: typeof line | ReturnType<typeof fill>, x: number, y: number, s: number) => {
    const o = createPathObject(buildShape('rectangle', s, s, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style as never, name, false, { x, y });
    d = addObject(d, o);
    ids[name] = o.id;
  };
  add('face', colours, fill('#ff0000'), 200, 200, 200);
  add('eye', colours, fill('#0000ff'), 250, 250, 40);
  add('box', colours, fill('#00aa00'), 700, 200, 100);
  add('outline', lines.id, line, 200, 200, 200);
  add('boxline', lines.id, line, 700, 200, 100);
  d = updateLayer(d, lines.id, { drawAnim: { ...DEFAULT_DRAW_ANIM, palette: false } });
  d = updateLayer(d, colours, { drawAnim: { ...DEFAULT_DRAW_ANIM, colourOnly: true, startAfter: lines.id, order: [ids.face, ids.eye, ids.box], pickDuration: 0.7, ...anim } });
  d = { ...d, theme: { ...DEFAULT_THEME, ...theme } };
  return { d, ids, colours, lines: lines.id };
}
const items = (d: ProjectDocument, lid: Id) => {
  const l = d.layers[lid];
  return hasDrawAnim(l) ? drawSchedule(d, l).items : [];
};

describe('shape moves', () => {
  it('are off unless picked, and change no times then', () => {
    const { d, colours } = picture();
    expect(items(d, colours).every((i) => !i.move)).toBe(true);
    expect(activeMoves(d, items(d, colours)[0].fillEnd + 0.3)).toEqual([]);
  });

  it("a shape's own choice wins over the choice for all parts", () => {
    const { d, ids, colours } = picture({ partMove: 'jump' });
    const l = d.layers[colours];
    if (!hasDrawAnim(l)) throw new Error('no animation');
    const d2 = updateLayer(d, colours, { drawAnim: { ...l.drawAnim, overrides: { [ids.face]: { move: 'spin' }, [ids.box]: { move: 'none' } } } });
    const move = (id: Id) => items(d2, colours).find((i) => i.objectId === id)!.move;
    expect([move(ids.face), move(ids.eye), move(ids.box)]).toEqual(['spin', 'jump', undefined]);
  });

  it('a mix gives neighbours in the order different moves', () => {
    const { d, colours } = picture({ partMove: 'mix' });
    expect(new Set(items(d, colours).map((i) => i.move)).size).toBe(3);
  });

  it('the next part waits until the move is over, and the end counts the last move', () => {
    for (const anim of [{ palette: false, gap: 0 }, { palette: true }, { sequence: 'shape-by-shape', palette: false }]) {
      const { d, colours } = picture({ partMove: 'pop' }, anim);
      const its = items(d, colours);
      for (let i = 1; i < its.length; i++) expect(its[i].fillStart).toBeGreaterThanOrEqual(its[i - 1].fillEnd + MOVE_LEN - 1e-6);
      expect(drawAnimTotal(d)).toBeCloseTo(its[2].fillEnd + MOVE_LEN, 5);
    }
  });

  it('carries the parts on the shape and its outline, not the neighbours', () => {
    const { d, ids, colours, lines } = picture({ partMove: 'jump' });
    const t = items(d, colours)[0].fillEnd + 0.35;
    const [mv] = activeMoves(d, t);
    expect([...mv.members].sort()).toEqual([ids.face, ids.eye, ids.outline].sort());
    const l = d.layers[lines];
    if (!hasDrawAnim(l)) throw new Error('no animation');
    expect(drawLayerMarkup(d, l, t, objectMarkup, false).match(/data-move/g)).toHaveLength(1);
    expect(drawLayerMarkup(d, l, t + MOVE_LEN, objectMarkup, false)).not.toContain('data-move');
  });

  it('every move starts and ends at rest without a jerk, and does move in between', () => {
    const b = { minX: 100, minY: 100, maxX: 300, maxY: 250 };
    const p = { x: 300, y: 100 };
    const shift = (m: ShapeMove, k: number) => {
      const x = moveMatrix(m, k, b, 1000);
      const q = x ? applyToPoint(x, p) : p;
      return Math.hypot(q.x - p.x, q.y - p.y);
    };
    for (const { value } of SHAPE_MOVES) {
      expect(moveMatrix(value, 0, b, 1000)).toBeNull();
      expect(moveMatrix(value, MOVE_LEN, b, 1000)).toBeNull();
      expect(shift(value, 0.004), value).toBeLessThan(4);
      expect(shift(value, MOVE_LEN - 0.004), value).toBeLessThan(4);
      expect(Math.max(...Array.from({ length: 50 }, (_, i) => shift(value, i / 50))), value).toBeGreaterThan(12);
    }
  });
});
