/**
 * Talking picture, the story part: the app joins the picture's shapes into a few
 * numbered steps, writes a prompt (and draws a numbered picture, see
 * talkPicture.ts) for any AI chat, and reads the AI's answer back.
 *
 * The app calls no AI itself; the person copies and pastes.
 */
import type { Feeling, Id, PathObject, ProjectDocument, StorySettings, TalkSettings } from '@/types/document';
import { insideRings, objectRings, outlineLength, pointAlong, type Ring } from '../animation/drawAnim';
import { worldBounds } from '../selection/geometry';
import { storySteps } from './story';
import { colourName } from './templates';

export const FEELINGS: { value: Feeling; label: string }[] = [
  { value: 'happy', label: '😊 Happy' },
  { value: 'scared', label: '😱 Scared' },
  { value: 'angry', label: '😠 Angry' },
  { value: 'ticklish', label: '😂 Ticklish' },
];

export const NATURES: { value: string; label: string; prompt: string }[] = [
  { value: 'scared', label: 'Scared but cute', prompt: 'scared of everything, but very cute' },
  { value: 'playful', label: 'Playful', prompt: 'happy, playful and a little naughty' },
  { value: 'grumpy', label: 'Grumpy but funny', prompt: 'grumpy and always complaining, in a funny way' },
  { value: 'lazy', label: 'Lazy', prompt: 'lazy and sleepy, wants to go back to bed' },
  { value: 'proud', label: 'Show-off', prompt: 'a show-off that thinks it is the most beautiful thing in the world' },
];

type Step = TalkSettings['steps'][number];

/** Most steps the AI writes for, so the picture does not talk all the time. */
export const MAX_DRAW = 7;
export const MAX_COLOUR = 5;

const area = (o: PathObject) => {
  const b = worldBounds(o);
  return Math.max(1, (b.maxX - b.minX) * (b.maxY - b.minY));
};

/** Joins the smallest neighbours (in drawing order, same colours first) until at most `max` groups are left. */
function join(ids: Id[], size: (id: Id) => number, max: number, colour: (id: Id) => string = () => ''): Id[][] {
  const groups = ids.map((id) => ({ ids: [id], n: size(id) }));
  const cost = (i: number) => (groups[i].n + groups[i + 1].n) * (colour(groups[i].ids[0]) === colour(groups[i + 1].ids[0]) ? 0.35 : 1);
  while (groups.length > max) {
    let at = 0;
    for (let i = 1; i < groups.length - 1; i++) if (cost(i) < cost(at)) at = i;
    const [b] = groups.splice(at + 1, 1);
    groups[at] = { ids: [...groups[at].ids, ...b.ids], n: groups[at].n + b.n };
  }
  return groups.map((g) => g.ids);
}

const solid = (o: PathObject | undefined) => (o?.fill.kind === 'solid' ? o.fill.color : '');

/** Black parts the pen fills in during a drawing step. */
export const inkOf = (doc: ProjectDocument, ids: Id[]): Id[] => storySteps(doc).filter((s) => s.phase === 'draw' && ids.includes(s.id)).flatMap((s) => s.ink ?? []);

/** The numbered steps for the AI: the picture's steps in order, small ones joined. */
export function talkSteps(doc: ProjectDocument): Step[] {
  const all = storySteps(doc);
  const page = Math.sqrt(doc.canvas.width * doc.canvas.height);
  const drawn = join(all.filter((s) => s.phase === 'draw').map((s) => s.id), (id) => outlineLength(doc.objects[id]) / page, MAX_DRAW);
  const coloured = join(all.filter((s) => s.phase === 'colour').map((s) => s.id), (id) => Math.sqrt(area(doc.objects[id])) / page, drawn.length ? MAX_COLOUR : MAX_DRAW + MAX_COLOUR, (id) => solid(doc.objects[id]));
  return [...drawn.map((ids): Step => ({ phase: 'draw', ids })), ...coloured.map((ids): Step => ({ phase: 'colour', ids }))];
}

/** The shapes of a step, biggest first. */
export const bySize = (doc: ProjectDocument, ids: Id[]): PathObject[] =>
  ids.map((id) => doc.objects[id]).filter(Boolean).sort((a, b) => area(b) - area(a));

/** "colour blue, red" for a step in lists. */
export function stepName(doc: ProjectDocument, s: Step, lang: 'en' | 'hi' = 'en'): string {
  if (s.phase === 'draw') {
    const black = inkOf(doc, s.ids).length;
    return `draw ${s.ids.length} line${s.ids.length > 1 ? 's' : ''}${black ? ` and fill ${black} black part${black > 1 ? 's' : ''}` : ''}`;
  }
  const names = [...new Set(s.ids.map((id) => solid(doc.objects[id])).filter(Boolean).map((c) => colourName(c, lang)))];
  return `colour ${names.slice(0, 3).join(', ') || 'in'}`;
}

/** The whole prompt to paste into an AI chat, together with the numbered picture. */
export function talkPrompt(doc: ProjectDocument, talk: Pick<TalkSettings, 'what' | 'nature' | 'steps'>, lang: StorySettings['lang']): string {
  const nature = NATURES.find((n) => n.value === talk.nature)?.prompt ?? talk.nature;
  const draws = talk.steps.filter((s) => s.phase === 'draw').length;
  const n = talk.steps.length;
  const list = talk.steps.map((s, i) => `Step ${i + 1}: ${stepName(doc, s)}`).join('\n');
  const colourFrom = draws + 1;
  return `I make funny drawing videos for small kids. A pen draws my picture step by step, then a brush colours it. The picture gets eyes and a mouth, and it TALKS while it is being made.

LOOK AT THE IMAGE I ATTACHED. It has two parts:
${draws ? `- "DRAW": the lines. Each number is a step, with its lines in the same colour as the number.\n` : ''}- "COLOUR": the finished picture. Each number is a colouring step. The edges have a ruler from 0 to 100.

THE PICTURE: ${talk.what.trim() || 'look at the image'}
ITS NATURE: ${nature}
LANGUAGE OF THE LINES: ${lang === 'hi' ? 'simple spoken Hindi, in Devanagari letters' : 'simple English'}

THE STEPS:
${list}

WRITE THIS:
1. PLACE: where the two eyes and the mouth go, on the ruler of the "COLOUR" part (x from the left, y from the top). If the picture already has eyes and a mouth, give exactly their places. If not, choose the best place for a cute face on the biggest part. Also how wide one eye is and how wide the mouth is, in the same ruler numbers.
2. ORDER: a better step order, like a person draws. The part with the face comes FIRST (the picture can only talk when its face is there), then the other big parts, small details last.${draws && draws < n ? ` Drawing steps (1 to ${draws}) come first, then colouring steps (${colourFrom} to ${n}).` : ''} Use every number once.
3. LINES: one short line for each step, in your new order. The picture says it right AFTER that step.

RULES FOR THE LINES
- At most 8 words. Funny, for kids of 3 to 7 years. The picture talks to the pen, the brush or the kids.
- First find out what each step really is (wheel, leaf, roof) and talk about that part. The parts of later steps are not there yet, so it can ask for them ("Where are my wheels?").
- One feeling for each line. Use only these 4 words: happy, scared, angry, ticklish. Use ticklish only for colouring steps (the brush tickles).
- Make it one small story, with a happy last line.
- Nothing really scary, no bad words. No emojis.

ANSWER ONLY LIKE THIS, NOTHING ELSE (the numbers are an example):
EYES: 38,40 and 58,40
EYE SIZE: 12
MOUTH: 48,55
MOUTH SIZE: 20
ORDER: ${example(n, draws)}
1 | body | scared | line
2 | wheels | happy | line`;
}

/** An example order with one swap, so the AI sees it may change it. */
function example(n: number, draws: number): string {
  const a = Array.from({ length: n }, (_, i) => i + 1);
  if (draws > 2) [a[1], a[2]] = [a[2], a[1]];
  return a.join(', ');
}

export interface Place {
  /** 0..1 of the page. */
  x: number;
  y: number;
}

export interface TalkAnswer {
  eyes: [Place, Place] | null;
  mouth: Place | null;
  /** Width of one eye and of the mouth, 0..1 of the page width. */
  eyeSize: number | null;
  mouthSize: number | null;
  /** Step numbers in the new order (1 = first), or null. */
  order: number[] | null;
  lines: { step: number; name: string; feel: Feeling; text: string }[];
}

const FEEL_WORDS: [Feeling, RegExp][] = [
  ['ticklish', /tickl|giggl|laugh|गुदगुद|हँस|हंस/i],
  ['scared', /scare|afraid|fear|worr|nervous|shock|surpris|sad|cry|डर|उदास|हैरान/i],
  ['angry', /ang(?:ry|er)|grump|mad\b|annoy|irritat|गुस्स|ग़ुस्स|नाराज/i],
  ['happy', /happ|joy|excit|proud|calm|love|cute|खुश|ख़ुश/i],
];
const feelOf = (s: string): Feeling | null => FEEL_WORDS.find(([, re]) => re.test(s))?.[0] ?? null;

/** ०१२ → 012 */
const digits = (s: string) => s.replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x966));

/** Reads the AI's answer (with or without a code box, a table, bold text…). Throws when there are no lines in it. */
export function readTalkAnswer(answer: string, steps: number): TalkAnswer {
  const out: TalkAnswer = { eyes: null, mouth: null, eyeSize: null, mouthSize: null, order: null, lines: [] };
  const nums = (s: string) => (s.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  const place = (x: number, y: number): Place | null => (x >= 0 && x <= 100 && y >= 0 && y <= 100 ? { x: x / 100, y: y / 100 } : null);
  const size = (s: string) => {
    const [v] = nums(s);
    return v > 0 && v <= 80 ? v / 100 : null;
  };
  const seen = new Set<number>();
  for (const raw of answer.replace(/\r/g, '').split('\n')) {
    const row = digits(raw).replace(/\*\*|__|`/g, '').replace(/[｜¦]/g, '|').replace(/^[\s>•\-*]+(?=\S)/, '').trim();
    const key = /^(eye size|eyes?|mouth size|mouth|order)\s*[:=]\s*(.+)$/i.exec(row);
    if (key) {
      const v = nums(key[2]);
      switch (key[1].toLowerCase()) {
        case 'eye size':
          out.eyeSize = size(key[2]);
          break;
        case 'mouth size':
          out.mouthSize = size(key[2]);
          break;
        case 'mouth':
          if (v.length >= 2) out.mouth = place(v[0], v[1]);
          break;
        case 'order': {
          const list = [...new Set(v)].filter((n) => Number.isInteger(n) && n >= 1 && n <= steps);
          if (list.length > 1) out.order = list;
          break;
        }
        default:
          if (v.length >= 4) {
            const a = place(v[0], v[1]);
            const b = place(v[2], v[3]);
            if (a && b) out.eyes = a.x <= b.x ? [a, b] : [b, a];
          }
      }
      continue;
    }
    const cells = row.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
    if (cells.length < 3) continue;
    const step = Number(/^(?:step\s*)?(\d+)\D*$/i.exec(cells[0])?.[1]);
    if (!step || step > steps || seen.has(step)) continue;
    // number | name | feeling | line; the name may be missing.
    const at = cells.length > 3 && feelOf(cells[2]) ? 2 : feelOf(cells[1]) && cells.length === 3 ? 1 : 2;
    const text = (cells.length > 3 || at === 1 ? cells.slice(at + 1).join(' ') : cells[2]).replace(/^["“”']+|["“”']+$/g, '').trim();
    if (!text || /^line$/i.test(text)) continue;
    seen.add(step);
    out.lines.push({ step, name: at === 2 ? cells[1] : '', feel: feelOf(cells[at] ?? '') ?? 'happy', text: text.slice(0, 200) });
  }
  if (!out.lines.length) throw new Error('No talking lines found. Copy the whole AI answer, with rows like "1 | body | happy | Hello!".');
  return out;
}

export interface FacePlan {
  /** Centres and widths in page px. */
  eyes: [{ x: number; y: number }, { x: number; y: number }];
  eye: number;
  mouth: { x: number; y: number };
  mouthWidth: number;
}

/** Eyes and mouth in page px. What the answer leaves out is put on the biggest part of the picture. */
export function facePlan(doc: ProjectDocument, a: Pick<TalkAnswer, 'eyes' | 'mouth' | 'eyeSize' | 'mouthSize'>, steps: Step[]): FacePlan {
  const { width: W, height: H } = doc.canvas;
  const px = (p: Place) => ({ x: p.x * W, y: p.y * H });
  const big = bySize(doc, steps.flatMap((s) => s.ids)).find((o) => area(o) < W * H * 0.8);
  const b = big ? worldBounds(big) : { minX: W * 0.3, minY: H * 0.3, maxX: W * 0.7, maxY: H * 0.7 };
  const bw = b.maxX - b.minX;
  const bh = b.maxY - b.minY;
  const r = Math.min(bw, bh);
  const mid = { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
  let eyes = a.eyes?.map(px) as FacePlan['eyes'] | undefined;
  const mouthAt = a.mouth ? px(a.mouth) : null;
  eyes ??= [
    { x: (mouthAt?.x ?? mid.x) - r * 0.17, y: (mouthAt?.y ?? mid.y + r * 0.12) - r * 0.26 },
    { x: (mouthAt?.x ?? mid.x) + r * 0.17, y: (mouthAt?.y ?? mid.y + r * 0.12) - r * 0.26 },
  ];
  const gap = Math.max(W * 0.02, Math.hypot(eyes[1].x - eyes[0].x, eyes[1].y - eyes[0].y));
  // The two eyes never touch, however big the AI wants them.
  const eye = Math.min(gap * 0.94, Math.max(gap * 0.45, a.eyeSize ? a.eyeSize * W : gap * 0.7));
  const mouth = mouthAt ?? { x: (eyes[0].x + eyes[1].x) / 2, y: (eyes[0].y + eyes[1].y) / 2 + gap * 0.9 };
  const mouthWidth = Math.min(gap * 1.6, Math.max(gap * 0.5, a.mouthSize ? a.mouthSize * W : gap * 0.85));
  return { eyes, eye, mouth, mouthWidth };
}

/**
 * Step numbers (1 = first) that make the part the face sits on, so they can be drawn first:
 * the lines that run along the edge of the smallest coloured part under the face (a wall is
 * often traced as two or three lines). Two of eyes and mouth are enough: one eye may be over
 * a door. Empty when there is no such part.
 */
export function faceSteps(doc: ProjectDocument, f: FacePlan, steps: Step[]): number[] {
  const { width: W, height: H } = doc.canvas;
  const at = [...f.eyes, f.mouth];
  const outer = (o: PathObject) => objectRings(o)[0]?.pts ?? [];
  const host = Object.values(doc.objects)
    .filter((o) => !o.sticker && o.visible && o.fill.kind !== 'none' && area(o) < W * H * 0.8 && at.filter((p) => insideRings([outer(o)], p)).length >= 2)
    .sort((a, b) => area(a) - area(b))[0];
  if (!host) return [];
  const own = steps.findIndex((s) => s.phase === steps[0].phase && s.ids.includes(host.id));
  if (own >= 0) return [own + 1];
  const ring = objectRings(host)[0];
  const edge = Array.from({ length: 80 }, (_, i) => pointAlong(ring, i / 80));
  const near = Math.min(W, H) * 0.02;
  const along = (lines: Ring[], p: Point) => lines.some((l) => l.pts.some((q, i) => segmentDistance(p, l.pts[Math.max(0, i - 1)], q) < near));
  const mid = { x: (at[0].x + at[1].x + at[2].x) / 3, y: (at[0].y + at[1].y + at[2].y) / 3 };
  const xs = (pts: Point[]) => pts.map((p) => p.x);
  const ys = (pts: Point[]) => pts.map((p) => p.y);
  // Edge on every side of the face: it no longer floats on an empty page.
  const holds = (pts: Point[]) => Math.min(...xs(pts)) < mid.x && Math.max(...xs(pts)) > mid.x && Math.min(...ys(pts)) < mid.y && Math.max(...ys(pts)) > mid.y;
  const parts = steps
    .map((s, i) => ({ n: i + 1, s }))
    .filter(({ s }) => s.phase === 'draw')
    .map(({ n, s }) => {
      const lines = s.ids.flatMap((id) => (doc.objects[id] ? objectRings(doc.objects[id]) : []));
      return { n, on: edge.filter((p) => along(lines, p)) };
    })
    .filter(({ on }) => on.length > edge.length * 0.12)
    .sort((a, b) => b.on.length - a.on.length);
  // One step that is enough by itself, so the picture talks early; else the longest ones together.
  const alone = parts.find(({ on }) => holds(on));
  if (alone) return [alone.n];
  const out: number[] = [];
  const seen: Point[] = [];
  for (const { n, on } of parts.slice(0, 3)) {
    out.push(n);
    seen.push(...on);
    if (holds(seen)) break;
  }
  return out;
}

type Point = { x: number; y: number };

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - dx * k, p.y - a.y - dy * k);
}

/** The picture's own eyes and mouth: shapes that lie (almost) wholly under the new ones. */
export function ownFace(doc: ProjectDocument, f: FacePlan, ids: Id[]): Id[] {
  const spots = [
    ...f.eyes.map((e) => ({ ...e, rx: f.eye * 0.75, ry: f.eye * 0.95 })),
    { ...f.mouth, rx: f.mouthWidth * 0.75, ry: f.mouthWidth * 0.5 },
  ];
  return ids.filter((id) => {
    const o = doc.objects[id];
    if (!o) return false;
    const b = worldBounds(o);
    return spots.some((s) => b.minX >= s.x - s.rx && b.maxX <= s.x + s.rx && b.minY >= s.y - s.ry && b.maxY <= s.y + s.ry);
  });
}
