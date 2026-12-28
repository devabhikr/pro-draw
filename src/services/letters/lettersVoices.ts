/** Voices for changed lines: made in the browser, recorded, or from a file. */
import type { LetterVideo, VoiceClip } from '@/engine/letters/types';
import { lineAt, silentLines, voiceFor, voiceKey, type LineRef } from '@/engine/letters/video';
import { loadSource, loudness, readAudioBlob } from '@/services/audio/audioSources';
import { voiceInfo, voicesFor, type Progress } from '@/services/story/piper';
import { sayInBackground } from '@/services/story/voiceMaker';

/** Slower than story voices, like the ready ones: small kids say the letters along. */
const paceOf = (voice: string) => (voiceInfo(voice)?.engine === 'supertonic' ? 0.72 : 0.9);

/** The PC voice needs a helper program, so it is not offered here. */
export const LETTER_VOICES = [
  { value: 'ready', label: 'Ready voice (best)' },
  ...voicesFor('hi').filter((v) => v.engine !== 'pc').map((v) => ({ value: v.id, label: `Hindi: ${v.name}` })),
  ...voicesFor('en').filter((v) => v.engine !== 'pc').map((v) => ({ value: v.id, label: `English: ${v.name}` })),
];

export async function clipOf(sound: { src: string; length: number }): Promise<VoiceClip> {
  return { ...sound, env: loudness(await loadSource(sound.src)) };
}

export interface MakeProgress {
  done: number;
  total: number;
  /** Download of the voice, 0..1 (null: it is there). */
  download: number | null;
}

/** Makes every missing voice, one after the other, and hands over each one at once. */
export async function makeVoices(video: LetterVideo, onClip: (ref: LineRef, clip: VoiceClip & { key: string }) => void, onProgress: (p: MakeProgress) => void, signal: AbortSignal): Promise<void> {
  const refs = silentLines(video);
  for (let i = 0; i < refs.length && !signal.aborted; i++) {
    const ref = refs[i];
    const { voice, pitch } = voiceFor(video, ref);
    onProgress({ done: i, total: refs.length, download: null });
    const load: Progress = (loaded, total) => onProgress({ done: i, total: refs.length, download: total && loaded < total ? loaded / total : null });
    const wav = await sayInBackground(voice, lineAt(video, ref)!.text.trim(), pitch, load, paceOf(voice));
    if (signal.aborted) return;
    onClip(ref, { ...(await clipOf(await readAudioBlob(wav))), key: voiceKey(video, ref) });
  }
}
