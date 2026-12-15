/**
 * The quiz video's sound: voice lines, sound effects and music, mixed the
 * same way for the preview (AudioContext) and the exported video
 * (OfflineAudioContext). Also makes the voice lines with ProDraw's free voices.
 */
import { loadSource } from '@/services/audio/audioSources';
import { SAMPLE_RATE } from '@/services/audio/builtinSounds';
import { speak, type Progress } from '@/services/story/piper';
import { ENV_RATE, voiceKey, type QuizProject, type VoiceClip } from './model';
import { voiceLines } from './timeline';
import type { SoundClip } from './timeline';

/** How much quieter music gets while the voice talks. */
const DUCK = 0.35;

async function buffers(clips: SoundClip[]) {
  const map = new Map<string, AudioBuffer>();
  const failed: string[] = [];
  await Promise.all(
    [...new Set(clips.map((c) => c.src))].map(async (src) => {
      try {
        map.set(src, await loadSource(src));
      } catch {
        failed.push(src.startsWith('data:') ? 'a voice line' : src.replace(/^.*\//, ''));
      }
    }),
  );
  return { map, failed };
}

/** Puts every clip on the context from timeline time `from` (now = `at` on the context). */
function schedule(ctx: BaseAudioContext, clips: SoundClip[], map: Map<string, AudioBuffer>, from: number, at: number, end: number): AudioBufferSourceNode[] {
  const out: AudioBufferSourceNode[] = [];
  const voices = clips.filter((c) => c.voice).map((c) => [c.start, c.start + (c.length ?? 0)] as const);
  for (const c of clips) {
    const buf = map.get(c.src);
    if (!buf) continue;
    const until = Math.min(end, c.loop ? (c.until ?? end) : c.start + buf.duration);
    if (until <= from) continue;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = !!c.loop;
    const gain = ctx.createGain();
    gain.gain.value = c.volume;
    if (c.loop) {
      // Music: quieter while the voice talks, and a fade at the end.
      for (const [a, b] of voices) {
        if (b <= from) continue;
        const ta = at + Math.max(0, a - from);
        const tb = at + Math.max(0, b - from);
        gain.gain.setTargetAtTime(c.volume * DUCK, ta, 0.08);
        gain.gain.setTargetAtTime(c.volume, tb, 0.25);
      }
      gain.gain.setTargetAtTime(0, at + Math.max(0, until - 1.2 - from), 0.4);
    }
    src.connect(gain).connect(ctx.destination);
    const startIn = Math.max(0, c.start - from);
    const offset = Math.max(0, from - c.start);
    const when = at + startIn;
    if (c.loop) {
      src.start(when, offset % buf.duration);
      src.stop(at + (until - from));
    } else src.start(when, offset, until - c.start - offset);
    out.push(src);
  }
  return out;
}

/** The whole mixed sound of the video (for export). */
export async function mixQuiz(clips: SoundClip[], duration: number): Promise<{ buffer: AudioBuffer | null; failed: string[] }> {
  if (!clips.length) return { buffer: null, failed: [] };
  const { map, failed } = await buffers(clips);
  if (!map.size) return { buffer: null, failed };
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.ceil(duration * SAMPLE_RATE)), SAMPLE_RATE);
  schedule(ctx, clips, map, 0, 0, duration);
  return { buffer: await ctx.startRendering(), failed };
}

/** Live preview sound: plays from `from` and gives a stop function. */
export class QuizPlayer {
  private ctx: AudioContext | null = null;
  private nodes: AudioBufferSourceNode[] = [];

  async play(clips: SoundClip[], from: number, end: number): Promise<{ ctx: AudioContext; startedAt: number }> {
    this.stop();
    this.ctx ??= new AudioContext();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    const { map } = await buffers(clips);
    const at = this.ctx.currentTime + 0.05;
    this.nodes = schedule(this.ctx, clips, map, from, at, end);
    return { ctx: this.ctx, startedAt: at };
  }

  stop() {
    for (const n of this.nodes)
      try {
        n.stop();
      } catch {
        /* already stopped */
      }
    this.nodes = [];
  }
}

// ------------------------------------------------------------- making the voice

function blobToDataUrl(b: Blob): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
}

/** Loudness over time (0..1), ENV_RATE values a second, for the mascot's mouth. */
export function loudness(buf: AudioBuffer): number[] {
  const data = buf.getChannelData(0);
  const step = Math.max(1, Math.round(buf.sampleRate / ENV_RATE));
  const out: number[] = [];
  let peak = 1e-6;
  for (let i = 0; i < data.length; i += step) {
    let sum = 0;
    const end = Math.min(data.length, i + step);
    for (let j = i; j < end; j++) sum += data[j] * data[j];
    const rms = Math.sqrt(sum / Math.max(1, end - i));
    out.push(rms);
    peak = Math.max(peak, rms);
  }
  return out.map((v) => Math.round(Math.min(1, v / (peak * 0.7)) * 100) / 100);
}

/** Lines whose voice is not made yet. */
export function missingLines(p: QuizProject) {
  return voiceLines(p).filter((l) => !p.voice.lines[voiceKey(p.voice.voice, l.text)]);
}

/**
 * Makes every missing voice line, one by one. Lines that are no longer in the
 * quiz are dropped. `onLine` reports each finished line (so it can be saved
 * as it goes).
 */
export async function makeVoices(p: QuizProject, onStep: (done: number, total: number, note: string) => void, onLine: (lines: QuizProject['voice']['lines']) => void, signal?: AbortSignal) {
  const wanted = voiceLines(p);
  const keys = new Set(wanted.map((l) => voiceKey(p.voice.voice, l.text)));
  const lines: QuizProject['voice']['lines'] = {};
  for (const [k, v] of Object.entries(p.voice.lines)) if (keys.has(k)) lines[k] = v;
  const todo = wanted.filter((l) => !lines[voiceKey(p.voice.voice, l.text)]);
  const download: Progress = (loaded, total) => onStep(0, todo.length, total ? `Downloading the voice once: ${Math.round((loaded / total) * 100)}%` : 'Downloading the voice once…');
  for (let i = 0; i < todo.length; i++) {
    if (signal?.aborted) break;
    const l = todo[i];
    onStep(i, todo.length, `Making line ${i + 1} of ${todo.length}`);
    const blob = await speak(p.voice.voice, l.text, i === 0 ? download : undefined);
    const src = await blobToDataUrl(blob);
    const buf = await loadSource(src);
    const clip: VoiceClip = { src, length: Math.round(buf.duration * 1000) / 1000, env: loudness(buf) };
    lines[voiceKey(p.voice.voice, l.text)] = clip;
    onLine({ ...lines });
  }
  onStep(todo.length, todo.length, 'Voices ready');
  return lines;
}

/** Your own recording or file for one line (instead of the made voice). */
export async function clipFromFile(file: Blob): Promise<VoiceClip> {
  const src = await blobToDataUrl(file);
  const buf = await loadSource(src);
  return { src, length: Math.round(buf.duration * 1000) / 1000, env: loudness(buf) };
}
