import { describe, expect, it } from 'vitest';
import type { ProjectDocument, StoryLine } from '@/types/document';
import { createDocument, createPathObject } from '@/services/projectService';
import { addAnswer, applyTalkAnswer, jokeOn, penOn, prepareTalk, setJoke, setPen, stopTalking, talkOf } from '@/app/talkCommands';
import { documentStore } from '@/stores/documentStore';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawAnimTotal, drawOrder, drawSchedule, FACE_POP } from '../animation/drawAnim';
import { stickersEnd } from '../theme/stickers';
import { documentToSvg } from '../rendering/paint';
import { DEFAULT_STORY, jokeKey, PEN_START, penKey, shapeSteps, storySteps, voiceKey, voiceReady, voiceTag } from './story';
import { friendAt, friendTurns } from './friend';
import { faceAt, talkCues, talkFace, talkMove } from './talk';
import { talkPictureSvg } from './talkPicture';
import { planJoke, readTalkAnswer, TALK_MOVES, talkPrompt, talkSteps } from './talkPrompt';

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
    const d = talking(plain, { [a]: { text, feel: 'scared', move: 'shiver', audio: { src: 'data:x', length: 3, from: 'mic', env } } });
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

describe('talking picture: moves and the wrong-colour joke', () => {
  it('every move starts and ends at rest and keeps the picture on the page', () => {
    const plain = doc();
    const [a] = storySteps(plain).map((s) => s.id);
    for (const { value: move } of TALK_MOVES) {
      const d = talking(plain, { [a]: { text: 'Hello there my dear little friends', feel: 'happy', move } });
      const { start, end } = talkCues(d)[0];
      expect(talkMove(d, start)).toBeNull();
      expect(talkMove(d, end)).toBeNull();
      const near = talkMove(d, end - 0.01)!.matrix;
      expect(Math.abs(near[0] - 1) + Math.abs(near[1]) + Math.abs(near[2]) + Math.abs(near[3] - 1), move).toBeLessThan(0.03);
      for (let t = start + 0.02; t < end; t += 0.05) {
        const m = talkMove(d, t)!.matrix;
        // The big square: 700 wide around (960, 540).
        for (const [x, y] of [[610, 190], [1310, 190], [610, 890], [1310, 890]]) {
          const q = { x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] };
          expect(q.x > 0 && q.x < d.canvas.width && q.y > 0 && q.y < d.canvas.height, `${move} at ${(t - start).toFixed(2)}: ${q.x.toFixed()},${q.y.toFixed()}`).toBe(true);
        }
      }
    }
  });

  it('with no move chosen, lines with the same feeling move in different ways', () => {
    const plain = doc();
    const lines = Object.fromEntries(storySteps(plain).map((s) => [s.id, { text: 'Hello there', feel: 'happy' as const }]));
    expect(new Set(talkCues(talking(plain, lines)).map((c) => c.move)).size).toBe(3);
  });

  it('a part gets a wrong colour, the picture says no, then the right colour comes', () => {
    const plain = doc(2, true);
    const [a, b] = storySteps(plain).map((s) => s.id);
    const base = talking(plain, { [a]: { text: 'Hello', feel: 'happy' } });
    const joke = { [jokeKey(b)]: { text: 'No! Not red!', feel: 'angry' as const } };
    const on = (id: string, lines: Record<string, StoryLine>): ProjectDocument => ({ ...base, story: { ...base.story!, lines: { ...base.story!.lines, ...lines }, talk: { ...base.story!.talk!, joke: { id, colour: '#e53935' } } } });
    const d = on(b, joke);
    const it2 = drawSchedule(d, layerOf(d)).items.find((i) => i.objectId === b)!;
    const without = drawSchedule(base, layerOf(base)).items.find((i) => i.objectId === b)!;
    expect(it2.jokeSay!.start).toBeGreaterThan(it2.pickStart);
    expect(it2.fillStart).toBeGreaterThan(it2.jokeSay!.end);
    expect(it2.fillStart - it2.pickStart).toBeCloseTo(without.fillStart - without.pickStart + it2.silly!, 5);
    const cue = talkCues(d).find((c) => c.id === jokeKey(b))!;
    expect(cue.painting).toBe(false);
    expect(documentToSvg(d, { time: it2.jokeSay!.start })).toContain(`silly-${b}`);
    expect(documentToSvg(d, { time: it2.fillStart })).not.toContain(`silly-${b}`);
    // The joke is no step of the picture; without its line, or before the face is there, there is no joke.
    expect(talkSteps(d).flatMap((s) => s.ids)).toEqual(storySteps(plain).map((s) => s.id));
    expect(drawSchedule(on(b, {}), layerOf(d)).items.some((i) => i.silly)).toBe(false);
    expect(drawSchedule(on(a, { [jokeKey(a)]: { text: 'No!' } }), layerOf(d)).items.some((i) => i.silly)).toBe(false);
  });

  it("takes the AI's joke when its colour is in the box, else a ready-made one", () => {
    const d = doc(2, true);
    const steps = talkSteps(d);
    const last = steps.length;
    const id = steps[last - 1].ids[0];
    expect(planJoke(d, steps, 'en', { step: last, colour: 'Red', text: 'I am not red!' })).toEqual({ id, colour: '#e53935', text: 'I am not red!' });
    const own = planJoke(d, steps, 'hi', { step: last, colour: 'pink', text: 'I am not pink!' })!;
    expect(own.id).toBe(id);
    expect(own.text).toMatch(/रंग नहीं चाहिए/);
    expect(planJoke(doc(0), talkSteps(doc(0)), 'en')).toBeNull();
  });

  it('turns the joke on and off', () => {
    const plain = doc();
    documentStore.setState({ doc: talking(plain, { [storySteps(plain)[0].id]: { text: 'Hi', feel: 'happy' } }), past: [], future: [] });
    expect(setJoke(true)).toBe(true);
    expect(jokeOn(documentStore.getState().doc)).toBe(true);
    expect(setJoke(false)).toBe(true);
    expect(Object.keys(documentStore.getState().doc.story!.lines)).toHaveLength(1);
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
    const c = readTalkAnswer('1 | body | scared | Surprise | Where am I?\n2 | wheel | happy | big wheels | wow\nWRONG COLOUR: 3 | green | "I am not green!"', 3);
    expect(c.lines).toEqual([
      { step: 1, name: 'body', feel: 'scared', move: 'surprise', text: 'Where am I?' },
      { step: 2, name: 'wheel', feel: 'happy', text: 'big wheels wow' },
    ]);
    expect(c.joke).toEqual({ step: 3, colour: 'green', text: 'I am not green!' });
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

describe('talking picture: the pen talks back', () => {
  const pen = (text: string): StoryLine => ({ text, by: 'pen' });

  it('says hello before the first line, and answers right after the picture; everything waits', () => {
    const plain = doc();
    const [a, b] = storySteps(plain).map((s) => s.id);
    const lines = { [a]: { text: 'Where am I?', feel: 'scared' as const }, [b]: { text: 'Hi', feel: 'happy' as const } };
    const d = talking(plain, { ...lines, [PEN_START]: pen('Let us draw a box!'), [penKey(a)]: pen('I am here!') });
    const quiet = shapeSteps(storySteps(talking(plain, lines)));
    const steps = storySteps(d);
    expect(steps.map((s) => s.id).slice(0, 4)).toEqual([PEN_START, a, penKey(a), b]);
    const [hello, first, reply, second] = steps;
    expect(first.start).toBeGreaterThan(hello.say!.end);
    expect(reply.say!.start).toBeGreaterThan(first.say!.end);
    expect(second.start).toBeGreaterThan(reply.say!.end);
    expect(second.end - second.start).toBeCloseTo(quiet[1].end - quiet[1].start, 5);
    // The picture stands still and listens, and does not take the words for its own.
    expect(talkCues(d).map((c) => c.id)).toEqual([a, b]);
    const mid = (reply.say!.start + reply.say!.end) / 2;
    expect(talkMove(d, mid)).toBeNull();
    expect(talkFace(d, mid).look.x).toBeGreaterThan(0);
    expect(faceAt(d)).toBeGreaterThan(hello.say!.end);
    expect(documentToSvg(d, { time: mid })).toContain('data-pen-talk="pen"');
    expect(friendAt(d, first.start + 0.1)).toBeNull();
    expect(friendTurns(d).map((x) => x.as)).toEqual(['hello', 'answer', 'show']);
    expect(talkSteps(d).flatMap((s) => s.ids)).toEqual(storySteps(plain).map((s) => s.id));
  });

  it('the brush says sorry while the wrong colour is still on, and answers a tickle when the part is done', () => {
    const plain = doc(2, true);
    const [a, b, c] = storySteps(plain).map((s) => s.id);
    const base = talking(plain, { [a]: { text: 'Hello', feel: 'happy' }, [jokeKey(b)]: { text: 'No! Not red!', feel: 'angry' }, [penKey(jokeKey(b))]: pen('Oh, sorry!'), [c]: { text: 'Hi hi', feel: 'ticklish' }, [penKey(c)]: pen('All done!') });
    const d = { ...base, story: { ...base.story!, talk: { ...base.story!.talk!, joke: { id: b, colour: '#e53935' } } } };
    const at = (id: string) => drawSchedule(d, layerOf(d)).items.find((i) => i.objectId === id)!;
    const sorry = at(b).jokeReply!;
    expect(sorry.start).toBeGreaterThan(at(b).jokeSay!.end);
    expect(at(b).fillStart).toBeGreaterThan(sorry.end);
    const svg = documentToSvg(d, { time: sorry.start + 0.3 });
    expect(svg).toContain(`silly-${b}`);
    expect(svg).toContain('data-pen-talk="brush"');
    expect(at(c).reply!.start).toBeGreaterThanOrEqual(at(c).fillEnd);
    expect(drawAnimTotal(d)).toBeGreaterThan(at(c).reply!.end);
  });

  it('has its own voice, not the cute one', () => {
    const s = { voice: 'st-hi-F4', talk: { on: true, what: '', nature: '', steps: [], cute: true, penVoice: 'st-hi-F2' } };
    expect(voiceTag(s)).toBe('st-hi-F4~cute');
    expect(voiceTag(s, { by: 'pen' })).toBe('st-hi-F2');
    const audio = { src: 'data:x', length: 1, from: 'voice' as const, key: voiceKey('st-hi-F2', 'Hi') };
    expect(voiceReady(s, { text: 'Hi', by: 'pen', audio })).toBe(true);
    expect(voiceReady(s, { text: 'Hi', audio })).toBe(false);
  });

  it('reads what the pen says from the answer, and puts ready-made lines when there is nothing', () => {
    const rows = '1 | body | scared | jump | Where am I?\n2 | dot | happy | hop | Hello!';
    const a = readTalkAnswer(`${rows}\nPEN START: Let us go!\n**PEN:** 1 | I am here!\n| PEN | 2 | Hi hi! |\nPEN WRONG: Oh, sorry!`, 2);
    expect(a.lines).toHaveLength(2);
    expect(a.pen).toEqual({ start: 'Let us go!', wrong: 'Oh, sorry!', answers: [{ step: 1, text: 'I am here!' }, { step: 2, text: 'Hi hi!' }] });

    documentStore.getState().load(doc());
    const { steps } = prepareTalk({ what: 'box', nature: 'scared' }, 'en');
    expect(talkPrompt(documentStore.getState().doc, talkOf(documentStore.getState().doc), 'en')).toContain('PEN START');
    const answer = readTalkAnswer(steps.map((_, i) => `${i + 1} | part | scared | jump | Line ${i + 1}`).join('\n') + '\nPEN: 1 | I am here!', steps.length);
    applyTalkAnswer(answer, { order: true, hideOwn: true, joke: true, pen: true });
    const now = () => documentStore.getState().doc;
    const texts = () => Object.values(now().story!.lines).filter((l) => l.by === 'pen').map((l) => l.text);
    expect(texts()).toContain('I am here!');
    expect(texts()).toContain("Come on, let's draw a box!");
    setPen(false);
    expect(penOn(now())).toBe(false);
    expect(storySteps(now()).some((s) => s.pen)).toBe(false);
    setPen(true);
    expect(texts().length).toBeGreaterThanOrEqual(2);
    setPen(false);
    const id = shapeSteps(storySteps(now()))[0].id;
    addAnswer(id);
    expect(storySteps(now()).filter((s) => s.pen).map((s) => s.id)).toEqual([penKey(id)]);
  });
});
