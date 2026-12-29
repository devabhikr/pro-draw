/**
 * The plan of a letter video: when every line is drawn, flies, gets coloured and is said.
 * Everything is a plain function of time, so the preview and the exported video are the same.
 */
import { lengthOf, lineOf, zigzag, type Pt } from './path';
import { SHAPE_ROW } from './pictures/shapes';
import type { LetterPicture, LetterVideo, LineKey, PageLineKey, PictureKind, VideoItem } from './types';
import { clipFor, colourOf, lineLength, pictureOf, type LineRef } from './video';

/** From when to when, in seconds. */
export type Span = [from: number, to: number];

export interface Cue {
  sound: 'scratch' | 'brush' | 'pop' | 'swish' | 'magic' | 'bounce' | 'chimes' | 'triangle' | 'win' | 'claps' | 'xylo-up';
  t: number;
  /** How loud. */
  gain: number;
  /** Seconds, for the pencil and the brush. */
  length?: number;
}

export interface Said {
  ref: LineRef;
  t: number;
  length: number;
  src: string | null;
  env: number[];
}

/** One stroke of the pencil or the brush. */
export interface Stroke {
  span: Span;
  pts: Pt[];
  colour?: string;
  /** Drawn in the shape row, which does not move with the picture. */
  row?: boolean;
}

/** When things happen to one part of a picture. */
export interface PartTimes {
  draw?: Span;
  fly?: Span;
  colour?: Span;
  pop?: number;
  /** The brush's way and width. */
  sweep?: string;
  width?: number;
}

export interface PicturePage {
  kind: 'picture';
  item: VideoItem;
  pic: LetterPicture;
  from: number;
  to: number;
  strokes: Stroke[];
  /** The letter's lines, or the three shapes. */
  glyph: Span[];
  parts: PartTimes[];
  /** When every drawing step starts and ends; the last one is the colouring. Empty for other pictures. */
  steps: Span[];
  title: number;
  face: number;
  done: number;
  result: number;
  /** The number inside the picture shines (never: Infinity). */
  glow: number;
}
export interface TitlePage {
  kind: 'title';
  from: number;
  to: number;
}
export interface LastPage {
  kind: 'last';
  from: number;
  to: number;
  /** When every picture comes. */
  shown: number[];
  pages: PicturePage[];
  cheer: number;
}
export type Page = PicturePage | TitlePage | LastPage;

export interface Film {
  video: LetterVideo;
  total: number;
  pages: Page[];
  cues: Cue[];
  said: Said[];
}

/** Speeds in page points a second, and pauses in seconds. */
interface Pace {
  write: number;
  writeGap: number;
  line: number;
  lineMin: number;
  lineGap: number;
  brush: number;
  brushMin: number;
  brushMax: number;
  brushGap: number;
  face: number;
}
const PACE: Record<PictureKind, Pace> = {
  shapes: { write: 900, writeGap: 0.25, line: 900, lineMin: 0.13, lineGap: 0.09, brush: 3300, brushMin: 0.32, brushMax: 1.9, brushGap: 0.12, face: 0.6 },
  stay: { write: 1000, writeGap: 0.22, line: 1500, lineMin: 0.13, lineGap: 0.06, brush: 4600, brushMin: 0.22, brushMax: 1.4, brushGap: 0.08, face: 0.4 },
  bend: { write: 1350, writeGap: 0.15, line: 2600, lineMin: 0.1, lineGap: 0.06, brush: 5600, brushMin: 0.17, brushMax: 1.4, brushGap: 0.08, face: 0.4 },
  steps: { write: 700, writeGap: 0.25, line: 620, lineMin: 0.6, lineGap: 0.15, brush: 2600, brushMin: 0.5, brushMax: 2.6, brushGap: 0.2, face: 0.5 },
  sign: { write: 1350, writeGap: 0.15, line: 2600, lineMin: 0.1, lineGap: 0.06, brush: 5600, brushMin: 0.17, brushMax: 1.4, brushGap: 0.08, face: 0.4 },
};
/** How long one page takes to push the other away. */
export const SLIDE = 0.5;
/** White parts (eyes, a beard) are not painted: the paper is white already. */
export const isWhite = (c: string | undefined) => c?.toLowerCase() === '#ffffff';

const linePts = (pic: LetterPicture, part: number): Pt[] => {
  const p = pic.parts[part];
  return lineOf(p.d ?? pic.glyph![p.glyph!]).pts;
};

export function planFilm(video: LetterVideo): Film {
  const cues: Cue[] = [];
  const said: Said[] = [];
  const pages: Page[] = [];
  /** Slow-down of everything that is drawn. */
  const slow = 1 / Math.min(4, Math.max(0.25, video.speed));
  const cue = (sound: Cue['sound'], t: number, gain = 1, length?: number) => cues.push({ sound, t, gain, length });
  /** Says a line and gives the time it ends. A line with no words takes no time. */
  const say = (ref: LineRef, t: number): number => {
    const length = lineLength(video, ref);
    if (!length) return t;
    const clip = clipFor(video, ref);
    said.push({ ref, t, length, src: clip?.src ?? null, env: clip?.env ?? [] });
    return t + length;
  };
  const sayPage = (line: PageLineKey, t: number) => say({ item: null, line }, t);

  let t = 0;
  if (video.firstPage) {
    cue('xylo-up', 0.1, 0.6);
    t = Math.max(1.8, sayPage('intro', 0.5) + 0.4);
    cue('swish', t);
    pages.push({ kind: 'title', from: 0, to: t });
  }

  /** The three shapes stay on top when the page before had them too. */
  let rowThere = false;
  for (const item of video.items) {
    if (!item.on) continue;
    const page = planPicture(item, t, rowThere);
    rowThere = page.pic.kind === 'shapes';
    pages.push(page);
    t = page.to;
  }

  if (video.lastPage) {
    const shownPages = pages.filter((p): p is PicturePage => p.kind === 'picture' && p.pic.kind !== 'sign');
    const from = t;
    const hello = sayPage('recap', from + 0.6);
    t = hello > from + 0.6 ? hello + 0.3 : hello;
    const shown = shownPages.map((p) => {
      const start = t;
      cue('pop', start);
      const end = say({ item: p.item, line: 'recap' }, start);
      t = end > start ? end + (p.pic.kind === 'stay' ? 0.22 : 0.12) : start + 0.35;
      return start;
    });
    const cheer = t;
    cue('win', cheer, 0.6);
    const bye = sayPage('bye', cheer + 0.5);
    cue('claps', Math.max(cheer + 0.3, bye - 0.6), 0.5);
    t = Math.max(cheer + 1.5, bye) + 1.6;
    pages.push({ kind: 'last', from, to: t, shown, pages: shownPages, cheer });
  }
  return { video, total: Math.max(1, t), pages, cues, said };

  function planPicture(item: VideoItem, from: number, ready: boolean): PicturePage {
    const pic = pictureOf(item.picture);
    const pace = PACE[pic.kind];
    const strokes: Stroke[] = [];
    const steps: Span[] = [];
    const glyph: Span[] = [];
    const parts: PartTimes[] = pic.parts.map(() => ({}));
    const sayItem = (line: LineKey, at: number) => (item.lines[line] ? say({ item, line }, at) : at);
    const draw = (pts: Pt[], at: number, speed: number, min: number, row = false): Span => {
      const span: Span = [at, at + Math.max(min, lengthOf(pts) / speed) * slow];
      strokes.push({ span, pts, row });
      cue('scratch', at, 1, span[1] - at);
      return span;
    };
    let t = from + (from ? 0.75 : 0.35);
    let title = Infinity;

    // 1. The pencil writes the letter, or draws the three shapes.
    if (pic.kind === 'shapes') {
      if (ready) {
        SHAPE_ROW.forEach(() => glyph.push([from - 1, from - 1]));
        const end = sayItem('write', t);
        t = Math.max(t + 0.8, end - 0.6);
      } else {
        SHAPE_ROW.forEach((s, i) => {
          const span = draw(lineOf(s.d).pts, t, pace.write, 0.28, true);
          glyph.push(span);
          cue('pop', span[1]);
          const end = sayPage(`shape${i + 1}` as PageLineKey, span[0] + 0.2);
          t = Math.max(span[1] + pace.writeGap, end + 0.15);
        });
        title = t;
        t = sayItem('write', t + 0.1);
      }
    } else {
      const end = sayItem('write', t);
      if (item.lines.write) t += 0.45;
      for (const d of pic.glyph ?? []) {
        const span = draw(lineOf(d).pts, t, pace.write, 0.28);
        glyph.push(span);
        t = span[1] + pace.writeGap;
      }
      title = t;
      cue('xylo-up', t, 0.6);
      t = Math.max(t + (pic.kind === 'bend' ? 0.4 : 0.5), end > from + 0.75 ? end + 0.1 : 0);
    }

    // 2. The lines or shapes fly and bend into their new place.
    const flying = pic.parts.map((p, i) => ({ p, i })).filter((x) => x.p.from !== undefined);
    if (flying.length) {
      cue('magic', t, 0.6);
      if (pic.kind === 'bend') {
        flying.forEach(({ i }, k) => (parts[i].fly = [t + k * 0.12 * slow, t + (k * 0.12 + 1) * slow]));
        t += ((flying.length - 1) * 0.12 + 1) * slow + 0.1;
      } else {
        for (const n of [...new Set(flying.map((x) => x.p.n ?? 0))].sort((a, b) => a - b)) {
          for (const { p, i } of flying) if ((p.n ?? 0) === n) parts[i].fly = [t, t + 0.62 * slow];
          cue('pop', t + 0.58 * slow);
          t += 0.5 * slow;
        }
        t += 0.3 * slow;
      }
    }

    // 3. The pencil draws the rest.
    const rest = pic.parts.map((p, i) => ({ p, i })).filter((x) => x.p.n !== undefined && x.p.from === undefined);
    if (pic.kind === 'steps') {
      // One step after the other: its words, then its lines.
      pic.steps!.forEach((_, k) => {
        const start = t;
        cue('pop', start);
        const end = sayItem(`step${k + 1}` as LineKey, start + 0.15);
        t = start + 0.9;
        for (const { i } of rest.filter((x) => x.p.n === k + 1)) {
          parts[i].draw = draw(linePts(pic, i), t, pace.line, pace.lineMin);
          t = parts[i].draw![1] + pace.lineGap * slow;
        }
        t = Math.max(t, end) + 0.45;
        steps.push([start, t]);
      });
      rest.length = 0;
    }
    for (const { i } of rest.sort((a, b) => a.p.n! - b.p.n!)) {
      parts[i].draw = draw(linePts(pic, i), t, pace.line, pace.lineMin);
      t = parts[i].draw![1] + pace.lineGap * slow;
    }

    // 4. The face comes.
    const face = t + 0.05;
    cue('bounce', face, 0.6);
    t += pace.face;
    if (pic.kind === 'sign') {
      cue('chimes', t, 0.5);
      const to = t + 0.75 + video.hold;
      cue('swish', to);
      return { kind: 'picture', item, pic, from, to, strokes, glyph, parts, steps, title, face, done: t, result: t, glow: Infinity };
    }
    // Letters save time: the picture talks while it gets its colours.
    const talked = pic.kind === 'bend' ? sayItem('talk', face + 0.4) : 0;

    // 5. Colours, big parts first.
    let painted = 0;
    if (pic.kind === 'steps') {
      steps.push([t, Infinity]);
      painted = sayItem('paint', t);
      t += 0.8;
    }
    const area = (i: number) => {
      const [x0, y0, x1, y1] = lineOf(pic.parts[i].d!).box;
      return (x1 - x0) * (y1 - y0);
    };
    const paint = pic.parts.map((p, i) => ({ p, i })).filter(({ p, i }) => p.fill && !p.pop && !isWhite(colourOf(item, i)));
    for (const { i } of paint.sort((a, b) => area(b.i) - area(a.i))) {
      const [x0, y0, x1, y1] = lineOf(pic.parts[i].d!).box;
      const width = Math.min(120, Math.max(38, (y1 - y0) / 3.2));
      const sweep = zigzag([x0 + width * 0.2, y0 + width * 0.25, x1 - width * 0.2, y1], width);
      const way = lineOf(sweep);
      const length = Math.min(pace.brushMax, Math.max(pace.brushMin, way.length / pace.brush)) * slow;
      Object.assign(parts[i], { colour: [t, t + length], sweep, width });
      strokes.push({ span: [t, t + length], pts: way.pts, colour: colourOf(item, i) });
      cue('brush', t, 1, length);
      t += length + pace.brushGap * slow;
    }
    if (painted) t = Math.max(t, painted);
    const done = t;
    if (steps.length) steps[steps.length - 1][1] = done;
    cue('chimes', done, 0.6);
    t += 0.25;
    pic.parts.forEach((p, i) => {
      if (!p.pop) return;
      parts[i].pop = t;
      cue('pop', t);
      t += 0.12;
    });
    t = done + 0.25;

    // 6. It talks, and the page says the word.
    if (pic.kind === 'bend') t = Math.max(t + 0.1, talked);
    else t = sayItem('talk', t + 0.45);
    let result = t + 0.15;
    let glow = Infinity;
    if (pic.kind === 'shapes') result = done + 0.9;
    cue('triangle', result, 0.6);
    t = Math.max(t, sayItem('end', t + 0.15));
    if (pic.kind === 'stay' && video.glow) glow = result + 0.05;
    const to = Math.max(t, result + 0.6) + video.hold + (pic.kind === 'shapes' ? 0.25 : 0);
    cue('swish', to);
    return { kind: 'picture', item, pic, from, to, strokes, glyph, parts, steps, title, face, done, result, glow };
  }
}

/** Which page is on at this time. */
export function pageAt(film: Film, t: number): number {
  const i = film.pages.findIndex((p) => t < p.to);
  return i < 0 ? film.pages.length - 1 : i;
}

/** When one picture's page starts and ends, and the best moment to look at it: finished, with its word. */
export function finishedAt(film: Film, key: string): { from: number; to: number; done: number } | null {
  const p = film.pages.find((x): x is PicturePage => x.kind === 'picture' && x.item.key === key);
  return p ? { from: p.from, to: p.to, done: Math.min(p.to - 0.05, Math.max(p.done, p.result) + 0.6) } : null;
}

/** Rows for the last page, the longer ones in the middle: 10 → 3, 4, 3. */
export function gridRows(n: number): number[] {
  if (n <= 0) return [];
  const cols = Math.min(n > 16 ? 5 : 4, Math.ceil(Math.sqrt(n)));
  const rows = Math.ceil(n / cols);
  const out = Array.from({ length: rows }, () => Math.floor(n / rows));
  const order = out.map((_, i) => i).sort((a, b) => Math.abs(a - (rows - 1) / 2) - Math.abs(b - (rows - 1) / 2));
  for (let k = 0; k < n % rows; k++) out[order[k]]++;
  return out;
}
