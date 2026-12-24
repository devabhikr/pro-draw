import { describe, expect, it } from 'vitest';
import { createDocument, createLayer, validateProject } from './projectService';
import { DEFAULT_DRAW_ANIM } from '@/engine/animation/drawAnim';

describe('older projects', () => {
  it('make the Colours layer wait for the Lines layer, so pen and brush never run at once', () => {
    const d = createDocument();
    const colours = { ...createLayer('Colours'), drawAnim: { ...DEFAULT_DRAW_ANIM, palette: true, pencil: false, lineWidth: 0, startAt: 20 } };
    const lines = { ...createLayer('Lines'), drawAnim: { ...DEFAULT_DRAW_ANIM, palette: false, pencil: true, lineWidth: 6, startAt: 0.5 } };
    const out = validateProject({ ...d, layers: { [colours.id]: colours, [lines.id]: lines }, layerOrder: [colours.id, lines.id] });
    expect(out.layers[colours.id].drawAnim).toMatchObject({ startAfter: lines.id, colourOnly: true, startAt: 0.3 });
    expect(out.layers[lines.id].drawAnim?.startAfter).toBeFalsy();
  });
});
