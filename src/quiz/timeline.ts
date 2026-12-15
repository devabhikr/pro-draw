/**
 * The quiz video's timeline: scenes (intro, round cards, questions, outro),
 * when each part of a question happens, which voice lines play, and the
 * sounds. Worked out from the project only, so preview, scrubbing and the
 * exported video always match.
 */
import { OPTION_LETTERS, parseSheet, videoOrder, voiceKey, wordsFor, ENV_RATE, type QuizProject, type QuizQuestion, type Round, type VoiceClip } from './model';

/** Length of a transition (the first part of each scene after the first). */
export const TRANS = 0.5;

/** When the parts of a question happen, in seconds from the scene's start. */
export interface QuestionTimes {
  /** The question card drops in. */
  card: number;
  /** The picture pops in. */
  picture: number;
  /** Option i slides in at `options[i]`. */
  options: number[];
  /** The question voice starts. */
  voice: number;
  /** The timer starts. */
  think: number;
  /** The timer ends and the answer shows. */
  reveal: number;
  /** The answer voice starts. */
  answerVoice: number;
}

interface SceneBase {
  start: number;
  end: number;
}
export type Scene =
  | (SceneBase & { kind: 'intro' })
  | (SceneBase & { kind: 'round'; round: Round; level: number })
  | (SceneBase & { kind: 'question'; q: QuizQuestion; n: number; total: number; times: QuestionTimes; picture: string | null })
  | (SceneBase & { kind: 'outro' });

/** A voice line of the video. */
export interface VoiceLine {
  id: string;
  text: string;
}

/** A sound on the timeline. */
export interface SoundClip {
  src: string;
  start: number;
  volume: number;
  /** Voice lines make the mascot talk and make music quieter. */
  voice?: boolean;
  /** Plays again and again until `until`. */
  loop?: boolean;
  until?: number;
  /** Voice lines: length (s) and loudness over time. */
  length?: number;
  env?: number[];
}

export interface QuizTimeline {
  scenes: Scene[];
  duration: number;
  sounds: SoundClip[];
  questions: QuizQuestion[];
}

/** Every line the voice says, in order. */
export function voiceLines(p: QuizProject, questions = videoOrder(parseSheet(p.sheet).questions)): VoiceLine[] {
  const w = wordsFor(p.voice.lang);
  const lines: VoiceLine[] = [{ id: 'intro', text: w.sayIntro(p.title.trim() || 'Quiz', questions.length) }];
  let last: Round | null = null;
  questions.forEach((q, i) => {
    if (q.round !== last) lines.push({ id: `round-${q.round}`, text: w.sayRound(q.round) });
    last = q.round;
    lines.push({ id: `q${i}`, text: q.question });
    lines.push({ id: `a${i}`, text: w.sayAnswer(OPTION_LETTERS[q.answer], q.options[q.answer]) });
  });
  lines.push({ id: 'outro', text: w.sayOutro });
  return lines;
}

/** The made clip for a line (null when voices are off or it is not made yet). */
export function clipFor(p: QuizProject, text: string): VoiceClip | null {
  if (!p.voice.on) return null;
  return p.voice.lines[voiceKey(p.voice.voice, text)] ?? null;
}

/** A guess of how long reading takes, when there is no voice. */
const readGuess = (text: string) => Math.max(1.6, Math.min(4.5, text.split(/\s+/).filter(Boolean).length * 0.32));

export function questionTimes(nOptions: number, voiceLen: number | null, think: number, answerLen: number | null, text: string): QuestionTimes & { end: number } {
  const card = TRANS * 0.4;
  const picture = card + 0.35;
  const options = Array.from({ length: nOptions }, (_, i) => picture + 0.3 + i * 0.16);
  const voice = card + 0.4;
  const shown = options[nOptions - 1] + 0.4;
  const read = voiceLen ?? readGuess(text);
  const thinkAt = Math.max(shown, voice + read + 0.25);
  const reveal = thinkAt + think;
  const answerVoice = reveal + 0.55;
  const end = reveal + Math.max(2.6, 0.55 + (answerLen ?? 1.4) + 0.75);
  return { card, picture, options, voice, think: thinkAt, reveal, answerVoice, end };
}

const s2 = (v: number) => Math.round(v * 1000) / 1000;

export function buildTimeline(p: QuizProject, pictureOf: (q: QuizQuestion) => string | null): QuizTimeline {
  const questions = videoOrder(parseSheet(p.sheet).questions);
  const w = wordsFor(p.voice.lang);
  const scenes: Scene[] = [];
  const sounds: SoundClip[] = [];
  const think = Math.max(2, Math.min(15, p.thinkTime));
  let t = 0;
  const say = (text: string, at: number) => {
    const c = clipFor(p, text);
    if (c) sounds.push({ src: c.src, start: s2(at), volume: 1, voice: true, length: c.length, env: c.env });
    return c?.length ?? null;
  };
  const sfx = (src: string, at: number, volume = 0.8) => sounds.push({ src, start: s2(at), volume });

  // Intro: title, subscribe button, the mascot says hello.
  {
    const len = say(w.sayIntro(p.title.trim() || 'Quiz', questions.length), 0.5);
    const end = Math.max(4.6, 0.5 + (len ?? 0) + 1);
    scenes.push({ kind: 'intro', start: 0, end });
    sfx('sfx:whoosh', 0.1, 0.6);
    sfx('sfx:pop', INTRO_CLICK, 0.9);
    sfx('sfx:ding', INTRO_CLICK + 0.15, 0.7);
    t = end;
  }
  let last: Round | null = null;
  let level = 0;
  questions.forEach((q, i) => {
    if (q.round !== last) {
      level++;
      const start = t;
      const len = say(w.sayRound(q.round), start + 0.7);
      const end = start + Math.max(2.6, 0.7 + (len ?? 0) + 0.9);
      scenes.push({ kind: 'round', round: q.round, level, start, end });
      sfx('sfx:whoosh', start, 0.7);
      sfx('sfx:tada', start + 0.55, 0.7);
      t = end;
    }
    last = q.round;
    const start = t;
    const qLen = clipFor(p, q.question)?.length ?? null;
    const aText = w.sayAnswer(OPTION_LETTERS[q.answer], q.options[q.answer]);
    const aLen = clipFor(p, aText)?.length ?? null;
    const times = questionTimes(q.options.length, qLen, think, aLen, q.question);
    const picture = pictureOf(q);
    scenes.push({ kind: 'question', q, n: i + 1, total: questions.length, times, picture, start, end: start + times.end });
    sfx('sfx:whoosh', start, 0.55);
    if (picture) sfx('sfx:pop', start + times.picture, 0.7);
    times.options.forEach((o) => sfx('sfx:bubble', start + o, 0.35));
    say(q.question, start + times.voice);
    for (let k = 0; k < think; k++) sfx('sfx:tick', start + times.think + k, k >= think - 3 ? 0.75 : 0.45);
    sfx('sfx:yes', start + times.reveal, 0.85);
    sfx('sfx:sparkle', start + times.reveal + 0.1, 0.5);
    say(aText, start + times.answerVoice);
    t = start + times.end;
  });
  {
    const start = t;
    const len = say(w.sayOutro, start + 0.7);
    const end = start + Math.max(5, 0.7 + (len ?? 0) + 1.6);
    scenes.push({ kind: 'outro', start, end });
    sfx('sfx:whoosh', start, 0.7);
    sfx('sfx:clap', start + 0.6, 0.6);
    t = end;
  }
  if (p.music) sounds.unshift({ src: p.music, start: 0, volume: 0.22, loop: true, until: t });
  return { scenes, duration: s2(t), sounds, questions };
}

/** When the hand clicks Subscribe in the intro (s). */
export const INTRO_CLICK = 2.3;

/** Which scene is on at time t (the last one after the end). */
export function sceneAt(tl: QuizTimeline, t: number): number {
  const { scenes } = tl;
  for (let i = 0; i < scenes.length; i++) if (t < scenes[i].end) return i;
  return scenes.length - 1;
}

/** How loud the voice is at time t (0..1), for the mascot's mouth. */
export function voiceLevel(tl: Pick<QuizTimeline, 'sounds'>, t: number): number {
  for (const s of tl.sounds) {
    if (!s.voice || !s.env || t < s.start || t >= s.start + (s.length ?? 0)) continue;
    return s.env[Math.floor((t - s.start) * ENV_RATE)] ?? 0;
  }
  return 0;
}

/** Is a voice line playing at time t? */
export function talking(tl: Pick<QuizTimeline, 'sounds'>, t: number): boolean {
  return tl.sounds.some((s) => s.voice && t >= s.start && t < s.start + (s.length ?? 0));
}
