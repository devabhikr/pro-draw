import { describe, expect, it } from 'vitest';
import type { ProjectDocument } from '@/types/document';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawAnimTotal } from '../animation/drawAnim';
import { documentToSvg } from '../rendering/paint';
import { DEFAULT_THEME, logoMarkup } from './theme';
import { LOOP_FADE, LOOP_HOLD, loopEnd, loopMix, loopStart } from './loop';

const style = { fill: { kind: 'solid' as const, color: '#ff0000' }, stroke: { paint: { kind: 'solid' as const, color: '#000000' }, width: 4, cap: 'round' as const, join: 'round' as const, dash: null } };
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

function doc(theme: Partial<typeof DEFAULT_THEME>): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  for (let i = 0; i < 3; i++) d = addObject(d, createPathObject(buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style, 'Sq', false, { x: 200 + i * 200, y: 300 }));
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM } });
  return { ...d, theme: { ...DEFAULT_THEME, ...theme }, timeline: { ...d.timeline, duration: 90 } };
}

describe('loop ending', () => {
  it('is off by default', () => {
    expect(loopStart(doc({}))).toBeNull();
    expect(loopEnd(doc({}))).toBe(0);
  });

  it('fades back to the start after the picture is done', () => {
    const d = doc({ loop: true });
    const s = loopStart(d)!;
    expect(s).toBeCloseTo(drawAnimTotal(d) + LOOP_HOLD, 5);
    expect(loopEnd(d)).toBeCloseTo(s + LOOP_FADE, 5);
    expect(loopMix(d, s)).toBe(0);
    expect(loopMix(d, s + LOOP_FADE / 2)).toBeCloseTo(0.5, 5);
    expect(loopMix(d, loopEnd(d))).toBe(1);
    expect(documentToSvg(d, { time: s - 0.1 })).not.toContain('data-loop');
    expect(documentToSvg(d, { time: s + 0.5 })).toContain('data-loop');
  });
});

describe('logo corner', () => {
  it('shows only a real picture, in the chosen corner', () => {
    expect(logoMarkup(doc({}))).toBe('');
    expect(logoMarkup(doc({ logo: { src: 'javascript:alert(1)', corner: 'br' } }))).toBe('');
    const d = doc({ logo: { src: PNG, corner: 'tl', size: 0.2 } });
    const m = logoMarkup(d);
    expect(m).toContain('data-logo');
    const x = Number(/ x="([\d.]+)"/.exec(m)![1]);
    expect(x).toBeLessThan(d.canvas.width / 2);
    const br = logoMarkup(doc({ logo: { src: PNG, corner: 'br' } }));
    expect(Number(/ x="([\d.]+)"/.exec(br)![1])).toBeGreaterThan(d.canvas.width / 2);
    expect(documentToSvg(d)).toContain('data-logo');
  });
});
