import { describe, expect, it } from 'vitest';
import type { ProjectDocument } from '@/types/document';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawAnimTotal } from '../animation/drawAnim';
import { documentToSvg } from '../rendering/paint';
import { DEFAULT_THEME } from './theme';
import { nameTraceEnd, nameTraceTime, tracedName } from './nameTrace';

const style = { fill: { kind: 'solid' as const, color: '#ff0000' }, stroke: { paint: { kind: 'solid' as const, color: '#000000' }, width: 4, cap: 'round' as const, join: 'round' as const, dash: null } };

function doc(theme: Partial<typeof DEFAULT_THEME>, name = 'Dinosaur'): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  for (let i = 0; i < 3; i++) d = addObject(d, createPathObject(buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style, 'Sq', false, { x: 200 + i * 200, y: 300 }));
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM } });
  return { ...d, name, theme: { ...DEFAULT_THEME, ...theme }, timeline: { ...d.timeline, duration: 90 } };
}
const dashes = (svg: string) => (svg.match(/stroke="#9a9aa6"/g) ?? []).length;

describe('dashed lines', () => {
  it('are off by default', () => {
    expect(dashes(documentToSvg(doc({}), { time: 0 }))).toBe(0);
  });

  it('show every line dashed at the start, and go away once inked', () => {
    const d = doc({ dashed: true });
    expect(dashes(documentToSvg(d, { time: 0 }))).toBe(3);
    expect(dashes(documentToSvg(d, { time: drawAnimTotal(d) + 1 }))).toBe(0);
  });
});

describe('picture name at the bottom', () => {
  it('is off by default and needs a real name', () => {
    expect(tracedName(doc({}))).toBe('');
    expect(tracedName(doc({ traceName: true }, 'Untitled'))).toBe('');
    expect(tracedName(doc({ traceName: true, pictureName: 'cat' }, 'Untitled'))).toBe('CAT');
  });

  it('is traced after the picture is done', () => {
    const d = doc({ traceName: true });
    const time = nameTraceTime(d)!;
    expect(time.at).toBeGreaterThan(drawAnimTotal(d));
    expect(nameTraceEnd(d)).toBeCloseTo(time.at + time.len, 5);
    expect(documentToSvg(d, { time: time.at - 0.1 })).not.toContain('DINOSAUR');
    expect(documentToSvg(d, { time: time.at + time.len / 2 })).toContain('DINOSAUR');
    expect(documentToSvg(d, { time: nameTraceEnd(d) + 1 })).toContain('DINOSAUR');
  });

  it('waits as dashed letters from the start when dashed lines are on', () => {
    const d = doc({ traceName: true, dashed: true });
    expect(documentToSvg(d, { time: 0 })).toContain('DINOSAUR');
  });
});

describe('trace the picture', () => {
  it('lines can wait as round dots', () => {
    const svg = documentToSvg(doc({ dashed: true, dashKind: 'dot' }), { time: 0 });
    expect((svg.match(/stroke="#9a9aa6"[^>]*stroke-dasharray="0\.01 /g) ?? []).length).toBe(3);
  });

  it('shows the finished picture as a guide from the start to the end, where it was put', () => {
    const d = doc({ guide: true, guideAt: { x: 0.2, y: 0.8 }, guideSize: 0.3 });
    expect(documentToSvg(doc({}), { time: 0 })).not.toContain('guess-card');
    for (const t of [0, drawAnimTotal(d) / 2, drawAnimTotal(d) + 1]) expect(documentToSvg(d, { time: t })).toContain('guess-card');
    const m = /class="guess-card"[\s\S]*?<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)"/.exec(documentToSvg(d, { time: 0 }))!;
    const W = d.canvas.width;
    const H = d.canvas.height;
    expect(Number(m[1]) + Number(m[3]) / 2).toBeCloseTo(0.2 * W, -1);
    expect(Number(m[2])).toBeGreaterThan(H / 2);
    expect(Number(m[3])).toBeGreaterThan(W * 0.28);
  });
});

describe('dot to dot', () => {
  it('numbers the dots 1, 2, 3… and lights them up as the pen reaches them', () => {
    const d = doc({ dashed: true, dashKind: 'dot', dotNumbers: true, dotCount: 12 });
    const at0 = documentToSvg(d, { time: 0 });
    const nums = [...at0.matchAll(/<text[^>]*>(\d+)<\/text>/g)].map((m) => Number(m[1]));
    expect(nums.length).toBeGreaterThanOrEqual(9);
    expect(nums).toEqual(nums.map((_, i) => i + 1));
    expect(documentToSvg(d, { time: drawAnimTotal(d) + 1 })).not.toContain('dot-numbers');
    expect(documentToSvg(doc({ dashed: true }), { time: 0 })).not.toContain('dot-numbers');
  });
});
