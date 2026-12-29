import { describe, expect, it } from 'vitest';
import { duckPoints } from '@/services/letters/lettersSound';
import { planFilm } from './film';
import { fitter, strokesOf } from './glyph';
import { besideLines, readOwnPicture, wordAfter, type Idea } from './own';
import { ownPrompt } from './ownPrompt';
import { lineOf } from './path';
import { addPicture, newItem, newVideo, parseVideo, pictureOf, videoJson, voiceFor } from './video';

const ONE = ['M 300 100 L 300 900'];
const idea: Idea = { kind: 'bend', letter: 'क', word: 'कमल', lang: 'hi' };
const answer = (extra: object = {}) =>
  JSON.stringify({
    talk: 'मैं हूँ कमल!',
    parts: [
      { name: 'body', color: '#ff66cc', d: 'M 300 100 L 300 900 L 800 900 L 800 100 Z', details: ['M 400 300 L 700 300'] },
      { name: 'top', color: 'gold', circle: [550, 200, 80] },
    ],
    eyes: [[450, 500, 40], [650, 500, 40]],
    mouth: [550, 640, 120],
    ...extra,
  });
const inside = (d: string) => {
  const [x0, y0, x1, y1] = lineOf(d).box;
  return x0 >= 100 && x1 <= 980 && y0 >= 400 && y1 <= 1500;
};

describe('reading the answer of the AI chat', () => {
  it('bend: every line of the letter flies somewhere, and all of it is on the page', () => {
    const lines = ['M 0 0 L 100 0', 'M 0 0 L 0 100', 'M 50 0 L 50 100', 'M 0 50 L 100 50'];
    const pic = readOwnPicture(answer(), idea, lines);
    expect(pic.parts.flatMap((p) => p.from ?? []).sort()).toEqual([0, 1, 2, 3]);
    expect(pic.parts.every((p) => inside(p.d!))).toBe(true);
    expect(pic.parts.filter((p) => p.fill).map((p) => p.fill)).toEqual(['#ff66cc', '#f9a825']);
    expect(pic.lines).toMatchObject({ talk: 'मैं हूँ कमल!', end: 'क से कमल!' });
  });

  it('stay: the number is drawn once, and the outline only where the number is not', () => {
    const pic = readOwnPicture(answer({ name: 'एक' }), { ...idea, kind: 'stay', letter: '1' }, ONE);
    expect(pic.parts.at(-1)).toEqual({ glyph: 0 });
    expect(pic.parts[0].only).toBe('fill');
    const outline = pic.parts[1];
    expect(outline.fill).toBeUndefined();
    const left = lineOf(pic.glyph![0]).box[0];
    // It starts and ends at the number and does not run along it.
    expect(lineOf(outline.d!).pts.filter((p) => Math.abs(p[0] - left) < 3).length).toBeLessThan(6);
    expect(pic.name).toBe('एक');
  });

  it('steps: every part is drawn in its step, also when the AI forgets the steps or gives odd numbers', () => {
    const steps: Idea = { ...idea, kind: 'steps', letter: '' };
    const parts = [2, 1, 9].map((step, i) => ({ step, color: '#ff66cc', circle: [500, 200 + i * 250, 90] }));
    const pic = readOwnPicture(answer({ parts, steps: [{ name: 'सिर', say: 'पहले सिर।' }, { name: 'पेट' }] }), steps, []);
    expect(pic.steps).toEqual(['सिर', 'पेट', 'कदम 3']);
    expect(pic.parts.map((p) => p.n)).toEqual([2, 1, 3]);
    expect(pic.lines).toMatchObject({ step1: 'पहले सिर।', step2: 'पेट।', talk: 'मैं हूँ कमल!' });
    const none = readOwnPicture(answer(), steps, []);
    expect(none.parts.map((p) => p.n)).toEqual([1, 1, 2]);
    const many = readOwnPicture(answer({ parts: Array.from({ length: 8 }, (_, i) => ({ color: '#ff66cc', circle: [100 + i * 100, 500, 40] })) }), steps, []);
    expect(many.steps).toHaveLength(5);
    expect(many.parts.map((p) => p.n)).toEqual([1, 2, 3, 4, 5, 5, 5, 5]);
    // It opens again from a saved file.
    addPicture(pic);
    const v = { ...newVideo('things'), items: [newItem(pic.id)] };
    expect(parseVideo(videoJson(v)).items).toHaveLength(1);
    expect(ownPrompt(steps, [])).toContain('"steps": 3 to 5 steps');
  });

  it('a line that only crosses the number is drawn whole', () => {
    expect(besideLines('M 200 400 L 400 400 L 400 500 L 200 500 Z', ONE)).toBeNull();
    expect(besideLines('M 600 400 L 700 400 L 700 500 Z', ONE)).toBeNull();
  });

  it('shapes: every part is a copy of the circle, triangle or square', () => {
    const parts = [
      { color: '#ff0000', d: 'M 100 500 L 500 500 L 300 200 Z' },
      { color: '#00ff00', rect: [100, 500, 400, 300] },
      { color: '#0000ff', circle: [300, 650, 50] },
    ];
    const pic = readOwnPicture(answer({ parts }), { ...idea, kind: 'shapes', letter: '' }, []);
    expect(pic.parts.map((p) => p.from)).toEqual([1, 2, 0]);
    // The triangle starts at its tip, like the one on top of the page.
    const [tip] = lineOf(pic.parts[0].d!).pts;
    expect(tip[1]).toBeCloseTo(lineOf(pic.parts[0].d!).box[1]);
  });

  it('forgives chat words, curly quotes, a missing face and more', () => {
    const messy = 'Here it is!\n{ “parts”: [ { “colour”: “red”, “d”: “m100,100 h300 v300 h-300 z” }, ] }';
    const pic = readOwnPicture(messy, idea, ONE);
    expect(pic.eyes).toHaveLength(2);
    expect(pic.mouth).toHaveLength(3);
    expect(pic.word).toBe('कमल');
  });

  it('says what to do when it cannot be read', () => {
    expect(() => readOwnPicture('Sorry, I cannot draw.', idea, ONE)).toThrow('not the full answer');
    expect(() => readOwnPicture(ownPrompt(idea, ONE), idea, ONE)).toThrow('This is the prompt');
    expect(() => readOwnPicture('{"parts":[{"color":"red","d":"abc"}]}', idea, ONE)).toThrow('No picture was found');
  });

  it('plays in a video and travels with the file', () => {
    const pic = readOwnPicture(answer(), idea, ONE);
    addPicture(pic);
    const v = { ...newVideo('swar'), items: [newItem(pic.id)] };
    const film = planFilm(v);
    expect(film.total).toBeGreaterThan(8);
    expect(duckPoints(film).every((p) => Number.isFinite(p[0]))).toBe(true);
    const file = videoJson(v).replaceAll(pic.id, 'own-elsewhere');
    const back = parseVideo(file);
    expect(pictureOf(back.items[0].picture)).toEqual({ ...pic, id: 'own-elsewhere' });
    expect('own' in back).toBe(false);
    // A broken picture in a file is left out instead of stopping the app.
    const broken = JSON.parse(file.replaceAll('own-elsewhere', 'own-broken'));
    broken.own[0].parts = [{ d: 'x' }];
    expect(parseVideo(JSON.stringify(broken)).items).toEqual([]);
  });
});

it('English words get the English voice', () => {
  const pic = readOwnPicture(answer({ talk: 'Hello!' }), { kind: 'bend', letter: 'B', word: 'Ball', lang: 'en' }, ONE);
  addPicture(pic);
  const item = newItem(pic.id);
  const v = { ...newVideo('swar'), items: [item] };
  expect(voiceFor(v, { item, line: 'talk' }).voice).toMatch(/^st-en-/);
  expect(voiceFor(v, { item, line: 'end' }).voice).toBe('st-en-F2');
  expect(wordAfter('B', 'Ball')).toBe(' for Ball');
  expect(wordAfter('3', 'Snake')).toBe(' = Snake');
  expect(wordAfter('क', 'कमल')).toBe(' से कमल');
});

it('the prompt has the idea, and the lines only when the number stays', () => {
  expect(ownPrompt({ ...idea, kind: 'stay', letter: '1' }, ONE)).toContain('M 300 100 L 300 900');
  expect(ownPrompt(idea, ONE)).not.toContain('M 300 100');
  expect(ownPrompt({ ...idea, kind: 'shapes' }, [])).toContain('ONLY from circles');
});

it('finds the lines of a letter in its picture, the Hindi top line last', () => {
  // A "T"-like letter: a thick bar on top and a thick stem.
  const [W, H] = [200, 200];
  const mask = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((y > 20 && y < 40 && x > 20 && x < 180) || (x > 90 && x < 110 && y >= 40 && y < 180)) mask[y * W + x] = 1;
  const lines = strokesOf(mask, W, H, 20);
  expect(lines).toHaveLength(2);
  const [stem, bar] = lines.map((d) => lineOf(d).box);
  expect(stem[3] - stem[1]).toBeGreaterThan(110);
  expect(bar[2] - bar[0]).toBeGreaterThan(110);
  const fit = fitter([0, 0, 100, 100], [100, 100, 300, 500]);
  expect(fit.k).toBe(2);
  expect(fit.line('M 0 0 L 100 100')).toBe('M 100 200 L 300 400');
});

it('keeps dots, and makes the Hindi top line a line of its own', () => {
  // Like प with a dot: a frame open at the bottom, with a longer top.
  const [W, H] = [240, 200];
  const mask = new Uint8Array(W * H);
  const bar = (x0: number, y0: number, x1: number, y1: number) => {
    for (let y = y0; y < y1; y++) mask.fill(1, y * W + x0, y * W + x1);
  };
  bar(20, 20, 180, 40);
  bar(20, 20, 40, 180);
  bar(210, 90, 235, 115);
  expect(strokesOf(mask, W, H, 20)).toHaveLength(2);
  const [side, top, dot] = strokesOf(mask, W, H, 20, true).map((d) => lineOf(d).box);
  expect(side[3] - side[1]).toBeGreaterThan(110);
  expect(top[2] - top[0]).toBeGreaterThan(110);
  expect(top[3] - top[1]).toBe(0);
  expect((dot[0] + dot[2]) / 2).toBeCloseTo(222, 0);
  expect(dot[2] - dot[0]).toBeLessThan(6);
});
