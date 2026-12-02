import { describe, expect, it } from 'vitest';
import { aiDrawingToProject, isAiDrawing, parseLooseJson, parsePathData, toHex } from './aiDrawing';
import { AI_EXAMPLE, aiPrompt } from './aiPrompt';
import { validateProject } from './projectService';
import { drawAnimTotal } from '@/engine/animation/drawAnim';
import { worldBounds } from '@/engine/selection/geometry';

describe('AI drawing import', () => {
  it('turns the example into a Steps project that plays lines then colours', () => {
    const doc = validateProject(aiDrawingToProject(AI_EXAMPLE));
    expect(doc.layerOrder).toHaveLength(2);
    const [colours, lines] = doc.layerOrder.map((id) => doc.layers[id]);
    expect(lines.steps).toBe('lines');
    expect(colours.steps).toBe('colours');
    expect(lines.objectIds.map((id) => doc.objects[id].name)).toEqual(['apple', 'stem', 'leaf', 'shine']);
    expect(colours.drawAnim!.order.map((id) => doc.objects[id].name)).toEqual(['apple', 'leaf']);
    expect(colours.drawAnim!.startAfter).toBe(lines.id);
    expect(doc.objects[colours.objectIds[0]].fill).toEqual({ kind: 'solid', color: '#e53935' });
    expect(doc.objects[lines.objectIds[1]].geometry.closed).toBe(false);
    expect(doc.objects[lines.objectIds[0]].geometry.closed).toBe(true);
    // The apple outline: 4 curves → 4 anchors (the end point joins the start).
    expect(doc.objects[lines.objectIds[0]].geometry.anchors).toHaveLength(4);
    const total = drawAnimTotal(doc);
    expect(total).toBeGreaterThan(3);
    expect(doc.timeline.duration).toBeGreaterThanOrEqual(total);
  });

  it('reads a typical chat answer with words, fences, comments, trailing commas and curly quotes', () => {
    const text = `Sure! Here is your drawing:\n\`\`\`json\n{ “prodraw”: “ai-drawing”, // the type\n "lines": [ {"d": "M100 100 L300 300",}, ],\n "colours": [ {"color": "Sky Blue", "d": "M100 100 L300 100 L300 300 Z"}, ], }\n\`\`\`\nHave fun!`;
    const notes: string[] = [];
    const data = parseLooseJson(text, notes);
    expect(isAiDrawing(data)).toBe(true);
    const doc = aiDrawingToProject(data, notes);
    expect(Object.keys(doc.objects)).toHaveLength(2);
    expect(notes.join(' | ')).toMatch(/curly quotes/);
    expect(notes.join(' | ')).toMatch(/commas/);
  });

  it('keeps the finished parts of an answer that was cut off', () => {
    const text = '{"lines": [{"d": "M0 0 L100 100"}, {"d": "M100 0 L0 100"}, {"d": "M50 0 C 60';
    const notes: string[] = [];
    const doc = aiDrawingToProject(parseLooseJson(text, notes), notes);
    expect(Object.keys(doc.objects)).toHaveLength(2);
    expect(notes.join(' ')).toMatch(/cut off/);
  });

  it('fits a picture drawn off the page or on a tiny grid', () => {
    const notes: string[] = [];
    const doc = aiDrawingToProject({ lines: [{ d: 'M0 0 L100 0 L100 100 Z' }] }, notes);
    const o = Object.values(doc.objects)[0];
    const b = worldBounds(o);
    expect(b.maxY - b.minY).toBeGreaterThan(800);
    expect(b.minX).toBeGreaterThan(0);
    expect(b.maxX).toBeLessThan(1920);
    expect(notes.join(' ')).toMatch(/bigger/);
  });

  it('accepts circles, rects, points, colour names and skips broken shapes', () => {
    const notes: string[] = [];
    const doc = aiDrawingToProject(
      {
        width: '1000', height: 1000,
        lines: [{ circle: [500, 500, 300] }, { rect: { x: 300, y: 300, w: 400, h: 400 } }, { points: [[200, 200], [800, 800]] }, { d: 'X 1 2' }, { name: 'nothing' }],
        colors: [{ circle: { cx: 500, cy: 500, r: 300 }, colour: 'pink' }, { ellipse: [500, 500, 100, 50] }],
      },
      notes,
    );
    expect(doc.canvas.width).toBe(1000);
    const lines = doc.layers[doc.layerOrder[1]];
    const colours = doc.layers[doc.layerOrder[0]];
    expect(lines.objectIds).toHaveLength(3);
    expect(colours.objectIds).toHaveLength(2);
    expect(doc.objects[colours.objectIds[0]].fill).toEqual({ kind: 'solid', color: '#f48fb1' });
    expect(notes.filter((x) => x.startsWith('skipped'))).toHaveLength(2);
    expect(notes.join(' ')).toMatch(/bright colour was picked/);
  });

  it('splits a line with several pen strokes, and gives a colour with two rings holes', () => {
    const doc = aiDrawingToProject({
      lines: [{ name: 'eyes', d: 'M800 400 L820 400 M1100 400 L1120 400' }],
      colours: [{ color: '#000', d: 'M700 300 H1200 V700 H700 Z M800 400 H900 V500 H800 Z' }],
    });
    const lines = doc.layers[doc.layerOrder[1]];
    expect(lines.objectIds.map((id) => doc.objects[id].name)).toEqual(['eyes 1', 'eyes 2']);
    const c = doc.objects[doc.layers[doc.layerOrder[0]].objectIds[0]];
    expect(c.geometry.holes).toHaveLength(1);
    expect(c.fillRule).toBe('evenodd');
  });
});

describe('SVG path data', () => {
  it('reads relative commands, H/V, S, Q/T and arcs', () => {
    const [s] = parsePathData('m10 10 h100 v100 h-100 z');
    expect(s.closed).toBe(true);
    expect(s.anchors.map((a) => [a.x, a.y])).toEqual([[10, 10], [110, 10], [110, 110], [10, 110]]);
    const [q] = parsePathData('M0 0 Q50 -50 100 0 T200 0');
    expect(q.anchors).toHaveLength(3);
    expect(q.anchors[0].hout!.y).toBeLessThan(0);
    expect(q.anchors[2].hin!.y).toBeGreaterThan(0);
    const [arc] = parsePathData('M0 0 A50 50 0 1 1 100 0 A50 50 0 1 1 0 0 Z');
    // A full circle from two half arcs: every point is 50 from the centre (50, 0).
    for (const a of arc.anchors) expect(Math.hypot(a.x - 50, a.y)).toBeCloseTo(50, 3);
    expect(arc.closed).toBe(true);
    const [sm] = parsePathData('M0 0 C0 50 50 50 50 0 S100 -50 100 0');
    expect(sm.anchors[1].hout).toEqual({ x: 0, y: -50 });
    expect(parsePathData('M10,20L30-40')[0].anchors[1]).toMatchObject({ x: 30, y: -40 });
    expect(parsePathData('M0 0a10 10 0 0110 10')[0].anchors.at(-1)).toMatchObject({ x: 10, y: 10 });
  });

  it('reads colour names and short hex', () => {
    expect(toHex('#abc')).toBe('#aabbcc');
    expect(toHex('Light Blue')).toBe('#90caf9');
    expect(toHex('rgb(255, 0, 10)')).toBe('#ff000a');
    expect(toHex('nope')).toBeNull();
  });
});

describe('AI prompt', () => {
  it('names the subject and its example is a valid AI drawing', () => {
    const p = aiPrompt('a happy dog', { width: 1080, height: 1920 });
    expect(p).toContain('Draw: a happy dog');
    expect(p).toContain('"width": 1080');
    const example = p.slice(p.indexOf('EXAMPLE'));
    const data = parseLooseJson(example);
    expect(isAiDrawing(data)).toBe(true);
    expect(() => aiDrawingToProject(data)).not.toThrow();
  });
});
