/** Undoable edits to the story voice-over: lines, voices and recordings. */
import type { Id, ProjectDocument, StoryLine, StorySettings } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { toast } from '@/stores/uiStore';
import { storyOf, storySteps, talkOn, voiceKey, voiceReady, voiceTag } from '@/engine/story/story';
import { templateLines } from '@/engine/story/templates';
import { picturePause } from '@/engine/animation/drawAnim';
import { pictureAnswer } from '@/engine/theme/picture';
import { loadSource, loudness, readAudioBlob } from '@/services/audio/audioSources';
import { CUTE_PITCH, defaultVoice, speak, voiceInfo, wavBlob, type Progress } from '@/services/story/piper';
import { findLineStarts, parsePlainLines, parseScript, placeScript, trimQuiet, type ScriptLine } from '@/engine/story/script';
import type { EditedVoice, VoiceMark } from '@/engine/story/voiceEdit';
import { fitToAnimation, growTimeline } from './commands';

const doc = () => documentStore.getState().doc;

function setStory(label: string, fn: (s: StorySettings, d: ProjectDocument) => StorySettings) {
    documentStore.getState().apply(label, (d) => {
    const next = { ...d, story: fn(storyOf(d), d) };
    // A talking picture waits for every line, so its video gets shorter too when the real voices are shorter than guessed.
    return talkOn(next) ? fitToAnimation(next) : growTimeline(next);
  });
}

const withLine = (s: StorySettings, id: Id, line: StoryLine | null): StorySettings => {
  const lines = { ...s.lines };
  if (line) lines[id] = line;
  else delete lines[id];
  return { ...s, lines };
};

/** Lines from the templates for every step; lines you wrote yourself stay. */
function filled(s: StorySettings, d: ProjectDocument): StorySettings {
  const gp = picturePause(d);
  const made = templateLines(storySteps(d), d.name, s.lang, gp ? { pictureAt: gp.at, answer: pictureAnswer(d) } : {});
  const lines: Record<Id, StoryLine> = {};
  for (const [id, line] of Object.entries(s.lines)) if (line.own || line.audio?.from === 'mic' || line.audio?.from === 'file') lines[id] = line;
  for (const [id, text] of made) if (!lines[id]) lines[id] = { ...s.lines[id], text, own: false };
  return { ...s, lines };
}

export function setStoryOn(on: boolean) {
  setStory(on ? 'Story voice on' : 'Story voice off', (s, d) => {
    const next = { ...s, on };
    return on && !Object.keys(s.lines).length ? filled(next, d) : next;
  });
}

export function setStoryVolume(volume: number) {
  setStory('Story volume', (s) => ({ ...s, volume: Math.max(0, Math.min(2, volume)) }));
}

/** New language: its first voice, and fresh ready-made lines (your own lines stay). */
export function setStoryLang(lang: StorySettings['lang']) {
  setStory('Story language', (s, d) => filled({ ...s, lang, voice: voiceInfo(s.voice)?.engine === 'pc' ? `pc-${lang}` : voiceInfo(s.voice)?.lang === lang ? s.voice : defaultVoice(lang) }, d));
}

export function setStoryVoice(voice: string) {
  setStory('Story voice', (s) => ({ ...s, voice }));
}

/** Puts fun ready-made lines on the steps (lines you wrote stay). */
export function fillStoryLines() {
  setStory('Fill story lines', filled);
}

/** Your own text for a step (empty text removes the line). */
export function setLineText(id: Id, text: string) {
  const cur = storyOf(doc()).lines[id];
  if ((cur?.text ?? '') === text) return;
  setStory('Story line', (s) => {
    const old = s.lines[id];
    if (!text.trim() && old?.audio?.from !== 'mic' && old?.audio?.from !== 'file') return withLine(s, id, null);
    return withLine(s, id, { ...old, text, own: true });
  });
}

/** Removes a step's voice (the text stays). */
export function clearLineVoice(id: Id) {
  setStory('Remove story voice', (s) => {
    const old = s.lines[id];
    if (!old) return s;
    const rest: StoryLine = { ...old };
    delete rest.audio;
    return withLine(s, id, rest.text.trim() ? rest : null);
  });
}

/** Your own recorded voice for a step. */
export async function setLineRecording(id: Id, rec: { src: string; length: number }) {
  const env = loudness(await loadSource(rec.src));
  setStory('Record story voice', (s) => withLine(s, id, { text: s.lines[id]?.text ?? '', own: s.lines[id]?.own, audio: { src: rec.src, length: rec.length, from: 'mic', env } }));
}

/** Your voice clip for the PC voice to copy (kept as a short WAV), or null to use its built-in voice. */
export async function setPcRef(clip: { src: string } | null) {
  let ref: { src: string; length: number } | undefined;
  if (clip) {
    const buf = await loadSource(clip.src);
    const rate = buf.sampleRate;
    const n = Math.min(buf.length, Math.round(rate * 15));
    const mono = new Float32Array(n);
    for (let c = 0; c < buf.numberOfChannels; c++) {
      const d = buf.getChannelData(c);
      for (let i = 0; i < n; i++) mono[i] += d[i] / buf.numberOfChannels;
    }
    let peak = 0;
    for (const x of mono) peak = Math.max(peak, Math.abs(x));
    if (peak < 0.01) throw new Error('The clip is silent. Please record again, a bit closer to the microphone.');
    for (let i = 0; i < n; i++) mono[i] *= 0.9 / peak;
    ref = await readAudioBlob(wavBlob(mono, rate));
    if (ref.length < 3) throw new Error('The clip is too short. Please talk for about 10 seconds.');
  }
  setStory(clip ? 'PC voice clip' : 'Remove PC voice clip', (s) => ({ ...s, pc: { ...s.pc, ref } }));
}

export function setPcExpressive(expressive: number) {
  setStory('PC voice style', (s) => ({ ...s, pc: { ...s.pc, expressive } }));
}

/** Steps whose line has text but no voice that matches it. */
export function linesNeedingVoice(d: ProjectDocument = doc()): Id[] {
  const s = storyOf(d);
  return storySteps(d)
    .map((st) => st.id)
    .filter((id) => {
      const l = s.lines[id];
      return !!l?.text.trim() && !voiceReady(s, l);
    });
}

let busy = false;

/**
 * Makes the voice for every line that needs one, with the free voice in the
 * browser. The first time it downloads the voice. All the new voices are one undo step.
 */
export async function makeVoices(onProgress?: (msg: string, frac: number) => void): Promise<number> {
  if (busy) return 0;
  busy = true;
  try {
    const d = doc();
    const s = storyOf(d);
    const ids = linesNeedingVoice(d);
    if (!ids.length) {
      toast('Every line already has its voice.', 'info');
      return 0;
    }
    const made: Record<Id, StoryLine['audio']> = {};
    const pc = voiceInfo(s.voice)?.engine === 'pc';
    const tag = voiceTag(s);
    const dl: Progress = (loaded, total) => onProgress?.(`Getting the voice (one time only): ${Math.round(loaded / 1048576)} of ${Math.round(total / 1048576)} MB`, total ? loaded / total : 0);
    for (let i = 0; i < ids.length; i++) {
      const text = s.lines[ids[i]].text;
      onProgress?.(`Making voice ${i + 1} of ${ids.length}${pc ? ' on your PC (this can take a while)' : ''}…`, i / ids.length);
      const wav = await speak(s.voice, text, i === 0 ? dl : undefined, pc ? { ref: s.pc?.ref?.src, expressive: s.pc?.expressive } : undefined, s.talk?.on && s.talk.cute ? CUTE_PITCH : 1);
      const { src, length } = await readAudioBlob(wav);
      made[ids[i]] = { src, length, from: 'voice', key: voiceKey(tag, text), env: loudness(await loadSource(src)) };
    }
    onProgress?.('Done', 1);
    setStory('Make story voices', (cur) => {
      const lines = { ...cur.lines };
      for (const [id, audio] of Object.entries(made)) {
        const l = lines[id];
        // Only when the text did not change while the voices were being made.
        if (l && audio && audio.key === voiceKey(voiceTag(cur), l.text)) lines[id] = { ...l, audio };
      }
      return { ...cur, lines };
    });
    return ids.length;
  } finally {
    busy = false;
  }
}

/** Mono copy of a sound at a lower rate (keeps the project small). */
function monoAt(buf: AudioBuffer, rate: number): Float32Array {
  const src = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < buf.length; i++) src[i] += d[i] / buf.numberOfChannels;
  }
  if (buf.sampleRate === rate) return src;
  const k = buf.sampleRate / rate;
  const out = new Float32Array(Math.floor(buf.length / k));
  for (let i = 0; i < out.length; i++) {
    // Average the samples this one stands for (a simple low-pass), then pick.
    const a = Math.floor(i * k);
    const b = Math.max(a + 1, Math.min(buf.length, Math.floor((i + 1) * k)));
    let sum = 0;
    for (let j = a; j < b; j++) sum += src[j];
    out[i] = sum / (b - a);
  }
  return out;
}

const PIECE_RATE = 24000;

/** Your voice file as one mono voice to edit (no marks yet). */
export async function loadVoiceForEdit(src: string): Promise<EditedVoice> {
  return { pcm: monoAt(await loadSource(src), PIECE_RATE), rate: PIECE_RATE, marks: [] };
}

/**
 * Where each line of the script starts in the voice: the times you wrote, or (with no times)
 * found by the pauses in the voice. `missed` = lines that found no place.
 */
export function findVoiceMarks(v: EditedVoice, script: string): { marks: VoiceMark[]; missed: number } {
  const timed: ScriptLine[] = parseScript(script);
  if (timed.length) return { marks: timed.map(({ start, text, step }) => ({ start, text, step })), missed: 0 };
  // No times written: the app finds where each line starts by the pauses in the voice.
  const plain = parsePlainLines(script);
  if (!plain.length) throw new Error('Write one line for each step (times are not needed).');
  const starts = findLineStarts(v.pcm, v.rate, plain.map((l) => l.text.length));
  if (!starts.length) throw new Error('No voice was heard in that file.');
  return { marks: starts.map((start, i) => ({ ...plain[i], start })), missed: plain.length - starts.length };
}

/** Which step each mark goes on (same rule as when the voice is put on the steps). -1: none. */
export function markSteps(v: EditedVoice): number[] {
  const steps = storySteps(doc());
  const { pieces } = placeScript(v.marks, steps, v.pcm.length / v.rate);
  return v.marks.map((m) => pieces.find((p) => p.start === m.start && p.text === m.text)?.step ?? -1);
}

/**
 * Cuts the (edited) voice at its marks and puts each piece on its step (the step then
 * waits for it). One undo step. Lines with a step number go to that step; the rest go
 * to the draw steps in order.
 */
export async function applyEditedVoice(v: EditedVoice, missed = 0): Promise<{ placed: number; unused: number }> {
  const d = doc();
  const steps = storySteps(d);
  if (!steps.length) throw new Error('This picture has no steps yet.');
  const { pcm, rate } = v;
  const { pieces, unused } = placeScript(v.marks, steps, pcm.length / rate);
  if (!pieces.length) throw new Error('The script times are after the end of the voice file.');
  const made: Record<Id, StoryLine> = {};
  for (const p of pieces) {
    const [a, b] = trimQuiet(pcm, rate, Math.round(p.start * rate), Math.min(pcm.length, Math.round(p.end * rate)));
    if (b - a < rate * 0.1) continue;
    const { src, length } = await readAudioBlob(wavBlob(pcm.slice(a, b), rate));
    made[steps[p.step].id] = { text: p.text, own: true, feel: storyOf(d).lines[steps[p.step].id]?.feel, audio: { src, length, from: 'file', env: loudness(await loadSource(src)) } };
  }
  setStory('Use my voice file', (s) => {
    // Pieces from an older voice file are replaced, and ready-made lines with no voice go
    // (so only your voice talks). Your own lines and recordings stay.
    const kept: Record<Id, StoryLine> = {};
    for (const [id, l] of Object.entries(s.lines)) if (l.audio?.from !== 'file' && (l.own || l.audio)) kept[id] = l;
    return { ...s, on: true, lines: { ...kept, ...made } };
  });
  return { placed: Object.keys(made).length, unused: unused + missed + pieces.length - Object.keys(made).length };
}

/** Your own voice file and its script, straight onto the steps (no editing). */
export async function applyVoiceFile(voice: { src: string }, script: string): Promise<{ placed: number; unused: number }> {
  const v = await loadVoiceForEdit(voice.src);
  const { marks, missed } = findVoiceMarks(v, script);
  return applyEditedVoice({ ...v, marks }, missed);
}

/** Removes every piece that came from your voice file. */
export function clearVoiceFile() {
  setStory('Remove my voice file', (s) => {
    const lines: Record<Id, StoryLine> = {};
    for (const [id, l] of Object.entries(s.lines)) if (l.audio?.from !== 'file') lines[id] = l;
    return { ...s, lines };
  });
}
