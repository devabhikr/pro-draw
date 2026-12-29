/** Undoable edits to the story voice-over: lines, voices and recordings. */
import type { Id, ProjectDocument, StoryLine, StorySettings } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { toast, uiStore } from '@/stores/uiStore';
import { cuteLine, shapeSteps as onlyShapes, storyOf, storySteps, talkOn, voiceKey, voiceOf, voiceReady, voiceTag } from '@/engine/story/story';
import { templateLines } from '@/engine/story/templates';
import { picturePause } from '@/engine/animation/drawAnim';
import { pictureAnswer } from '@/engine/theme/picture';
import { loadSource, loudness, readAudioBlob } from '@/services/audio/audioSources';
import { CANNOT_SAY, CUTE_PITCH, defaultVoice, penVoiceFor, speak, voiceInfo, wavBlob } from '@/services/story/piper';
import { sayInBackground } from '@/services/story/voiceMaker';
import { cutPieces } from '@/services/story/voiceFile';
import type { EditedVoice } from '@/engine/story/voiceEdit';
import { fitToAnimation, growTimeline } from './commands';

const doc = () => documentStore.getState().doc;
/** The steps that are shapes (not the talking picture's joke, not what its pen says). */
const shapeSteps = (d: ProjectDocument) => onlyShapes(storySteps(d));
/** Another voice for the pen when the picture's voice or language changed so that the old one does not fit. */
const withPenVoice = (s: StorySettings): StorySettings => (s.talk?.penVoice ? { ...s, talk: { ...s.talk, penVoice: penVoiceFor(s.voice, s.lang, s.talk.penVoice) } } : s);

function setStory(label: string, fn: (s: StorySettings, d: ProjectDocument) => StorySettings, join = false) {
    documentStore.getState().apply(label, (d) => {
    const next = { ...d, story: fn(storyOf(d), d) };
    // A talking picture waits for every line, so its video gets shorter too when the real voices are shorter than guessed.
    return talkOn(next) ? fitToAnimation(next) : growTimeline(next);
  }, join);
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
  const made = templateLines(shapeSteps(d), d.name, s.lang, gp ? { pictureAt: gp.at, answer: pictureAnswer(d) } : {});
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
  setStory('Story language', (s, d) => filled(withPenVoice({ ...s, lang, voice: voiceInfo(s.voice)?.engine === 'pc' ? `pc-${lang}` : voiceInfo(s.voice)?.lang === lang ? s.voice : defaultVoice(lang) }), d));
}

export function setStoryVoice(voice: string) {
  setStory('Story voice', (s) => {
    // Another kind of voice: the pen changes too, so there is only one to download.
    const same = voiceInfo(s.voice)?.engine === voiceInfo(voice)?.engine;
    const next = { ...s, voice };
    return s.talk?.penVoice && !same ? { ...next, talk: { ...s.talk, penVoice: penVoiceFor(voice, s.lang) } } : withPenVoice(next);
  });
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
  setStory('Record story voice', (s) => withLine(s, id, { ...s.lines[id], text: s.lines[id]?.text ?? '', audio: { src: rec.src, length: rec.length, from: 'mic', env } }));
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

const MAKE = 'Make story voices';

/** Waits until nothing is being dragged, so a new voice does not cut the drag in two. */
async function whenStill() {
  while (documentStore.getState().txBase) await new Promise((r) => setTimeout(r, 200));
}

/**
 * Makes the voice for every line that needs one, with the free voice in the
 * browser. The first time it downloads the voice. It works in the background:
 * the dialog can be closed, `uiStore.voices` says how far it is, and each voice
 * is kept as soon as it is ready. All the new voices are one undo step.
 */
export async function makeVoices(): Promise<void> {
  const ui = uiStore;
  if (ui.getState().voices) return;
  const project = doc().id;
  let done = 0;
  let total = linesNeedingVoice().length;
  if (!total) {
    toast('Every line already has its voice.', 'info');
    return;
  }
  /** Lines this voice cannot say: the other lines still get their voice. */
  const skipped = new Map<Id, string>();
  const show = (msg: string, frac: number) => ui.setState({ voices: { msg, frac, done, total } });
  ui.setState({ voiceError: null });
  show('Starting…', 0);
  try {
    // Asked again before each line: lines and the voice can change while it works.
    for (;;) {
      const d = doc();
      const need = linesNeedingVoice(d).filter((x) => skipped.get(x) !== storyOf(d).lines[x].text);
      if (d.id !== project || !need.length) break;
      total = done + need.length;
      const id = need[0];
      const s = storyOf(d);
      const text = s.lines[id].text;
      const tag = voiceTag(s, s.lines[id]);
      const voice = voiceOf(s, s.lines[id]);
      const pc = voiceInfo(voice)?.engine === 'pc';
      const say = () => show(`Making voice ${done + 1} of ${total}${pc ? ' on your PC (this can take a while)' : ''}…`, done / total);
      say();
      const wav = await (pc
        ? speak(voice, text, undefined, { ref: s.pc?.ref?.src, expressive: s.pc?.expressive })
        : sayInBackground(voice, text, cuteLine(s, s.lines[id]) ? CUTE_PITCH : 1, (loaded, all) =>
            loaded < all ? show(`Getting the voice ready: ${Math.round(loaded / 1048576)} of ${Math.round(all / 1048576)} MB`, loaded / all) : say(),
          )
      ).catch((e: Error) => {
        if (!e.message.startsWith(CANNOT_SAY)) throw e;
        skipped.set(id, text);
        return null;
      });
      if (!wav) continue;
      const { src, length } = await readAudioBlob(wav);
      const audio: StoryLine['audio'] = { src, length, from: 'voice', key: voiceKey(tag, text), env: loudness(await loadSource(src)) };
      await whenStill();
      // Only when the text and the voice did not change while it was being made.
      const now = storyOf(doc());
      if (doc().id !== project || !now.lines[id] || voiceKey(voiceTag(now, now.lines[id]), now.lines[id].text) !== audio.key) continue;
      setStory(MAKE, (cur) => withLine(cur, id, { ...cur.lines[id], audio }), done > 0);
      done++;
    }
    if (skipped.size) throw new Error(`${CANNOT_SAY} ${[...skipped.values()].map((x) => `"${x}"`).join(', ')}. Change the words a little, or pick another voice.`);
    if (done) toast(`Made ${done} voice ${done === 1 ? 'line' : 'lines'}. Press Play to hear the story.`, 'success');
  } catch (e) {
    const why = (e as Error).message;
    ui.setState({ voiceError: done ? `${why} (${done} of ${total} voices are made and kept.)` : why });
    toast(why, 'error');
  } finally {
    ui.setState({ voices: null });
  }
}

/**
 * Cuts the (edited) voice at its marks and puts each piece on its step (the step then
 * waits for it). One undo step. Lines with a step number go to that step; the rest go
 * to the draw steps in order.
 */
export async function applyEditedVoice(v: EditedVoice, missed = 0): Promise<{ placed: number; unused: number }> {
  const d = doc();
  const steps = shapeSteps(d);
  if (!steps.length) throw new Error('This picture has no steps yet.');
  const { pieces, unused } = await cutPieces(v, steps);
  const made: Record<Id, StoryLine> = {};
  for (const { step, text, ...sound } of pieces) {
    const { id } = steps[step];
    made[id] = { text, own: true, feel: storyOf(d).lines[id]?.feel, audio: { ...sound, from: 'file' } };
  }
  setStory('Use my voice file', (s) => {
    // Pieces from an older voice file are replaced, and ready-made lines with no voice go
    // (so only your voice talks). Your own lines and recordings stay.
    const kept: Record<Id, StoryLine> = {};
    for (const [id, l] of Object.entries(s.lines)) if (l.audio?.from !== 'file' && (l.own || l.audio)) kept[id] = { ...l, spare: undefined };
    return { ...s, on: true, lines: { ...kept, ...made } };
  });
  return { placed: Object.keys(made).length, unused: unused + missed };
}

/** Removes every piece that came from your voice file. */
export function clearVoiceFile() {
  setStory('Remove my voice file', (s) => {
    const lines: Record<Id, StoryLine> = {};
    for (const [id, l] of Object.entries(s.lines)) if (l.audio?.from !== 'file') lines[id] = l.spare ? { ...l, spare: undefined } : l;
    return { ...s, lines };
  });
}

/** Turns the voice file on or off. Off: its pieces wait beside the lines, and made voices can be used. */
export function useVoiceFile(on: boolean) {
  setStory(on ? 'Voice file on' : 'Voice file off', (s) => ({
    ...s,
    on: on || s.on,
    lines: Object.fromEntries(Object.entries(s.lines).map(([id, l]) => [id, (on ? l.spare : l.audio)?.from === 'file' ? { ...l, audio: l.spare, spare: l.audio } : l])),
  }));
}
