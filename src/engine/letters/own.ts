/**
 * "Add your own": the AI chat's answer becomes a picture for a letter video.
 * The answer only has the coloured parts and the face. Which line flies where, what is
 * drawn first and what is said is worked out here, so a simple answer is enough.
 */
import { itemPathData, parseLooseJson, parsePathData, toHex, type AiItem } from '@/services/aiDrawing';
import { boxOfLines, fitter, pathOf, totalLength, type Box } from './glyph';
import { circ, lineOf, type Pt } from './path';
import type { LetterPicture, PicturePart } from './types';

/** `stay`: the number is a part of the picture. `bend`: its lines turn into the picture. `steps`: drawn step by step. */
export type OwnKind = 'stay' | 'bend' | 'shapes' | 'steps';

export interface Idea {
  kind: OwnKind;
  /** '' for shapes and steps. */
  letter: string;
  word: string;
  lang: 'hi' | 'en';
}

/** The prompt begins like this, so it is known when somebody pastes it back by mistake. */
export const PROMPT_START = "You draw pictures for a kids' video.";

/** Where the picture and the letter go on the page. */
const PICTURE_BOX: Box = [120, 430, 960, 1400];
const SHAPES_BOX: Box = [150, 790, 930, 1480];
const LETTER_BOX: Box = [240, 620, 840, 1300];
const MAX_PARTS = 40;
const MAX_STEPS = 5;
/** This close to the number (grid steps), an edge is the number's own line. */
const ON_LINE = 14;
/** Shorter meetings than this are only crossings. */
const EDGE = 130;

type Answer = { steps?: unknown; parts?: unknown; shapes?: unknown; eyes?: unknown; mouth?: unknown; cheeks?: unknown; name?: unknown; word?: unknown; talk?: unknown };
type AnswerPart = AiItem & { step?: unknown; details?: unknown; shape?: unknown; colour?: string; fill?: string };

const numbers = (v: unknown): number[] =>
  (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []).map(Number).filter(Number.isFinite);
const words = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 200) : '');
/** A list of points: [[x, y, r], …], one [x, y, r], or [{x, y, r}, …]. */
const places = (v: unknown, size: number): number[][] => {
  if (!Array.isArray(v)) return [];
  const list = v.length && typeof v[0] === 'number' ? [v] : v;
  return list.map(numbers).filter((p) => p.length >= size);
};

/** Any SVG path, written with only M, L, C and Z. */
function plainPath(d: string): string {
  const n = (v: number) => Math.round(v * 10) / 10;
  return parsePathData(d)
    .map(({ anchors, closed }) => {
      let out = `M ${n(anchors[0].x)} ${n(anchors[0].y)}`;
      const to = closed ? [...anchors.slice(1), anchors[0]] : anchors.slice(1);
      to.forEach((b, i) => {
        const a = anchors[i];
        const c1 = a.hout ?? { x: 0, y: 0 };
        const c2 = b.hin ?? { x: 0, y: 0 };
        out += a.hout || b.hin ? ` C ${n(a.x + c1.x)} ${n(a.y + c1.y)} ${n(b.x + c2.x)} ${n(b.y + c2.y)} ${n(b.x)} ${n(b.y)}` : ` L ${n(b.x)} ${n(b.y)}`;
      });
      return out + (closed ? ' Z' : '');
    })
    .join(' ');
}

function pathFrom(item: unknown): string | null {
  try {
    const d = itemPathData((typeof item === 'string' ? { d: item } : item) as AiItem & Record<string, unknown>);
    const plain = d && plainPath(d);
    return plain && totalLength(plain) > 4 ? plain : null;
  } catch {
    return null;
  }
}

const area = (d: string) => {
  const [x0, y0, x1, y1] = lineOf(d).box;
  return (x1 - x0) * (y1 - y0);
};

/** Circle 0, triangle 1, square 2: which of the three shapes a part is. */
function shapeNumber(p: AnswerPart, d: string): number {
  const said = `${words(p.shape)} ${p.circle || p.ellipse ? 'circle' : p.rect ? 'square' : ''}`.toLowerCase();
  if (/circ|oval|ellip/.test(said)) return 0;
  if (/tri/.test(said)) return 1;
  if (/squ|rect/.test(said)) return 2;
  if (d.includes('C')) return 0;
  return parsePathData(d)[0]?.anchors.length === 3 ? 1 : 2;
}

/** Starts like the shape on top of the page, so the copy flies without twisting. */
function likeShape(d: string, shape: number): string {
  const [x0, y0, x1, y1] = lineOf(d).box;
  if (shape === 0) return circ((x0 + x1) / 2, (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2);
  let pts = (parsePathData(d)[0]?.anchors ?? []).map((a): Pt => [a.x, a.y]);
  const turn = pts.reduce((s, p, i) => s + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0);
  if (turn < 0) pts = pts.reverse();
  const rank = (p: Pt) => (shape === 1 ? p[1] : p[0] + p[1]);
  const first = pts.reduce((best, p, i) => (rank(p) < rank(pts[best]) ? i : best), 0);
  return pathOf([...pts.slice(first), ...pts.slice(0, first)], true);
}

/** The parts of an outline that the number does not draw already. Null: it does not touch the number. */
export function besideLines(d: string, lines: string[]): string[] | null {
  const ring = lineOf(d).pts;
  const taken = lines.flatMap((l) => lineOf(l).pts);
  const near = ring.map(([x, y]) => taken.some(([a, b]) => Math.abs(a - x) < ON_LINE && Math.abs(b - y) < ON_LINE));
  const step = lineOf(d).length / ring.length;
  const off = near.indexOf(false);
  if (off < 0) return [];
  // Goes round once, starting beside the number, and forgets the crossings.
  for (let i = 0, run = 0; i <= ring.length; i++) {
    const j = (off + i) % ring.length;
    if (near[j]) run++;
    else {
      if (run * step < EDGE) for (let k = 1; k <= run; k++) near[(j - k + ring.length) % ring.length] = false;
      run = 0;
    }
  }
  const start = near.indexOf(true);
  if (start < 0) return null;
  const out: string[] = [];
  let run: Pt[] = [];
  for (let i = 0; i <= ring.length; i++) {
    const j = (start + i) % ring.length;
    if (!near[j]) run.push(ring[j]);
    else {
      // The last point on the number too, so the lines meet.
      if (run.length > 5) out.push(pathOf([...run, ring[j]]));
      run = [ring[j]];
    }
  }
  return out;
}

/** Gives every line of the letter a place to fly to: the biggest outlines, cut in pieces when there are too few. */
function giveLines(parts: PicturePart[], lines: number): PicturePart[] {
  const targets = parts.map((p, i) => ({ i, size: area(p.d!), length: totalLength(p.d!), pieces: 0 })).filter((t) => parts[t.i].fill);
  targets.sort((a, b) => b.size - a.size);
  for (const t of targets.slice(0, lines)) t.pieces = 1;
  for (let k = targets.length; k < lines; k++) targets.reduce((best, t) => (t.length / t.pieces > best.length / best.pieces ? t : best)).pieces++;
  let from = 0;
  return parts.flatMap((p, i): PicturePart[] => {
    const pieces = targets.find((t) => t.i === i)?.pieces ?? 0;
    if (!pieces) return [p];
    const { n: _drawn, ...flies } = p;
    if (pieces === 1) return [{ ...flies, from: from++ }];
    const { pts } = lineOf(p.d!);
    const cut = (k: number) => Math.round(((pts.length - 1) * k) / pieces);
    return [{ ...flies, only: 'fill' }, ...Array.from({ length: pieces }, (_, k) => ({ d: pathOf(pts.slice(cut(k), cut(k + 1) + 1)), from: from++ }))];
  });
}

export const isNumber = (s: string) => /^[\d०-९]+$/.test(s);
const hindi = (s: string) => /[ऀ-ॿ]/.test(s);
/** "2 से बत्तख", "A for Apple", "3 = Snake": the part after the letter. */
export function wordAfter(letter: string, word: string): string {
  if (hindi(word)) return ` से ${word}`;
  return isNumber(letter) ? ` = ${word}` : ` for ${word}`;
}

function linesFor(idea: Idea, word: string, name: string, talk: string): LetterPicture['lines'] {
  // English voices say single letters right; numbers need their name.
  const called = (idea.lang === 'hi' || isNumber(idea.letter) ? name : '') || idea.letter;
  if (idea.lang === 'en') {
    const say = talk || `Hello! I am ${word}!`;
    if (idea.kind === 'shapes') return { write: 'What can we make with these?', talk: say };
    const end = isNumber(idea.letter) ? `${called}! ${word}!` : `${called} for ${word}!`;
    return { write: `This is ${called}!`, talk: say, end, recap: end };
  }
  const say = talk || `मैं हूँ ${word}!`;
  if (idea.kind === 'shapes') return { write: 'इन तीनों से क्या बनेगा?', talk: say };
  const end = `${called} से ${word}!`;
  return { write: `ये है ${called}!`, talk: say, end, recap: end };
}

interface Step {
  name: string;
  say: string;
}
/** The drawing steps, and which one every part belongs to. Steps without a part are left out. */
function readSteps(json: Answer, parts: AnswerPart[], lang: Idea['lang']): { steps: Step[]; of: number[] } {
  const given = (Array.isArray(json.steps) ? json.steps : []).map((s): Step => (typeof s === 'string' ? { name: words(s), say: '' } : { name: words(s?.name), say: words(s?.say) }));
  // Without a step from the AI, every part is a step of its own.
  const wanted = parts.map((p, i) => (Number(p.step) >= 1 ? Math.floor(Number(p.step)) : i + 1));
  const used = [...new Set(wanted)].sort((a, b) => a - b);
  const steps = used.slice(0, MAX_STEPS).map((n, i): Step => {
    const s = given[n - 1];
    const name = s?.name || (lang === 'hi' ? `कदम ${i + 1}` : `Step ${i + 1}`);
    return { name: name.slice(0, 30), say: s?.say || (lang === 'hi' ? `${name}।` : `${name}.`) };
  });
  return { steps, of: wanted.map((n) => Math.min(used.indexOf(n), steps.length - 1) + 1) };
}

/** What is said while a thing is drawn step by step. */
export function stepLines(word: string, lang: Idea['lang'], says: string[], paint: string, fact: string): LetterPicture['lines'] {
  const hi = lang === 'hi';
  return {
    write: hi ? `चलो, ${word} बनाते हैं!` : `Let's draw: ${word}!`,
    ...Object.fromEntries(says.map((s, i) => [`step${i + 1}`, s])),
    paint: paint || (hi ? 'अब रंग भरते हैं!' : 'Now we colour it!'),
    talk: fact || (hi ? `मैं हूँ ${word}!` : `Hello! I am ${word}!`),
    end: hi ? `ये है ${word}! अब तुम बनाओ!` : `This is ${word}! Now you draw it!`,
  };
}

/** Friendly voices, so not every new picture sounds the same. */
const VOICES: [string, number][] = [
  ['F4', 1.28],
  ['M1', 1.18],
  ['F1', 1.24],
  ['F4', 1.18],
];

let count = 0;

/** Reads the answer. `glyph` = the lines of the letter on the 0–1000 grid. Throws with words for the person. */
export function readOwnPicture(text: string, idea: Idea, glyph: string[]): LetterPicture {
  if (text.includes(PROMPT_START)) throw new Error('This is the prompt, not the answer. Paste it into the AI chat first, then copy what the AI writes.');
  let json: Answer;
  try {
    json = parseLooseJson(text) as Answer;
  } catch {
    throw new Error('This is not the full answer. In the AI chat tap Copy on the code box, then paste it here.');
  }
  const list = [json.parts, json.shapes, (json as { colours?: unknown }).colours].find(Array.isArray) as AnswerPart[] | undefined;
  const drawn = (list ?? []).slice(0, MAX_PARTS).flatMap((p) => {
    const d = pathFrom(p);
    const fill = toHex(p?.color ?? p?.colour ?? p?.fill);
    return d && fill ? [{ p, d, fill }] : [];
  });
  if (!drawn.length) throw new Error('No picture was found in this answer. Copy the prompt again and ask the AI once more.');

  let parts: PicturePart[] = [];
  const plan = idea.kind === 'steps' ? readSteps(json, drawn.map((x) => x.p), idea.lang) : null;
  let n = 0;
  if (idea.kind === 'shapes')
    parts = drawn.map(({ p, d, fill }) => {
      const from = shapeNumber(p, d);
      return { d: likeShape(d, from), fill, from, n: n++ };
    });
  else {
    for (const [i, { p, d, fill }] of drawn.entries()) {
      if (plan) n = plan.of[i];
      const beside = idea.kind === 'stay' ? besideLines(d, glyph) : null;
      if (beside) parts.push({ d, fill, only: 'fill' }, ...beside.map((line) => ({ d: line, n: n++ })));
      else parts.push({ d, fill, n: n++ });
      for (const line of Array.isArray(p.details) ? p.details.slice(0, 6) : []) {
        const thin = pathFrom(line);
        if (thin) parts.push({ d: thin, n: plan ? plan.of[i] : n++, lw: 9 });
      }
    }
    if (idea.kind === 'bend') parts = giveLines(parts, glyph.length);
  }

  const inside = parts.map((p) => p.d!);
  const all = boxOfLines(idea.kind === 'stay' ? [...inside, ...glyph] : inside);
  const fit = fitter(all, idea.kind === 'shapes' ? SHAPES_BOX : PICTURE_BOX, 1.6);
  for (const p of parts) p.d = fit.line(p.d!);
  if (idea.kind === 'stay') glyph.forEach((_, i) => parts.push({ glyph: i }));

  // The face. Without one from the AI it goes on the biggest part.
  const big = lineOf(drawn.reduce((a, b) => (area(b.d) > area(a.d) ? b : a)).d).box;
  const [cx, cy, wide] = [(big[0] + big[2]) / 2, big[1] + (big[3] - big[1]) * 0.4, big[2] - big[0]];
  const given = places(json.eyes, 2).slice(0, 4);
  const eyes = given.length ? given : [-1, 1].map((s) => [cx + s * wide * 0.16, cy, Math.max(24, wide * 0.09)]);
  const eyeAt = (i: 0 | 1) => eyes.reduce((s, e) => s + e[i], 0) / eyes.length;
  const eyeSize = eyes[0][2] || 45;
  const mouth = places(json.mouth, 2)[0] ?? [eyeAt(0), eyeAt(1) + eyeSize * 2.4, eyeSize * 1.8];
  const cheeks = places(json.cheeks, 2).slice(0, 2);
  const point = ([x, y]: number[]) => fit.point(x, y);

  const word = idea.word.trim() || words(json.word) || '?';
  const [voice, pitch] = VOICES[[...word].reduce((s, c) => s + c.codePointAt(0)!, 0) % VOICES.length];
  const box = boxOfLines(parts.flatMap((p) => p.d ?? []).concat(idea.kind === 'stay' ? glyph.map(fit.line) : []));
  return {
    id: `own-${Date.now().toString(36)}-${(count++).toString(36)}`,
    kind: idea.kind,
    letter: idea.letter.trim(),
    name: isNumber(idea.letter.trim()) ? words(json.name) || undefined : undefined,
    word,
    ...(plan && { steps: plan.steps.map((s) => s.name) }),
    lines: plan ? stepLines(word, idea.lang, plan.steps.map((s) => s.say), '', words(json.talk)) : linesFor(idea, word, words(json.name), words(json.talk)),
    voice,
    pitch,
    glyph: idea.kind === 'shapes' || plan ? undefined : idea.kind === 'stay' ? glyph.map(fit.line) : glyph.map(fitter(boxOfLines(glyph), LETTER_BOX).line),
    parts,
    eyes: eyes.map((e) => [...point(e), Math.min(1.6, Math.max(0.25, ((e[2] || 45) * fit.k) / 74))]),
    mouth: [...point(mouth), Math.min(130, Math.max(18, ((mouth[2] || eyeSize * 1.8) / 2) * fit.k))],
    blush: cheeks.map(point),
    base: Math.round(box[3]),
    dy: idea.kind === 'shapes' ? 75 : 110,
  };
}

const areSteps = (s: unknown) => Array.isArray(s) && s.length > 0 && s.length <= MAX_STEPS && s.every((n) => typeof n === 'string');

/** A picture from a saved file: only used when it can be drawn. */
export function isPicture(p: unknown): p is LetterPicture {
  const x = p as LetterPicture;
  const line = (d: unknown) => typeof d === 'string' && /^M[\d\s.,MLCQZ-]+$/.test(d);
  return (
    !!x &&
    typeof x.id === 'string' &&
    x.id.startsWith('own-') &&
    ['stay', 'bend', 'shapes', 'steps'].includes(x.kind) &&
    typeof x.word === 'string' &&
    typeof x.letter === 'string' &&
    !!x.lines &&
    (x.kind === 'shapes' || (x.kind === 'steps' ? areSteps(x.steps) : Array.isArray(x.glyph) && x.glyph.every(line))) &&
    Array.isArray(x.parts) &&
    x.parts.every((q) => (q.glyph === undefined ? line(q.d) : !!x.glyph?.[q.glyph])) &&
    Array.isArray(x.eyes) &&
    x.eyes.length > 0
  );
}
