/** Geometry generators for the Shape tool. All shapes are centred on the local origin. */
import type { PathGeometry } from '@/types/document';
import { makeAnchor } from './pathOps';

const KAPPA = 0.5522847498;

export type ShapeKind = 'rectangle' | 'ellipse' | 'polygon' | 'star' | 'line';

export interface ShapeOptions {
  sides: number;
  innerRatio: number; // star inner radius / outer radius
  cornerRadius: number;
}

export function rectangle(w: number, h: number, radius = 0): PathGeometry {
  const hw = w / 2;
  const hh = h / 2;
  const r = Math.max(0, Math.min(radius, Math.abs(hw), Math.abs(hh)));
  if (r <= 0) {
    return {
      closed: true,
      anchors: [makeAnchor(-hw, -hh), makeAnchor(hw, -hh), makeAnchor(hw, hh), makeAnchor(-hw, hh)],
    };
  }
  const k = r * KAPPA;
  return {
    closed: true,
    anchors: [
      makeAnchor(-hw + r, -hh, { x: -k, y: 0 }, null, 'corner'),
      makeAnchor(hw - r, -hh, null, { x: k, y: 0 }, 'corner'),
      makeAnchor(hw, -hh + r, { x: 0, y: -k }, null, 'corner'),
      makeAnchor(hw, hh - r, null, { x: 0, y: k }, 'corner'),
      makeAnchor(hw - r, hh, { x: k, y: 0 }, null, 'corner'),
      makeAnchor(-hw + r, hh, null, { x: -k, y: 0 }, 'corner'),
      makeAnchor(-hw, hh - r, { x: 0, y: k }, null, 'corner'),
      makeAnchor(-hw, -hh + r, null, { x: 0, y: -k }, 'corner'),
    ],
  };
}

export function ellipse(w: number, h: number): PathGeometry {
  const rx = w / 2;
  const ry = h / 2;
  const kx = rx * KAPPA;
  const ky = ry * KAPPA;
  return {
    closed: true,
    anchors: [
      makeAnchor(0, -ry, { x: -kx, y: 0 }, { x: kx, y: 0 }, 'symmetric'),
      makeAnchor(rx, 0, { x: 0, y: -ky }, { x: 0, y: ky }, 'symmetric'),
      makeAnchor(0, ry, { x: kx, y: 0 }, { x: -kx, y: 0 }, 'symmetric'),
      makeAnchor(-rx, 0, { x: 0, y: ky }, { x: 0, y: -ky }, 'symmetric'),
    ],
  };
}

export function polygon(w: number, h: number, sides: number): PathGeometry {
  const n = Math.max(3, Math.round(sides));
  const anchors = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI) / n;
    anchors.push(makeAnchor((Math.cos(a) * w) / 2, (Math.sin(a) * h) / 2));
  }
  return { closed: true, anchors };
}

export function star(w: number, h: number, points: number, innerRatio: number): PathGeometry {
  const n = Math.max(3, Math.round(points));
  const anchors = [];
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const r = i % 2 === 0 ? 1 : innerRatio;
    anchors.push(makeAnchor((Math.cos(a) * w * r) / 2, (Math.sin(a) * h * r) / 2));
  }
  return { closed: true, anchors };
}

/** Line from (-dx/2,-dy/2) to (dx/2,dy/2). */
export function line(dx: number, dy: number): PathGeometry {
  return { closed: false, anchors: [makeAnchor(-dx / 2, -dy / 2), makeAnchor(dx / 2, dy / 2)] };
}

export function buildShape(kind: ShapeKind, w: number, h: number, opts: ShapeOptions): PathGeometry {
  switch (kind) {
    case 'rectangle':
      return rectangle(w, h, opts.cornerRadius);
    case 'ellipse':
      return ellipse(w, h);
    case 'polygon':
      return polygon(w, h, opts.sides);
    case 'star':
      return star(w, h, opts.sides, opts.innerRatio);
    case 'line':
      return line(w, h);
  }
}
