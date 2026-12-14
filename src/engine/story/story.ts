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

/** The voice as it makes lines: for the PC voice, also your clip and liveliness. */
export function voiceTag(story: Pick<StorySettings, 'voice' | 'pc'>): string {
  if (!story.voice.startsWith('pc-')) return story.voice;
  return `${story.voice}~${story.pc?.ref ? hash(story.pc.ref.src) : 'built-in'}~${story.pc?.expressive ?? 0.5}`;
}

/** The line's voice can be used: a recording, or a made voice that matches the text and voice. */
export function voiceReady(story: Pick<StorySettings, 'voice' | 'pc'>, line: StoryLine | undefined): boolean {
  const a = line?.audio;
  if (!a || !(a.length > 0)) return false;
  return a.from === 'mic' || a.from === 'file' || a.key === voiceKey(voiceTag(story), line!.text);
}

/** Seconds of voice for a shape's step (0 when there is none or the story is off). */
export function voiceLength(doc: Pick<ProjectDocument, 'story'>, id: Id): number {
  const s = doc.story;
  if (!s || !s.on) return 0;
  const line = s.lines[id];
  return voiceReady(s, line) ? line!.audio!.length : 0;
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
}

/** Every step of every shown draw & colour layer, in time order. */
export function storySteps(doc: ProjectDocument): StoryStep[] {
  const out: StoryStep[] = [];
  for (const lid of doc.layerOrder) {
    const l = doc.layers[lid];
    if (!hasDrawAnim(l) || !layerShown(doc, l)) continue;
    for (const it of drawSchedule(doc, l).items) {
      const o = doc.objects[it.objectId];
      if (!o || !o.visible) continue;
      const colour = o.fill.kind === 'none' ? null : colorOfPaint(o.fill, '#888888').toLowerCase();
      if (!l.drawAnim.colourOnly && it.drawEnd > it.drawStart) out.push({ id: o.id, layerId: lid, phase: 'draw', start: it.drawStart, end: it.drawEnd, colour, name: o.name, shape: it.shape });
      else if (it.fillEnd > it.fillStart && !it.ink) out.push({ id: o.id, layerId: lid, phase: 'colour', start: it.pickStart, end: it.fillEnd, colour, name: o.name, guess: !!it.guess, learn: !!it.hold, count: it.count, countOf: it.countOf, shape: it.shape, silly: it.sillyColour });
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
    out.push({ id: `story-${st.id}`, name: 'Story', kind: 'voice', src: a.src, length: a.length, start: st.start, duration: a.length, trimStart: 0, volume: s.volume, fadeIn: 0, fadeOut: 0.03, loop: false, muted: false, auto: true });
  }
  return out;
}
