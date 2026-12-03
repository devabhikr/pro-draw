/** Undoable edits to the story voice-over: lines, voices and recordings. */
import type { Id, ProjectDocument, StoryLine, StorySettings } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { toast } from '@/stores/uiStore';
import { storyOf, storySteps, voiceKey, voiceReady } from '@/engine/story/story';
import { templateLines } from '@/engine/story/templates';
import { picturePause } from '@/engine/animation/drawAnim';
import { pictureAnswer } from '@/engine/theme/picture';
import { readAudioBlob } from '@/services/audio/audioSources';
import { defaultVoice, speak, voiceInfo, type Progress } from '@/services/story/piper';
import { growTimeline } from './commands';

const doc = () => documentStore.getState().doc;

function setStory(label: string, fn: (s: StorySettings, d: ProjectDocument) => StorySettings) {
  documentStore.getState().apply(label, (d) => growTimeline({ ...d, story: fn(storyOf(d), d) }));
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
  for (const [id, line] of Object.entries(s.lines)) if (line.own || line.audio?.from === 'mic') lines[id] = line;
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
  setStory('Story language', (s, d) => filled({ ...s, lang, voice: voiceInfo(s.voice)?.lang === lang ? s.voice : defaultVoice(lang) }, d));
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
    if (!text.trim() && old?.audio?.from !== 'mic') return withLine(s, id, null);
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
  setStory('Record story voice', (s) => withLine(s, id, { text: s.lines[id]?.text ?? '', own: s.lines[id]?.own, audio: { src: rec.src, length: rec.length, from: 'mic' } }));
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
    const dl: Progress = (loaded, total) => onProgress?.(`Getting the voice (one time only): ${Math.round(loaded / 1048576)} of ${Math.round(total / 1048576)} MB`, total ? loaded / total : 0);
    for (let i = 0; i < ids.length; i++) {
      const text = s.lines[ids[i]].text;
      onProgress?.(`Making voice ${i + 1} of ${ids.length}…`, i / ids.length);
      const wav = await speak(s.voice, text, i === 0 ? dl : undefined);
      const { src, length } = await readAudioBlob(wav);
      made[ids[i]] = { src, length, from: 'voice', key: voiceKey(s.voice, text) };
    }
    onProgress?.('Done', 1);
    setStory('Make story voices', (cur) => {
      const lines = { ...cur.lines };
      for (const [id, audio] of Object.entries(made)) {
        const l = lines[id];
        // Only when the text did not change while the voices were being made.
        if (l && audio && audio.key === voiceKey(cur.voice, l.text)) lines[id] = { ...l, audio };
      }
      return { ...cur, lines };
    });
    return ids.length;
  } finally {
    busy = false;
  }
}
