/**
 * Story voice-over: each step (a shape being drawn, or coloured) can have a
 * line of story and a voice. The voice starts with its step, and the shape
 * draws or colours a bit slower or faster so it ends with its voice. A long
 * voice talks on over the next steps; the next step with a voice waits for it.
 * Voices are tied to the shape, so they move with it when the order changes.
 */
import type { AudioClip, Id, ProjectDocument, StoryLine, StorySettings } from '@/types/document';
import { colorOfPaint } from '@/stores/toolStore';
import { drawSchedule, hasDrawAnim } from '../animation/drawAnim';
import { layerShown } from '../document/groups';
import type { ShapeKind } from '../theme/shapes';

export const DEFAULT_STORY: StorySettings = { on: true, lang: 'en', voice: 'kokoro-af_heart', volume: 1, lines: {} };

export const storyOf = (doc: Pick<ProjectDocument, 'story'>): StorySettings => ({ ...DEFAULT_STORY, ...doc.story, lines: doc.story?.lines ?? {} });

/** What a made voice is made from: when the voice or the text changes, it must be made again. */
export const voiceKey = (voice: string, text: string) => `${voice}|${text.trim()}`;

/** Short fingerprint of a text (for the PC voice clip). */
function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

/** The voice id that says a line: the pen and the brush have their own. */
export const voiceOf = (story: Pick<StorySettings, 'voice' | 'talk'>, line?: Pick<StoryLine, 'by'>) => (line?.by === 'pen' && story.talk?.penVoice) || story.voice;
/** Said in the higher, cartoon-like voice (only the picture itself). */
export const cuteLine = (story: Pick<StorySettings, 'talk'>, line?: Pick<StoryLine, 'by'>) => !!story.talk?.on && !!story.talk.cute && line?.by !== 'pen';

/** The voice as it makes lines: for the PC voice, also your clip and liveliness. */
export function voiceTag(story: Pick<StorySettings, 'voice' | 'pc' | 'talk'>, line?: Pick<StoryLine, 'by'>): string {
  const voice = voiceOf(story, line);
  if (!voice.startsWith('pc-')) return cuteLine(story, line) ? `${voice}~cute` : voice;
  return `${voice}~${story.pc?.ref ? hash(story.pc.ref.src) : 'built-in'}~${story.pc?.expressive ?? 0.5}`;
}

/** The line's voice can be used: a recording, or a made voice that matches the text and voice. */
export function voiceReady(story: Pick<StorySettings, 'voice' | 'pc' | 'talk'>, line: StoryLine | undefined): boolean {
  const a = line?.audio;
  if (!a || !(a.length > 0)) return false;
  return a.from === 'mic' || a.from === 'file' || a.key === voiceKey(voiceTag(story, line), line!.text);
}

/** Seconds of voice for a shape's step (0 when there is none or the story is off). */
export function voiceLength(doc: Pick<ProjectDocument, 'story'>, id: Id): number {
  const s = doc.story;
  if (!s || !s.on) return 0;
  const line = s.lines[id];
  return voiceReady(s, line) ? line!.audio!.length : 0;
}

/** The picture itself says the story lines (it has a face and moves). */
export const talkOn = (doc: Pick<ProjectDocument, 'story'>) => !!doc.story?.on && !!doc.story.talk?.on;

/** Where the line of the wrong-colour joke of shape `id` is kept in the story's lines. */
export const jokeKey = (id: Id): Id => `${id}:joke`;
/** Where the answer of the pen (or brush) to line `id` is kept: `id` is a shape or a jokeKey. */
export const penKey = (id: Id): Id => `${id}:pen`;
/** What the pen says before it starts to draw. */
export const PEN_START: Id = 'start:pen';

/**
 * Talking picture: seconds a shape's line takes to say. Before its voice is made,
 * a guess from the length of the text, so the mouth and the moves can be seen already.
 */
export function sayLength(doc: Pick<ProjectDocument, 'story'>, id: Id): number {
  if (!talkOn(doc)) return 0;
  const v = voiceLength(doc, id);
  if (v > 0) return v;
  const text = doc.story!.lines[id]?.text.trim() ?? '';
  return text ? Math.min(7, 0.6 + text.length * 0.08) : 0;
}

/** Small pause after a voice line before the next step. */
export const VOICE_PAD = 0.25;
/** A shape with a voice draws or colours at most this many times slower than usual, to fit its voice (so a long first line does not make a slow start). */
export const VOICE_SLOW = 1.5;
/** ...and at most this many times faster, so a short voice does not leave the shape going on alone. */
export const VOICE_FAST = 3;

export interface StoryStep {
  id: Id;
  layerId: Id;
  phase: 'draw' | 'colour';
  /** When the step starts (the voice starts here). */
  start: number;
  end: number;
  /** Talking picture: when it says this step's line (right after the step; a tickle is said while colouring). */
  say?: { start: number; end: number };
  /** Small black parts the pen fills in at the end of this step. */
  ink?: Id[];
  /** Fill colour of the shape (#rrggbb), for colour steps and the list. */
  colour: string | null;
  name: string;
  /** Guessing game: this colour step asks "what colour?" first. */
  guess?: boolean;
  /** Learn colours: the first time this colour is used (its name shows). */
  learn?: boolean;
  /** Counting: this shape's number among shapes of its colour, and how many. */
  count?: number;
  countOf?: number;
  /** Shapes: this part is the first of its shape. */
  shape?: ShapeKind;
  /** Wrong-colour fun: the silly colour used first. */
  silly?: string;
  /** Talking picture: it says no to the wrong colour (`colour`). `id` is then a jokeKey, not a shape. */
  joke?: boolean;
  /** Talking picture: the pen or the brush says this one. `id` is then a penKey or PEN_START, not a shape. */
  pen?: 'pen' | 'brush';
}

/** The steps that are shapes: without the joke and what the pen says. */
export const shapeSteps = (steps: StoryStep[]) => steps.filter((s) => !s.joke && !s.pen);

/** Every step of every shown draw & colour layer, in time order. */
export function storySteps(doc: ProjectDocument): StoryStep[] {
  const out: StoryStep[] = [];
  for (const lid of doc.layerOrder) {
    const l = doc.layers[lid];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) {
      const o = doc.objects[it.objectId];
      if (!o || !o.visible) continue;
      if (it.jokeSay) out.push({ id: jokeKey(o.id), layerId: lid, phase: 'colour', start: it.pickStart - 0.001, end: it.jokeSay.start, colour: it.sillyColour ?? null, name: o.name, say: it.jokeSay, joke: true });
      const pen = (id: Id, say: { start: number; end: number }, who: 'pen' | 'brush', c: string | null, start = say.start) => out.push({ id, layerId: lid, phase: who === 'pen' ? 'draw' : 'colour', start, end: say.end, colour: c, name: o.name, say, pen: who });
      if (it.intro) pen(PEN_START, it.intro, 'pen', null);
      if (it.jokeReply) pen(penKey(jokeKey(o.id)), it.jokeReply, 'brush', it.sillyColour ?? null, it.pickStart - 0.0005);
      const colour = o.fill.kind === 'none' ? null : colorOfPaint(o.fill, '#888888').toLowerCase();
      if (it.reply) {
        const drew = !l.drawAnim.colourOnly && it.drawEnd > it.drawStart && !(it.fillEnd > it.fillStart && it.reply.start >= it.fillEnd);
        pen(penKey(o.id), it.reply, drew ? 'pen' : 'brush', drew ? null : colour);
      }
      if (!l.drawAnim.colourOnly && it.drawEnd > it.drawStart) out.push({ id: o.id, layerId: lid, phase: 'draw', start: it.drawStart, end: it.drawEnd, colour, name: o.name, shape: it.shape, say: it.say, ink: it.inkAfter?.ids });
      else if (it.fillEnd > it.fillStart && !it.ink) out.push({ id: o.id, layerId: lid, phase: 'colour', start: it.pickStart, end: it.fillEnd, colour, name: o.name, guess: !!it.guess, learn: !!it.hold, count: it.count, countOf: it.countOf, shape: it.shape, silly: it.jokeSay ? undefined : it.sillyColour, say: it.say });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** The story voices as sound clips (not saved in the project: they follow their steps). */
export function storyClips(doc: ProjectDocument): AudioClip[] {
  const s = doc.story;
  if (!s || !s.on) return [];
  const out: AudioClip[] = [];
  for (const st of storySteps(doc)) {
    const line = s.lines[st.id];
    if (!voiceReady(s, line)) continue;
    const a = line.audio!;
    out.push({ id: `story-${st.id}`, name: 'Story', kind: 'voice', src: a.src, length: a.length, start: st.say?.start ?? st.start, duration: a.length, trimStart: 0, volume: s.volume, fadeIn: 0, fadeOut: 0.03, loop: false, muted: false, auto: true });
  }
  return out;
}
