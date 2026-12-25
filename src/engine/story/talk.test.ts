import { describe, expect, it } from 'vitest';
import type { ProjectDocument, StoryLine } from '@/types/document';
import { createDocument, createPathObject } from '@/services/projectService';
import { applyTalkAnswer, prepareTalk, stopTalking, talkOf } from '@/app/talkCommands';
import { documentStore } from '@/stores/documentStore';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawAnimTotal, drawOrder, drawSchedule, FACE_POP } from '../animation/drawAnim';
import { stickersEnd } from '../theme/stickers';
import { documentToSvg } from '../rendering/paint';
import { DEFAULT_STORY, storySteps } from './story';
import { faceAt, talkCues, talkFace, talkMove } from './talk';
import { talkPictureSvg } from './talkPicture';
import { readTalkAnswer, talkPrompt, talkSteps } from './talkPrompt';

const style = (color: string) => ({ fill: { kind: 'solid' as const, color }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } });

/** A big body with `n` small squares; drawn one by one, or only coloured. */
function doc(n = 2, colourOnly = false): ProjectDocument {
  let d = createDocument();
  const lid = d.layerOrder[0];
  const add = (size: number, x: number, y: number, c: string) => {
    d = addObject(d, createPathObject(buildShape('rectangle', size, size, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), lid, style(c), 'Sq', false, { x, y }));
  };
  add(700, 960, 540, '#e53935');
  for (let i = 0; i < n; i++) add(40, 700 + i * (n > 5 ? 15 : 200), 800, i % 2 ? '#2050d0' : '#ffd54f');
  return updateLayer(d, lid, { drawAnim: { ...DEFAULT_DRAW_ANIM, colourOnly, colourBackgroundShapes: true } });
}
const layerOf = (d: ProjectDocument) => d.layers[d.layerOrder[0]] as never;
const talking = (d: ProjectDocument, lines: Record<string, StoryLine>): ProjectDocument => ({ ...d, story: { ...DEFAULT_STORY, lines, talk: { on: true, what: 'box', nature: 'scared', steps: [] } } });

describe('talking picture: time', () => {
  it('says a line right after its step, the face first, and the next step waits', () => {
    const plain = doc();
    const [a, b] = storySteps(plain).map((s) => s.id);
    const d = talking(plain, { [a]: { text: 'Hello! Where am I?', feel: 'scared' }, [b]: { text: 'Hi', feel: 'happy' } });
    const steps = storySteps(d);
    expect(steps[0].end).toBeCloseTo(storySteps(plain)[0].end, 5);
    expect(steps[0].say!.start).toBeGreaterThan(steps[0].end + FACE_POP);
    expect(faceAt(d)).toBeCloseTo(steps[0].say!.start - FACE_POP, 5);
    expect(steps[1].start).toBeGreaterThan(steps[0].say!.end);
    // Only the first line waits for the face.
    expect(steps[1].say!.start - steps[1].end).toBeLessThan(0.5);
    expect(stickersEnd({ ...d, objects: d.objects })).toBe(0);
    expect(drawAnimTotal(d)).toBeGreaterThan(steps[1].say!.end);
  });

  it('a tickle is said while the part is coloured, and goes on until it is done', () => {
    const plain = doc(2, true);
    const [a, b] = storySteps(plain).map((s) => s.id);
    const d = talking(plain, { [a]: { text: 'Hello', feel: 'happy' }, [b]: { text: 'Hi hi', feel: 'ticklish' } });
    const it2 = drawSchedule(d, layerOf(d)).items.find((i) => i.objectId === b)!;
    expect(it2.say!.start).toBeCloseTo(it2.fillStart, 5);
    const cue = talkCues(d)[1];
    expect(cue.painting).toBe(true);
    expect(cue.until).toBeGreaterThanOrEqual(it2.fillEnd - 1e-6);
  });

  it('the picture moves only while it talks, stands on its foot, and the mouth follows the voice', () => {
    const plain = doc();
    const [a] = storySteps(plain).map((s) => s.id);
    const env = Array.from({ length: 60 }, (_, i) => (i < 20 ? 0 : 1));
    const text = 'Hello there my friends';
    const d = talking(plain, { [a]: { text, feel: 'scared', audio: { src: 'data:x', length: 3, from: 'mic', env } } });
    const { start, end } = talkCues(d)[0];
    expect(end - start).toBeCloseTo(3, 5);
    expect(talkMove(d, start - 0.1)).toBeNull();
    const m = talkMove(d, start + 1.5)!.matrix;
    // The foot (bottom middle: 960, 890) shakes a little, but stays on the ground.
    expect(m[1] * 960 + m[3] * 890 + m[5]).toBeCloseTo(890, 3);
    expect(m[3]).toBeLessThan(1);
    expect(talkFace(d, start + 0.4).mouth).toBe(0);
    expect(talkFace(d, start + 2).mouth).toBeGreaterThan(0.5);
    expect(talkFace(d, end + 0.05).feel).toBeNull();
  });
});

describe('talking picture: the AI story', () => {
  it('joins many small parts into a few steps', () => {
    const d = doc(30, true);
    const steps = talkSteps(d);
    expect(steps.length).toBeLessThanOrEqual(12);
    expect(steps.flatMap((s) => s.ids)).toEqual(storySteps(d).map((s) => s.id));
  });

  it('writes every step into the prompt and numbers them on the picture', () => {
    const d = doc(3);
    const steps = talkSteps(d);
    const p = talkPrompt(d, { what: 'robot', nature: 'grumpy', steps }, 'hi');
    expect(p).toContain('robot');
    expect(p).toContain('Devanagari');
    expect(p).toContain(`Step ${steps.length}: `);
    const { svg } = talkPictureSvg(d, steps);
    for (let i = 1; i <= steps.length; i++) expect(svg).toContain(`fill="#fff">${i}</text>`);
  });

  it('reads tidy and messy answers', () => {
    const a = readTalkAnswer('```\nEYES: 38,40 and 58,40\nEYE SIZE: 12\nMOUTH: 48,55\nMOUTH SIZE: 20\nORDER: 1, 3, 2\n1 | body | scared | Where am I?\n3 | wheel | happy | Yay!\n```', 3);
    expect(a.eyes).toEqual([{ x: 0.38, y: 0.4 }, { x: 0.58, y: 0.4 }]);
    expect(a.eyeSize).toBeCloseTo(0.12);
    expect(a.order).toEqual([1, 3, 2]);
    expect(a.lines).toEqual([
      { step: 1, name: 'body', feel: 'scared', text: 'Where am I?' },
      { step: 3, name: 'wheel', feel: 'happy', text: 'Yay!' },
    ]);
    const b = readTalkAnswer('Sure! Here it is:\n**EYES:** (58%, 40%) and (38%, 40%)\n- **MOUTH:** 48, 55\n| Step | Name | Feeling | Line |\n|---|---|---|---|\n| १ | गाड़ी | डरा हुआ | "मैं कहाँ हूँ?" |\n| Step 2 | wheel | Laughing | ही ही! |\n3 | angry | No!\n9 | x | happy | not a step', 3);
    expect(b.eyes![0].x).toBeCloseTo(0.38);
    expect(b.lines.map((l) => [l.step, l.feel, l.text])).toEqual([
      [1, 'scared', 'मैं कहाँ हूँ?'],
      [2, 'ticklish', 'ही ही!'],
      [3, 'angry', 'No!'],
    ]);
    expect(() => readTalkAnswer('Sorry, I cannot see the picture.', 3)).toThrow(/No talking lines/);
  });

  it('puts face, order and lines on in one undo step; lines stay with their shape; stop brings everything back', () => {
    const d0 = doc(3);
    documentStore.setState({ doc: d0, past: [], future: [] });
    const { steps } = prepareTalk({ what: 'box', nature: 'proud' }, 'en');
    expect(steps).toHaveLength(4);
    // The mouth is put right on the last small square, so that one is taken for the old mouth.
    const s = d0.objects[steps[3].ids[0]].transform;
    const at = { x: s.x / d0.canvas.width, y: s.y / d0.canvas.height };
    const undoBefore = documentStore.getState().past.length;
    applyTalkAnswer({ eyes: [{ x: 0.42, y: 0.4 }, { x: 0.58, y: 0.4 }], mouth: at, eyeSize: 0.1, mouthSize: 0.12, order: [1, 3, 2, 4], lines: [{ step: 1, name: '', feel: 'scared', text: 'One' }, { step: 3, name: '', feel: 'happy', text: 'Three' }] }, { order: true, hideOwn: true });
    let d = documentStore.getState().doc;
    expect(documentStore.getState().past.length).toBe(undoBefore + 1);
    expect(talkOf(d).hidden).toContain(steps[3].ids[0]);
    expect(d.objects[steps[3].ids[0]].visible).toBe(false);
    expect(drawOrder(d, layerOf(d)).slice(0, 3)).toEqual([steps[0], steps[2], steps[1]].map((x) => x.ids[0]));
    expect(d.story!.lines[steps[2].ids[0]].text).toBe('Three');
    expect(Object.values(d.objects).filter((o) => o.sticker)).toHaveLength(3);
    // The face is there from its time on, not before.
    expect(documentToSvg(d, { time: faceAt(d) - 0.1 })).not.toContain('data-sticker');
    expect(documentToSvg(d, { time: faceAt(d) + 1 })).toContain('data-sticker="mouth"');
    expect(d.timeline.duration).toBeGreaterThan(drawAnimTotal(d) + 2);
    stopTalking();
    d = documentStore.getState().doc;
    expect(Object.values(d.objects).some((o) => o.sticker)).toBe(false);
    expect(d.objects[steps[3].ids[0]].visible).toBe(true);
  });
});
