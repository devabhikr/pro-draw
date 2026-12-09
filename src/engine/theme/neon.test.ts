import { describe, expect, it } from 'vitest';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawSchedule, NEON_FLASH } from '../animation/drawAnim';
import { documentToSvg } from '../rendering/paint';
import { boardColour, DEFAULT_THEME, inkColour, NEON_NIGHT, themeBackMarkup } from './theme';

const style = { fill: { kind: 'solid' as const, color: '#ff0000' }, stroke: { paint: { kind: 'solid' as const, color: '#111111' }, width: 4, cap: 'round' as const, join: 'round' as const, dash: null } };

function doc(neon: boolean) {
  let d = createDocument();
  const lid = d.layerOrder[0];
  d = addObject(d, createPathObject(buildShape('rectangle', 200, 200, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style, 'Sq', false, { x: 500, y: 400 }));
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, palette: false } });
  return { ...d, theme: { ...DEFAULT_THEME, neon, neonLine: '#ff4fd8' } };
}

describe('neon', () => {
  it('is off unless turned on', () => {
    const d = doc(false);
    expect(boardColour(d)).toBeNull();
    expect(inkColour(d, '#000000')).toBe('#000000');
    expect(documentToSvg(d)).not.toContain('neon-glow');
  });

  it('dark board, dark lines in the neon colour, everything glows', () => {
    const d = doc(true);
    expect(boardColour(d)).toBe(NEON_NIGHT);
    expect(themeBackMarkup(d)).toContain('th-night');
    expect(inkColour(d, '#111111')).toBe('#ff4fd8');
    expect(inkColour(d, '#ffca3a')).toBe('#ffca3a');
    const svg = documentToSvg(d);
    expect(svg).toContain('filter="url(#neon-glow)"');
    expect(svg).toContain('#ff4fd8');
  });

  it('a part lights up for a moment when it is done', () => {
    const d = doc(true);
    const it0 = drawSchedule(d, d.layers[d.layerOrder[0]] as never).items[0];
    const whites = (t: number) => (documentToSvg(d, { time: t, themeBack: false }).match(/fill="#ffffff"/g) ?? []).length;
    expect(whites(it0.fillEnd + NEON_FLASH * 0.3)).toBe(whites(it0.fillEnd + NEON_FLASH + 0.5) + 1);
  });
});

describe('neon background', () => {
  it('can be plain black, dark blue, purple, or the normal board', () => {
    const d = doc(true);
    expect(boardColour({ ...d, theme: { ...d.theme, neonBoard: 'black' } })).toBe('#050507');
    expect(themeBackMarkup({ ...d, theme: { ...d.theme, neonBoard: 'blue' } })).toContain('#071a3a');
    const onBoard = { ...d, theme: { ...d.theme, neonBoard: 'board' as const, board: 'chalkboard' as const } };
    expect(boardColour(onBoard)).toBe('#29463b');
    expect(documentToSvg(onBoard)).toContain('neon-glow');
  });
});
