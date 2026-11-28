import { describe, expect, it } from 'vitest';
import { bounds, nearestT, pointAt, split, type Cubic } from './bezier/cubic';
import { fitCurve } from './bezier/fit';
import {
  closePath,
  convertAnchor,
  deleteAnchors,
  flattenGeometry,
  geometryBounds,
  insertAnchor,
  makeAnchor,
  openPath,
  segment,
  setHandle,
  simplifyGeometry,
  toSvgPathData,
} from './paths/pathOps';
import { ellipse, rectangle } from './paths/primitives';
import { applyToPoint, fromTransform, invert, multiply } from './math/matrix';
import { applyPatch, diffDocuments } from './history/patch';
import { addObject, removeObjects, updateObject, reorderObjects, duplicateLayer } from './document/mutations';
import { createDocument, createPathObject, parseProject, serializeProject } from '@/services/projectService';
import { scaleTransform, rotateTransform, localPoint } from './selection/transformBox';
import type { PathGeometry } from '@/types/document';

const style = {
  fill: { kind: 'solid' as const, color: '#ff0000' },
  stroke: { paint: { kind: 'solid' as const, color: '#000000' }, width: 2, cap: 'round' as const, join: 'round' as const, dash: null },
};

const close = (a: number, b: number, eps = 1e-6) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('cubic bezier', () => {
  const c: Cubic = [
    { x: 0, y: 0 },
    { x: 0, y: 100 },
    { x: 100, y: 100 },
    { x: 100, y: 0 },
  ];
  it('computes tight bounds including the curve extremum', () => {
    const b = bounds(c);
    close(b.minX, 0);
    close(b.maxX, 100);
    close(b.maxY, 75); // peak of this symmetric arch is 3/4 of control height
  });
  it('split halves reproduce the original curve', () => {
    const [l, r] = split(c, 0.3);
    const p1 = pointAt(c, 0.15);
    const q1 = pointAt(l, 0.5);
    close(p1.x, q1.x);
    close(p1.y, q1.y);
    const p2 = pointAt(c, 0.65);
    const q2 = pointAt(r, 0.5);
    close(p2.x, q2.x);
    close(p2.y, q2.y);
  });
  it('nearestT finds the closest point', () => {
    const r = nearestT(c, { x: 50, y: 200 });
    close(r.t, 0.5, 1e-4);
    close(r.point.y, 75, 1e-3);
  });
});

describe('path operations', () => {
  const tri: PathGeometry = { closed: true, anchors: [makeAnchor(0, 0), makeAnchor(100, 0), makeAnchor(50, 80)] };

  it('generates SVG path data with Z for closed paths', () => {
    expect(toSvgPathData(tri)).toBe('M0 0L100 0L50 80Z');
    const open = { ...tri, closed: false };
    expect(toSvgPathData(open)).toBe('M0 0L100 0L50 80');
  });

  it('inserting an anchor preserves the curve shape', () => {
    const g = ellipse(200, 100);
    const before = pointAt(segment(g, 0), 0.75);
    const { geometry } = insertAnchor(g, 0, 0.5);
    expect(geometry.anchors.length).toBe(5);
    const after = pointAt(segment(geometry, 1), 0.5); // second half, its midpoint = original t 0.75
    close(before.x, after.x, 1e-6);
    close(before.y, after.y, 1e-6);
  });

  it('deleting anchors keeps a path or returns null when too few remain', () => {
    const g = deleteAnchors(tri, new Set([tri.anchors[0].id]));
    expect(g?.anchors.length).toBe(2);
    expect(g?.closed).toBe(false);
    expect(deleteAnchors(tri, new Set([tri.anchors[0].id, tri.anchors[1].id]))).toBeNull();
  });

  it('symmetric handles mirror length and direction; smooth keeps the opposite length', () => {
    const a = makeAnchor(0, 0, { x: -10, y: 0 }, { x: 10, y: 0 }, 'symmetric');
    const s = setHandle(a, 'out', { x: 0, y: 30 });
    expect(s.hin).toEqual({ x: -0, y: -30 });
    const sm = setHandle({ ...a, type: 'smooth' }, 'out', { x: 0, y: 30 });
    close(sm.hin!.y, -10);
    const br = setHandle(a, 'out', { x: 0, y: 30 }, true);
    expect(br.hin).toEqual({ x: -10, y: 0 });
    expect(br.type).toBe('corner');
  });

  it('converts corner → smooth with auto handles and back', () => {
    const sq = rectangle(100, 100);
    const smooth = convertAnchor(sq, sq.anchors[0].id, 'smooth');
    expect(smooth.anchors[0].hin).not.toBeNull();
    expect(smooth.anchors[0].hout).not.toBeNull();
    const corner = convertAnchor(smooth, sq.anchors[0].id, 'corner');
    expect(corner.anchors[0].hin).toBeNull();
  });

  it('opens a closed path at an anchor and closes it again', () => {
    const opened = openPath(tri, tri.anchors[1].id);
    expect(opened.closed).toBe(false);
    expect(opened.anchors.length).toBe(4);
    expect(opened.anchors[0].x).toBe(100);
    expect(opened.anchors[3].x).toBe(100);
    expect(closePath({ ...tri, closed: false }).closed).toBe(true);
  });

  it('simplify reduces nodes while staying close to the original', () => {
    // A wobbly polyline circle with 72 corner anchors.
    const anchors = Array.from({ length: 72 }, (_, i) => {
      const a = (i / 72) * Math.PI * 2;
      return makeAnchor(Math.cos(a) * 100, Math.sin(a) * 100);
    });
    const g: PathGeometry = { anchors, closed: true };
    const s = simplifyGeometry(g, 1.5);
    expect(s.closed).toBe(true);
    expect(s.anchors.length).toBeLessThan(16);
    for (const p of flattenGeometry(s, 1)) close(Math.hypot(p.x, p.y), 100, 3);
  });
});

describe('curve fitting', () => {
  it('fits a sampled sine within tolerance', () => {
    const pts = Array.from({ length: 100 }, (_, i) => ({ x: i * 4, y: Math.sin(i / 10) * 50 }));
    const curves = fitCurve(pts, 1);
    expect(curves.length).toBeGreaterThan(0);
    expect(curves.length).toBeLessThan(12);
    expect(curves[0][0]).toEqual(pts[0]);
    expect(curves[curves.length - 1][3]).toEqual(pts[99]);
  });
});

describe('matrix', () => {
  it('inverts transforms', () => {
    const m = fromTransform({ x: 10, y: -20, rotation: 33, scaleX: 2, scaleY: 0.5 });
    const p = applyToPoint(multiply(m, invert(m)), { x: 7, y: 9 });
    close(p.x, 7);
    close(p.y, 9);
  });
});

describe('transform box', () => {
  it('scaling from a corner keeps the opposite corner fixed, even when rotated', () => {
    const doc = createDocument();
    const o = createPathObject(rectangle(100, 50), doc.layerOrder[0], style, 'Rect', false, { x: 200, y: 200, rotation: 30 });
    const r = geometryBounds(o.geometry);
    const fixedBefore = applyToPoint(fromTransform(o.transform), localPoint(r, 0, 0));
    const t = scaleTransform(o, o.transform, 1, 1, { x: 400, y: 380 }, false, false);
    const fixedAfter = applyToPoint(fromTransform(t), localPoint(r, 0, 0));
    close(fixedBefore.x, fixedAfter.x, 1e-6);
    close(fixedBefore.y, fixedAfter.y, 1e-6);
    // Dragged corner lands on the mouse.
    const dragged = applyToPoint(fromTransform(t), localPoint(r, 1, 1));
    close(dragged.x, 400, 1e-6);
    close(dragged.y, 380, 1e-6);
  });
  it('rotation pivots around the centre', () => {
    const doc = createDocument();
    const o = createPathObject(rectangle(100, 50), doc.layerOrder[0], style, 'Rect', false, { x: 50, y: 50 });
    const t = rotateTransform(o, o.transform, 90);
    close(t.x, 50);
    close(t.y, 50);
    expect(t.rotation).toBe(90);
  });
});

describe('document + history', () => {
  it('createPathObject recentres world geometry around its bounds centre', () => {
    const doc = createDocument();
    const g: PathGeometry = { closed: true, anchors: [makeAnchor(100, 100), makeAnchor(300, 100), makeAnchor(300, 200)] };
    const o = createPathObject(g, doc.layerOrder[0], style);
    expect(o.transform.x).toBe(200);
    expect(o.transform.y).toBe(150);
    expect(o.geometry.anchors[0]).toMatchObject({ x: -100, y: -50 });
  });

  it('patches store only changed entities and undo/redo round-trips', () => {
    const d0 = createDocument();
    const lid = d0.layerOrder[0];
    const a = createPathObject(rectangle(10, 10), lid, style, 'A', false);
    const b = createPathObject(rectangle(10, 10), lid, style, 'B', false);
    const d1 = addObject(addObject(d0, a), b);
    const d2 = updateObject(d1, a.id, (o) => ({ ...o, fill: { kind: 'solid', color: '#00ff00' } }));
    const patch = diffDocuments(d1, d2, 'Fill')!;
    expect(Object.keys(patch.objects)).toEqual([a.id]); // B untouched → not stored
    expect(Object.keys(patch.layers)).toEqual([]);
    const undone = applyPatch(d2, patch, 0);
    expect(undone.objects[a.id].fill).toEqual(style.fill);
    expect(undone.objects[b.id]).toBe(b);
    const redone = applyPatch(undone, patch, 1);
    expect(redone.objects[a.id].fill).toEqual({ kind: 'solid', color: '#00ff00' });

    const d3 = removeObjects(d2, [b.id]);
    const p2 = diffDocuments(d2, d3, 'Delete')!;
    const restored = applyPatch(d3, p2, 0);
    expect(restored.objects[b.id]).toBe(b);
    expect(restored.layers[lid].objectIds).toEqual([a.id, b.id]);
  });

  it('reorders and duplicates layers with independent objects', () => {
    const d0 = createDocument();
    const lid = d0.layerOrder[0];
    const a = createPathObject(rectangle(10, 10), lid, style, 'A', false);
    const b = createPathObject(rectangle(10, 10), lid, style, 'B', false);
    let d = addObject(addObject(d0, a), b);
    d = reorderObjects(d, [a.id], 'front');
    expect(d.layers[lid].objectIds).toEqual([b.id, a.id]);
    const r = duplicateLayer(d, lid);
    expect(r.doc.layerOrder.length).toBe(2);
    const copyIds = r.doc.layers[r.layerId].objectIds;
    expect(copyIds.length).toBe(2);
    expect(copyIds).not.toContain(a.id);
    expect(r.doc.objects[copyIds[0]].layerId).toBe(r.layerId);
  });

  it('serializes and validates projects', () => {
    const d0 = createDocument('Test');
    const a = createPathObject(ellipse(40, 40), d0.layerOrder[0], style, 'Eye', false);
    const d = addObject(d0, a);
    const back = parseProject(serializeProject(d));
    expect(back.objects[a.id].geometry.anchors.length).toBe(4);
    expect(() => parseProject('{"format":"other"}')).toThrow();
    expect(() => parseProject('not json')).toThrow();
  });
});
