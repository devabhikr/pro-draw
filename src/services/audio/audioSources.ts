/**
 * Getting sounds ready to play: decoding files, making built-in sounds,
 * reading picked files and recording a voice with the microphone.
 */
import type { AudioClip } from '@/types/document';
import { builtinSound, SAMPLE_RATE } from './builtinSounds';

/** Biggest sound file we keep inside a project (it is saved with the picture). */
export const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

export const AUDIO_ACCEPT = 'audio/*,.mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.webm,.flac';

const cache = new Map<string, Promise<AudioBuffer>>();
let decoder: OfflineAudioContext | null = null;

function makeBuiltin(src: string): AudioBuffer {
  const s = builtinSound(src);
  if (!s) throw new Error(`Unknown built-in sound "${src}".`);
  const [l, r] = s.make(SAMPLE_RATE);
  const buf = new AudioBuffer({ length: l.length, sampleRate: SAMPLE_RATE, numberOfChannels: 2 });
  buf.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
  buf.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
  return buf;
}

async function decodeBytes(bytes: ArrayBuffer): Promise<AudioBuffer> {
  decoder ??= new OfflineAudioContext(2, 1, SAMPLE_RATE);
  try {
    return await decoder.decodeAudioData(bytes);
  } catch {
    throw new Error('This browser cannot read that sound file. Try MP3, M4A or WAV.');
  }
}

/** The decoded sound for a clip source (cached). */
export function loadSource(src: string): Promise<AudioBuffer> {
  let p = cache.get(src);
  if (!p) {
    p = src.startsWith('sfx:') ? Promise.resolve().then(() => makeBuiltin(src)) : fetch(src).then((r) => r.arrayBuffer()).then(decodeBytes);
    p.catch(() => cache.delete(src));
    cache.set(src, p);
  }
  return p;
}

/** Decodes every clip's sound. Clips that fail are listed, not thrown. */
export async function loadClipBuffers(clips: AudioClip[]): Promise<{ buffers: Map<string, AudioBuffer>; failed: AudioClip[] }> {
  const buffers = new Map<string, AudioBuffer>();
  const failed: AudioClip[] = [];
  await Promise.all(
    [...new Set(clips.map((c) => c.src))].map(async (src) => {
      try {
        buffers.set(src, await loadSource(src));
      } catch {
        failed.push(...clips.filter((c) => c.src === src));
      }
    }),
  );
  return { buffers, failed };
}

const readDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error ?? new Error('Could not read the file.'));
    fr.readAsDataURL(blob);
  });

/** Reads a sound file or recording into a data URL and finds its length. */
export async function readAudioBlob(blob: Blob): Promise<{ src: string; length: number }> {
  if (blob.size > MAX_AUDIO_BYTES) throw new Error(`That sound file is too big (${(blob.size / 1048576).toFixed(1)} MB). Please use one under ${MAX_AUDIO_BYTES / 1048576} MB.`);
  const src = await readDataUrl(blob);
  const buf = await decodeBytes(await blob.arrayBuffer());
  cache.set(src, Promise.resolve(buf));
  return { src, length: buf.duration };
}

/** How loud a sound is, 0..1, 20 times a second (for a talking mouth). */
export function loudness(buf: AudioBuffer): number[] {
  const n = Math.round(buf.sampleRate / 20);
  const d = buf.getChannelData(0);
  const out: number[] = [];
  for (let i = 0; i < d.length; i += n) {
    let s = 0;
    const end = Math.min(d.length, i + n);
    for (let j = i; j < end; j++) s += d[j] * d[j];
    out.push(Math.sqrt(s / (end - i)));
  }
  // The louder parts open the mouth fully, whether the recording is soft or loud.
  const top = [...out].sort((a, b) => a - b)[Math.floor(out.length * 0.92)] || 1;
  return out.map((v) => Math.round(Math.min(1, v / top) * 100) / 100);
}

/** Records the microphone. `start()` asks for permission; `stop()` gives the sound. */
export class VoiceRecorder {
  private rec: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private chunks: Blob[] = [];

  static supported() {
    return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  }

  async start() {
    if (!VoiceRecorder.supported()) throw new Error('This browser cannot record sound.');
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      throw new Error('The microphone is blocked. Allow the microphone for this site, then try again.');
    }
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm'].find((m) => MediaRecorder.isTypeSupported(m));
    this.rec = new MediaRecorder(this.stream, mime ? { mimeType: mime } : undefined);
    this.chunks = [];
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start(250);
  }

  async stop(): Promise<{ src: string; length: number }> {
    const rec = this.rec;
    if (!rec) throw new Error('Not recording.');
    await new Promise<void>((res) => {
      rec.onstop = () => res();
      rec.stop();
    });
    this.cancel();
    const blob = new Blob(this.chunks, { type: rec.mimeType || 'audio/webm' });
    if (!blob.size) throw new Error('Nothing was recorded.');
    return readAudioBlob(blob);
  }

  cancel() {
    if (this.rec && this.rec.state !== 'inactive') this.rec.stop();
    this.stream?.getTracks().forEach((t) => t.stop());
    this.rec = null;
    this.stream = null;
  }
}
