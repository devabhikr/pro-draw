import { describe, expect, it } from 'vitest';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawSchedule } from '../animation/drawAnim';
import { documentToSvg } from '../rendering/paint';
import { DEFAULT_THEME } from './theme';
import { darker } from './colourLook';

const style = { fill: { kind: 'solid' as const, color: '#3aa62f' }, stroke: { paint: { kind: 'solid' as const, color: '#111111' }, width: 4, cap: 'round' as const, join: 'round' as const, dash: null } };

function doc(colourLook?: 'flat' | 'crayon' | 'marker') {
  let d = createDocument();
  const lid = d.layerOrder[0];
  d = addObject(d, createPathObject(buildShape('rectangle', 300, 200, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style, 'Sq', false, { x: 500, y: 400 }));
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, palette: false } });
  return { ...d, theme: { ...DEFAULT_THEME, colourLook } };
}

const mid = (d: ReturnType<typeof doc>) => {
  const it = drawSchedule(d, d.layers[d.layerOrder[0]] as never).items[0];
  return (it.fillStart + it.fillEnd) / 2;
};

describe('colour look', () => {
  it('is flat unless picked', () => {
    const d = doc();
    expect(documentToSvg(d, { time: 100 })).not.toContain('data-look');
  });

  it('crayon adds paper grain and wax marks, while colouring and when done', () => {
    const d = doc('crayon');
    for (const t of [mid(d), 100]) {
      const svg = documentToSvg(d, { time: t });
      expect(svg).toContain('data-look="crayon"');
      expect(svg).toContain('id="look-grain"');
    }
  });

  it('marker adds darker streaks and edge', () => {
    const d = doc('marker');
    const svg = documentToSvg(d, { time: 100 });
    expect(svg).toContain('data-look="marker"');
    expect(svg).toContain(darker('#3aa62f', 0.22));
  });

  it('darker makes a colour darker', () => {
    expect(darker('#ffffff', 0.5)).toBe('#808080');
  });
});
