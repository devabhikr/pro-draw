import { describe, expect, it } from 'vitest';
import type { ProjectDocument } from '@/types/document';
import { documentToSvg } from '../rendering/paint';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { colouringTotal, DEFAULT_DRAW_ANIM, drawAnimTotal } from '../animation/drawAnim';
import { glitterTimes } from './fun';
import { SPRAY_SNAP, sprayLength, sprayMarkup, sprayPlan } from './glitterSpray';
import { DEFAULT_THEME } from './theme';

const style = (color: string) => ({ fill: { kind: 'solid' as const, color }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } });

function doc(theme: Record<string, unknown> = {}, picture = false): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  for (const [x, c] of [[100, '#ff0000'], [400, '#00aa00']] as const) d = addObject(d, createPathObject(buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style(c), 'Sq', false, { x, y: 300 }));
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, ...(picture ? { picture: { src: 'data:image/png;base64,AAAA', x: 50, y: 250, w: 500, h: 200 } } : {}) } });
  return { ...d, theme: { ...DEFAULT_THEME, ...theme }, timeline: { ...d.timeline, duration: 60 } };
}

describe('glitter spray', () => {
  it('is off unless turned on', () => {
    const d = doc();
    expect(sprayPlan(d)).toBeNull();
    expect(sprayLength(d)).toBe(0);
    expect(drawAnimTotal(d)).toBe(colouringTotal(d));
  });

  it('sprays each part after the colouring, then snaps inside', () => {
    const d = doc({ glitterSpray: true });
    const p = sprayPlan(d)!;
    const base = colouringTotal(d);
    expect(p.items).toHaveLength(2);
    expect(p.items[0].at).toBeGreaterThan(base);
    expect(p.items[1].at).toBeGreaterThan(p.items[0].at);
    expect(drawAnimTotal(d)).toBeCloseTo(p.end);
    // Glitter bits fly while spraying (the can shows), and are gone after the snap.
    const mid = sprayMarkup(d, p.items[1].at + 0.3);
    expect((mid.match(/<circle/g) ?? []).length).toBeGreaterThan(80);
    expect(mid).toContain('rotate(');
    const done = sprayMarkup(d, p.snapAt - 0.01);
    expect((done.match(/<circle/g) ?? []).length).toBeGreaterThan((mid.match(/<circle/g) ?? []).length);
    expect(sprayMarkup(d, p.snapAt + SPRAY_SNAP + 0.01)).toBe('');
    expect(sprayMarkup(d, base)).toBe('');
    // After the snap the parts are glitter, under everything else.
    const svg = documentToSvg(d, { time: p.end });
    expect(svg).toContain('-spray');
    expect(svg).not.toContain('glitter-spray');
    expect(glitterTimes(d).some((t) => t > p.snapAt)).toBe(true);
  });
});

describe('colour from picture', () => {
  it('colours each part with its own piece of the picture', () => {
    const d = doc({}, true);
    const svg = documentToSvg(d, { time: drawAnimTotal(d) + 1 });
    expect(svg.match(/<image id="cpic-/g)).toHaveLength(1);
    expect(svg.match(/<use href="#cpic-/g)).toHaveLength(2);
    expect(svg).toContain('data:image/png;base64,AAAA');
    // Before colouring nothing of the picture shows.
    expect(documentToSvg(d, { time: 0 })).not.toContain('<use href="#cpic-');
  });

  it('works with the glitter spray (see-through glitter over the picture)', () => {
    const d = doc({ glitterSpray: true }, true);
    const svg = documentToSvg(d, { time: drawAnimTotal(d) });
    expect(svg).toContain('<use href="#cpic-');
    expect(svg).toMatch(/-spray"[^>]*opacity="0\.7"/);
  });
});
