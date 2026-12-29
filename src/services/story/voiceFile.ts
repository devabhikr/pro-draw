/** One voice file for many lines: read it, find where each line starts, and cut it in pieces. */
import { findLineStarts, parsePlainLines, parseScript, placeScript, trimQuiet, type Place, type ScriptLine } from '@/engine/story/script';
import type { EditedVoice, VoiceMark } from '@/engine/story/voiceEdit';
import { loadSource, loudness, readAudioBlob } from '@/services/audio/audioSources';
import { wavBlob } from './piper';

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

/** Which place each mark goes on (same rule as when the voice is cut). -1: none. */
export function markPlaces(v: EditedVoice, places: Place[]): number[] {
  const { pieces } = placeScript(v.marks, places, v.pcm.length / v.rate);
  return v.marks.map((m) => pieces.find((p) => p.start === m.start && p.text === m.text)?.step ?? -1);
}

export interface VoicePiece {
  /** Index in the list of places. */
  step: number;
  text: string;
  src: string;
  length: number;
  env: number[];
}

/** Cuts the (edited) voice at its marks. `unused`: lines with no place or no voice. */
export async function cutPieces(v: EditedVoice, places: Place[]): Promise<{ pieces: VoicePiece[]; unused: number }> {
  const { pcm, rate } = v;
  const { pieces, unused } = placeScript(v.marks, places, pcm.length / rate);
  if (!pieces.length) throw new Error('The script times are after the end of the voice file.');
  const out: VoicePiece[] = [];
  for (const { step, text, start, end } of pieces) {
    const [a, b] = trimQuiet(pcm, rate, Math.round(start * rate), Math.min(pcm.length, Math.round(end * rate)));
    if (b - a < rate * 0.1) continue;
    const sound = await readAudioBlob(wavBlob(pcm.slice(a, b), rate));
    out.push({ step, text, ...sound, env: loudness(await loadSource(sound.src)) });
  }
  return { pieces: out, unused: unused + pieces.length - out.length };
}
