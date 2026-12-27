import { describe, expect, it } from 'vitest';
import { SHINY, SHINY_NAMES, shinyShade } from './shinyTextures';
import { finishOf, finishPaint } from '@/stores/toolStore';
import { gradientMarkup, paintRef, TEXTURE_NAMES } from './paint';

describe('texture and picture fills', () => {
  it('every texture is an SVG pattern with noise filters and the base colour', () => {
    for (const texture of TEXTURE_NAMES) {
      const m = gradientMarkup({ kind: 'texture', texture, color: '#ff0000', scale: 1, strength: 1 }, 'p1');
      expect(m).toMatch(/^<pattern id="p1"/);
      expect(m).toContain('fill="#ff0000"');
      expect(m).toContain('feTurbulence');
    }
    // Glitter adds bright sparkles over the grain.
    const g = gradientMarkup({ kind: 'texture', texture: 'glitter', color: '#3fa9f5', scale: 1, strength: 1 }, 'p4');
    expect((g.match(/<circle/g) ?? []).length).toBeGreaterThan(50);
    expect(g).toContain('fill="#ffffff"');
    // Strength 0 leaves the plain colour.
    expect(gradientMarkup({ kind: 'texture', texture: 'paper', color: '#00ff00', scale: 1, strength: 0 }, 'p2')).not.toContain('feTurbulence');
  });

  it('shiny textures fit the shape box, follow the colour and have light and shade', () => {
    const box = { minX: 10, minY: 20, maxX: 110, maxY: 70 };
    for (const n of SHINY_NAMES) {
      const p = finishPaint(SHINY[n].color, n);
      expect(finishOf(p)).toBe(n);
      const m = gradientMarkup(p, 'p5', box);
      expect(m).toContain('<pattern id="p5" patternUnits="userSpaceOnUse" x="8" y="18" width="104" height="54"');
      expect(m).toContain(SHINY[n].color);
    }
    expect(gradientMarkup(finishPaint('#0000ff', 'glitterfade'), 'p6', box)).toContain('stop-color="#0000ff"');
    const shade = shinyShade('gold');
    expect(shade.some((v) => v > 0.8)).toBe(true);
    expect(shade.some((v) => v < -0.2)).toBe(true);
    expect(shade.every(Number.isFinite)).toBe(true);
  });

  it('a picture covers the shape box, or repeats as tiles', () => {
    const img = { kind: 'image' as const, src: 'data:image/png;base64,AAA', fit: 'cover' as const, scale: 1, averageColor: '#123456' };
    const cover = gradientMarkup(img, 'p3', { minX: 10, minY: 20, maxX: 110, maxY: 70 });
    expect(cover).toContain('x="10" y="20" width="100" height="50"');
    expect(cover).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(gradientMarkup({ ...img, fit: 'contain' }, 'p3', { minX: 0, minY: 0, maxX: 10, maxY: 10 })).toContain('meet');
    expect(gradientMarkup({ ...img, fit: 'tile', scale: 0.5 }, 'p3')).toContain('width="100" height="100"');
    expect(paintRef(img, 'o1', 'fill').value).toBe('url(#ps-fill-o1)');
  });
});
