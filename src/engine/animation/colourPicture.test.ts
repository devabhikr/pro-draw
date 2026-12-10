import { describe, expect, it } from 'vitest';
import type { ProjectDocument } from '@/types/document';
import { documentToSvg } from '../rendering/paint';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawAnimTotal } from '../animation/drawAnim';
import { DEFAULT_THEME } from '../theme/theme';

const style = (color: string) => ({ fill: { kind: 'solid' as const, color }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } });

function doc(theme: Record<string, unknown> = {}, picture = false): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  for (const [x, c] of [[100, '#ff0000'], [400, '#00aa00']] as const) d = addObject(d, createPathObject(buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style(c), 'Sq', false, { x, y: 300 }));
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, ...(picture ? { picture: { src: 'data:image/png;base64,AAAA', x: 50, y: 250, w: 500, h: 200 } } : {}) } });
  return { ...d, theme: { ...DEFAULT_THEME, ...theme }, timeline: { ...d.timeline, duration: 60 } };
}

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
});
