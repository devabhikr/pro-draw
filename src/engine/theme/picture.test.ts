import { describe, expect, it } from 'vitest';
import type { ProjectDocument } from '@/types/document';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawSchedule, picturePause } from '../animation/drawAnim';
import { audibleClips } from '../audio/audioMix';
import { storySteps } from '../story/story';
import { templateLines } from '../story/templates';
import { DEFAULT_THEME } from './theme';
import { pictureAnswer, pictureGameMarkup, picturePauseLen } from './picture';

const style = { fill: { kind: 'solid' as const, color: '#ff0000' }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } };

function doc(on: boolean, name = 'house'): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  for (let i = 0; i < 5; i++) d = addObject(d, createPathObject(buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style, 'Sq', false, { x: 100 + i * 150, y: 300 }));
  d = updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM } });
  return { ...d, name: 'Untitled', theme: { ...DEFAULT_THEME, guessPicture: on, pictureName: name }, timeline: { ...d.timeline, duration: 90 } };
}
const items = (d: ProjectDocument) => drawSchedule(d, d.layers[d.layerOrder[0]] as never).items;

describe('guess the picture', () => {
  it('is off unless turned on', () => {
    expect(picturePause(doc(false))).toBeNull();
  });

  it('stops after about 60% of the lines, then goes on', () => {
    const off = items(doc(false));
    const d = doc(true);
    const on = items(d);
    const p = picturePause(d)!;
    expect(p.at).toBeCloseTo(off[3].drawStart, 5);
    expect(on[3].drawStart).toBeCloseTo(off[3].drawStart + picturePauseLen(d), 5);
    expect(on[2].drawStart).toBeCloseTo(off[2].drawStart, 5);
    expect(audibleClips(d).some((c) => c.src === 'sfx:tada')).toBe(true);
  });

  it('asks, counts down, then shows the answer', () => {
    const d = doc(true);
    const p = picturePause(d)!;
    expect(pictureGameMarkup(d, p.drawFrom, p.at, p.drawFrom + 1)).toContain('What am I drawing?');
    expect(pictureGameMarkup(d, p.drawFrom, p.at, p.at + 0.5)).toContain('Can you guess?');
    expect(pictureGameMarkup(d, p.drawFrom, p.at, p.at + 3.5)).toContain('a house!');
    expect(pictureGameMarkup(d, p.drawFrom, p.at, p.at + picturePauseLen(d) + 0.1)).toBe('');
    expect(pictureAnswer({ name: 'Untitled', theme: { ...DEFAULT_THEME } })).toBe('');
  });

  it('story does not tell the answer before the pause', () => {
    const d = doc(true);
    const p = picturePause(d)!;
    const lines = templateLines(storySteps(d), d.name, 'en', { pictureAt: p.at, answer: 'house' });
    const ids = items(d).map((i) => i.objectId);
    expect(lines.get(ids[0])).toMatch(/\?/);
    expect(lines.get(ids[0])).not.toMatch(/house/);
    expect(lines.get(ids[3])).toMatch(/a house/);
  });
});
