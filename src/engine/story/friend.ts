/**
 * Talking picture: the pen (or the brush, while colouring) is the picture's friend.
 * It says hello at the start and answers some of the lines. This file works out, from
 * the time alone, when it is on the page and where; theme/friend.ts draws it.
 */
import type { Id, ProjectDocument, Vec2 } from '@/types/document';
import { drawAnimTotal } from '../animation/drawAnim';
import { outlinesFromStart } from '../theme/style';
import { themeOf } from '../theme/theme';
import { PEN_START, sayLength, storySteps, talkOn } from './story';

/** Seconds of the show (a spin and two jumps) after the picture is done and has said its last line. */
export const TALK_SHOW = 3.2;
/** Seconds the pen takes to pop up and to go down again. */
export const POP_UP = 0.45;
export const POP_DOWN = 0.3;

export interface FriendTurn {
  id: Id;
  who: 'pen' | 'brush';
  /** The paint on the brush (null: the pen). */
  colour: string | null;
  /** On the page from `from` to `until`; talks from `start` to `end`. */
  from: number;
  start: number;
  end: number;
  until: number;
  /** Seconds the words take. */
  said: number;
  env?: number[];
  /** hello: big, on the empty page. sorry: after the wrong colour. show: dances along at the end. */
  as: 'hello' | 'answer' | 'sorry' | 'show';
}

const cache = new WeakMap<object, { doc: ProjectDocument; turns: FriendTurn[] }>();

/** Every time the pen or the brush talks. */
export function friendTurns(doc: ProjectDocument): FriendTurn[] {
  if (!talkOn(doc)) return [];
  const story = doc.story!;
  const hit = cache.get(story);
  if (hit && hit.doc.objects === doc.objects && hit.doc.layers === doc.layers && hit.doc.theme === doc.theme && hit.doc.style === doc.style) return hit.turns;
  const steps = storySteps(doc);
  const turns = steps
    .filter((s) => s.pen)
    .map((s): FriendTurn => {
      const { start, end } = s.say!;
      const as = s.id === PEN_START ? 'hello' : s.id.includes(':joke') ? 'sorry' : 'answer';
      return { id: s.id, who: s.pen!, colour: s.colour, from: start - (as === 'hello' ? 0.6 : 0.3), start, end, until: end + POP_DOWN, said: sayLength(doc, s.id), env: story.lines[s.id]?.audio?.env, as };
    })
    .sort((a, b) => a.start - b.start);
  if (turns.length) {
    const total = drawAnimTotal(doc);
    const last = steps.filter((s) => !s.pen && !s.joke).pop();
    turns.push({ id: '', who: last?.phase === 'draw' ? 'pen' : 'brush', colour: last?.phase === 'draw' ? null : (last?.colour ?? null), from: total + 0.2, start: Infinity, end: Infinity, until: Infinity, said: 0, as: 'show' });
  }
  cache.set(story, { doc, turns });
  return turns;
}

export const friendAt = (doc: ProjectDocument, t: number): FriendTurn | null => friendTurns(doc).find((x) => t >= x.from && t < x.until) ?? null;

/** Where it stands (its foot, on the bottom edge) and how many px one unit of its drawing is. */
export function friendSpot(doc: ProjectDocument, turn: FriendTurn): Vec2 & { size: number; side: 1 | -1 } {
  const { width: W, height: H } = doc.canvas;
  const size = Math.min(H, W * 1.6) / 1100;
  // On an empty page it says hello big, in the middle.
  if (turn.as === 'hello' && !outlinesFromStart(doc) && !themeOf(doc).dashed) return { x: W / 2, y: H, size: size * 1.7, side: 1 };
  // Beside the colour box, not on it.
  const side = themeOf(doc).boxPlace === 'right' ? -1 : 1;
  return { x: W * (0.5 + side * 0.33), y: H, size, side };
}

/** Where the picture looks while its friend talks (-1..1 each way); null when it does not. */
export function friendLook(doc: ProjectDocument, t: number): Vec2 | null {
  const turn = friendAt(doc, t);
  return turn && turn.as !== 'show' && turn.as !== 'hello' ? { x: friendSpot(doc, turn).side * 0.75, y: 0.55 } : null;
}

/** When it pops up (for the little sound). */
export const friendPops = (doc: ProjectDocument): number[] => friendTurns(doc).filter((x) => x.as !== 'show').map((x) => x.from + 0.1);
