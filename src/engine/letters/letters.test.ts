import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { duckPoints, levelAt } from '@/services/letters/lettersSound';
import { finishedAt, gridRows, pageAt, planFilm } from './film';
import type { LetterVideo } from './types';
import { clipFor, colourOf, fullPieces, lineAt, linesToSay, moveItem, newVideo, parseVideo, pictureOf, SETS, silentLines, spokenLines, stepsOf, voiceKey, withColour, withFullVoice, withLine, withoutFullVoice, withWord } from './video';

const ids = SETS.map((s) => s.id);
const first = (v: LetterVideo) => v.items[0];

describe('ready letter videos', () => {
  it.each(ids)('%s: every line has its ready voice file', (id) => {
    const v = newVideo(id);
    expect(silentLines(v)).toEqual([]);
    for (const ref of spokenLines(v)) {
      const clip = clipFor(v, ref);
      if (lineAt(v, ref)?.text) expect(existsSync(`public/${clip!.src}`), clip!.src).toBe(true);
    }
  });

  it.each(ids)('%s: pages follow each other, voices never talk over each other, and it fits Shorts', (id) => {
    const film = planFilm(newVideo(id));
    film.pages.forEach((p, i) => expect(p.from).toBeCloseTo(i ? film.pages[i - 1].to : 0));
    const said = [...film.said].sort((a, b) => a.t - b.t);
    said.forEach((s, i) => i && expect(s.t).toBeGreaterThanOrEqual(said[i - 1].t + said[i - 1].length - 0.01));
    expect(film.total).toBeLessThanOrEqual(180);
    expect(film.total).toBeGreaterThan(30);
  });
});

it('has every Hindi consonant once, ready to write', () => {
  const sets = SETS.filter((s) => ['ka', 'da', 'ma'].includes(s.id));
  const all = sets.flatMap((s) => s.pictures);
  expect(sets.map((s) => s.pictures.length)).toEqual([12, 12, 12]);
  expect(all.map((p) => p.letter).join(' ')).toBe('क ख ग घ ङ च छ ज झ ञ ट ठ ड ढ ण त थ द ध न प फ ब भ म य र ल व श ष स ह क्ष त्र ज्ञ');
  expect(new Set(SETS.flatMap((s) => s.pictures.map((p) => p.id))).size).toBe(SETS.reduce((n, s) => n + s.pictures.length, 0));
  for (const p of all.filter((x) => x.kind === 'bend')) expect(new Set(p.parts.flatMap((q) => q.from ?? [])).size, p.letter).toBe(p.glyph!.length);
});

describe('controls', () => {
  it('leaves out and reorders pictures', () => {
    let v = newVideo('numbers');
    const [a, b] = v.items;
    v = moveItem(v, b.key, -1);
    v = { ...v, items: v.items.map((i) => (i.key === a.key ? { ...i, on: false } : i)) };
    const pages = planFilm(v).pages.filter((p) => p.kind === 'picture');
    expect(pages).toHaveLength(9);
    expect(pages[0].item.key).toBe(b.key);
    expect(moveItem(v, b.key, -1)).toBe(v);
  });

  it('puts a new word into the lines, which then need a new voice', () => {
    let v = newVideo('swar');
    const item = first(v);
    const changed = withWord(item, 'अनानास');
    expect(Object.values(changed.lines).some((l) => l.text.includes('अनानास'))).toBe(true);
    expect(Object.values(changed.lines).some((l) => l.text.includes(item.word))).toBe(false);
    v = { ...v, items: v.items.map((i) => (i === item ? changed : i)) };
    const missing = silentLines(v);
    expect(missing.length).toBeGreaterThan(0);
    // A made voice counts only for the words it was made with.
    const ref = missing[0];
    const made = { src: 'data:x', length: 2, env: [], key: voiceKey(v, ref) };
    const withVoice = withLine(v, ref, { ...lineAt(v, ref)!, made });
    expect(silentLines(withVoice)).toHaveLength(missing.length - 1);
    const item2 = first(withVoice);
    const other = withLine(withVoice, { item: item2, line: ref.line } as typeof ref, { text: 'कुछ और', made });
    expect(silentLines(other)).toHaveLength(missing.length);
  });

  it('uses your own voice whatever the words say', () => {
    const v = newVideo('numbers');
    const own = { src: 'data:me', length: 4, env: [1] };
    const next = withLine(v, { item: first(v), line: 'talk' }, { text: 'anything', own });
    expect(clipFor(next, { item: first(next), line: 'talk' })).toBe(own);
  });

  it('puts one voice file on all lines, and turns it off again', () => {
    const v = newVideo('swar');
    const refs = linesToSay(v, [...planFilm(v).said].sort((a, b) => a.t - b.t).map((s) => s.ref));
    // First page, talk + end of 11 letters, अः, last page and goodbye: the last page repeats no words.
    expect(refs.map((r) => r.line)).toEqual(['intro', ...Array.from({ length: 24 }, (_, i) => (i % 2 ? 'end' : 'talk')), 'write', 'recap', 'bye']);
    const clip = (n: number) => ({ src: `data:${n}`, length: 2 + n / 100, env: [] });
    const next = withFullVoice(v, refs.map((ref, n) => ({ ref, text: n === 2 ? 'नया शब्द!' : lineAt(v, ref)!.text, clip: clip(n) })));
    expect(fullPieces(next)).toBe(refs.length);
    const item = first(next);
    expect(clipFor(next, { item: null, line: 'intro' })?.src).toBe('data:0');
    expect(clipFor(next, { item, line: 'end' })?.src).toBe('data:2');
    expect(item.lines.recap!.text).toBe('नया शब्द!');
    expect(clipFor(next, { item, line: 'recap' })?.src).toBe('data:2');
    expect(planFilm(next).said.every((s) => s.src?.startsWith('data:'))).toBe(true);
    // Off: the ready voices again. The pieces stay for later.
    const off = { ...next, fullVoice: false };
    expect(clipFor(off, { item: null, line: 'intro' })?.src).toMatch(/mp3$/);
    expect(fullPieces(off)).toBe(refs.length);
    expect(fullPieces(withoutFullVoice(next))).toBe(0);
  });

  it('paints one part, or all parts with the same colour', () => {
    const item = newVideo('numbers').items.find((i) => {
      const fills = pictureOf(i.picture).parts.map((p) => p.fill).filter(Boolean);
      return new Set(fills).size < fills.length;
    })!;
    const { parts } = pictureOf(item.picture);
    const part = parts.findIndex((p, i) => p.fill && parts.some((q, j) => j !== i && q.fill === p.fill));
    const twins = parts.filter((p) => p.fill === parts[part].fill).length;
    expect(Object.keys(withColour(item, part, '#123456', false).colours)).toEqual([String(part)]);
    const all = withColour(item, part, '#123456', true);
    expect(Object.keys(all.colours)).toHaveLength(twins);
    expect(colourOf(all, part)).toBe('#123456');
  });

  it('speed, stay time and pages change the length', () => {
    const v = newVideo('numbers');
    const total = (x: Partial<LetterVideo>) => planFilm({ ...v, ...x }).total;
    const normal = total({});
    expect(total({ speed: 2 })).toBeLessThan(normal - 20);
    expect(total({ speed: 0.5 })).toBeGreaterThan(normal + 20);
    expect(total({ hold: v.hold + 1 })).toBeCloseTo(normal + 10);
    expect(total({ lastPage: false })).toBeLessThan(normal - 5);
    expect(total({ items: [] })).toBeGreaterThan(0);
    expect(planFilm({ ...v, items: [], firstPage: false, lastPage: false }).total).toBe(1);
  });

  it('finds the page and the finished picture', () => {
    const v = newVideo('shapes');
    const film = planFilm(v);
    const at = finishedAt(film, first(v).key)!;
    const page = film.pages[pageAt(film, at.done)];
    expect(page.kind === 'picture' && page.item.key).toBe(first(v).key);
    expect(at.done).toBeLessThan(at.to);
  });

  it('saves and opens a file', () => {
    const v = newVideo('swar');
    const back = parseVideo(JSON.stringify({ ...v, speed: 1.5, items: [...v.items, { picture: 'from-the-future' }] }));
    expect(back.speed).toBe(1.5);
    expect(back.items.map((i) => i.picture)).toEqual(v.items.map((i) => i.picture));
    expect(() => parseVideo('{"a":1}')).toThrow('not a letter video');
    expect(() => parseVideo('no')).toThrow('not a letter video');
  });
});

describe('things to draw', () => {
  const all = () => {
    const v = newVideo('things');
    return { ...v, items: v.items.map((i) => ({ ...i, on: true })) };
  };

  it('starts with one thing, and every thing has its ready voices', () => {
    expect(newVideo('things').items.filter((i) => i.on)).toHaveLength(1);
    const v = all();
    expect(silentLines(v)).toEqual([]);
    for (const ref of spokenLines(v)) if (lineAt(v, ref)?.text) expect(existsSync(`public/${clipFor(v, ref)!.src}`)).toBe(true);
  });

  it('draws the lines of a step only in that step, while its words are said', () => {
    const film = planFilm(all());
    for (const page of film.pages) {
      if (page.kind !== 'picture') continue;
      expect(page.steps).toHaveLength(page.pic.steps!.length + 1);
      page.pic.steps!.forEach((_, k) => {
        const [from, to] = page.steps[k];
        const drawn = page.pic.parts.flatMap((p, i) => (p.n === k + 1 ? [page.parts[i].draw!] : []));
        expect(drawn.length).toBeGreaterThan(0);
        for (const [a, b] of drawn) expect(a >= from && b <= to).toBe(true);
        const said = film.said.find((s) => s.ref.item === page.item && s.ref.line === `step${k + 1}`)!;
        expect(said.t >= from && said.t + said.length <= to).toBe(true);
      });
      expect(page.steps.at(-1)![1]).toBe(page.done);
    }
  });

  it('writes your step names on the page', () => {
    const item = first(newVideo('things'));
    expect(stepsOf(item)).toEqual(['गोल आकार', 'छोटी डंडी', 'पत्ता', 'रंग भरो']);
    expect(stepsOf({ ...item, steps: ['अंडा', 'छोटी डंडी', 'पत्ता'] })[0]).toBe('अंडा');
  });
});

it('puts pictures in rows', () => {
  expect(gridRows(10)).toEqual([3, 4, 3]);
  expect(gridRows(1)).toEqual([1]);
  expect(gridRows(0)).toEqual([]);
  for (let n = 1; n < 40; n++) expect(gridRows(n).reduce((a, b) => a + b, 0)).toBe(n);
});

it('makes the music softer while somebody talks', () => {
  const film = planFilm(newVideo('numbers'));
  const points = duckPoints(film);
  points.forEach((p, i) => i && expect(p[0]).toBeGreaterThanOrEqual(points[i - 1][0]));
  const s = film.said[0];
  expect(levelAt(points, s.t + s.length / 2)).toBeLessThan(0.5);
  expect(levelAt(points, film.total)).toBe(1);
  expect(levelAt([], 3)).toBe(1);
});
