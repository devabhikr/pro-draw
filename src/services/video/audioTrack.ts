/**
 * The sound of an exported video: all clips are mixed offline (same graph as
 * live playback), then encoded with WebCodecs (AAC for MP4 when the browser
 * has it, otherwise Opus).
 */
import type { ProjectDocument } from '@/types/document';
import { audibleClips, scheduleMix } from '@/engine/audio/audioMix';
import { loadClipBuffers } from '@/services/audio/audioSources';
import { SAMPLE_RATE } from '@/services/audio/builtinSounds';

export type AudioCodec = 'aac' | 'opus';

export interface EncodedAudio {
  codec: AudioCodec;
  sampleRate: number;
  channels: number;
  /** AAC: AudioSpecificConfig. Opus: the OpusHead header. */
  description: Uint8Array;
  chunks: { data: Uint8Array; timeUs: number; durUs: number }[];
}

const CHANNELS = 2;

/** Mixes every clip into one stereo sound as long as the video. Null when there is nothing to hear. */
export async function renderMix(doc: ProjectDocument, duration: number): Promise<{ buffer: AudioBuffer | null; failed: string[] }> {
  const clips = audibleClips(doc, duration);
  if (!clips.length) return { buffer: null, failed: [] };
  if (typeof OfflineAudioContext === 'undefined') throw new Error('This browser cannot mix sound.');
  const { buffers, failed } = await loadClipBuffers(clips);
  if (!buffers.size) return { buffer: null, failed: failed.map((c) => c.name) };
  const ctx = new OfflineAudioContext(CHANNELS, Math.max(1, Math.ceil(duration * SAMPLE_RATE)), SAMPLE_RATE);
  scheduleMix(ctx, doc, buffers, { from: 0, at: 0, videoEnd: duration, destination: ctx.destination });
  return { buffer: await ctx.startRendering(), failed: failed.map((c) => c.name) };
}

const CONFIG: Record<AudioCodec, AudioEncoderConfig> = {
  aac: { codec: 'mp4a.40.2', sampleRate: SAMPLE_RATE, numberOfChannels: CHANNELS, bitrate: 160_000 },
  opus: { codec: 'opus', sampleRate: SAMPLE_RATE, numberOfChannels: CHANNELS, bitrate: 128_000 },
};

/** First codec from the list this browser can encode. */
export async function pickAudioCodec(prefer: AudioCodec[]): Promise<AudioCodec | null> {
  if (typeof AudioEncoder === 'undefined') return null;
  for (const c of prefer) {
    try {
      if ((await AudioEncoder.isConfigSupported(CONFIG[c])).supported) return c;
    } catch {
      /* try the next one */
    }
  }
  return null;
}

/** AAC-LC AudioSpecificConfig, for encoders that do not give one. */
export function aacConfig(sampleRate: number, channels: number): Uint8Array {
  const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];
  const idx = Math.max(0, rates.indexOf(sampleRate));
  const v = (2 << 11) | (idx << 7) | (channels << 3);
  return Uint8Array.from([v >> 8, v & 0xff]);
}

/** OpusHead header, for encoders that do not give one. */
export function opusHead(sampleRate: number, channels: number, preSkip = 312): Uint8Array {
  const b = new Uint8Array(19);
  b.set([..."OpusHead"].map((c) => c.charCodeAt(0)));
  const v = new DataView(b.buffer);
  b[8] = 1;
  b[9] = channels;
  v.setUint16(10, preSkip, true);
  v.setUint32(12, sampleRate, true);
  return b;
}

const toBytes = (d: AllowSharedBufferSource) => (d instanceof ArrayBuffer ? new Uint8Array(d) : ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength) : new Uint8Array(d as ArrayBuffer)).slice();

/** Encodes a mixed sound. */
export async function encodeAudio(buffer: AudioBuffer, codec: AudioCodec, signal?: AbortSignal): Promise<EncodedAudio> {
  const out: EncodedAudio = { codec, sampleRate: SAMPLE_RATE, channels: CHANNELS, description: new Uint8Array(), chunks: [] };
  let error: Error | null = null;
  const enc = new AudioEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description && !out.description.length) out.description = toBytes(meta.decoderConfig.description);
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      out.chunks.push({ data, timeUs: chunk.timestamp, durUs: chunk.duration ?? 0 });
    },
    error: (e) => {
      error = e instanceof Error ? e : new Error(String(e));
    },
  });
  enc.configure(CONFIG[codec]);
  const block = 4800;
  const chans = Array.from({ length: CHANNELS }, (_, i) => buffer.getChannelData(Math.min(i, buffer.numberOfChannels - 1)));
  try {
    for (let i = 0; i < buffer.length; i += block) {
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      if (error) throw error;
      while (enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 2));
      const n = Math.min(block, buffer.length - i);
      const data = new Float32Array(n * CHANNELS);
      chans.forEach((ch, c) => data.set(ch.subarray(i, i + n), c * n));
      const ad = new AudioData({ format: 'f32-planar', sampleRate: SAMPLE_RATE, numberOfFrames: n, numberOfChannels: CHANNELS, timestamp: Math.round((i / SAMPLE_RATE) * 1e6), data });
      enc.encode(ad);
      ad.close();
    }
    await enc.flush();
    if (error) throw error;
  } finally {
    if (enc.state !== 'closed') enc.close();
  }
  if (!out.description.length) out.description = codec === 'aac' ? aacConfig(SAMPLE_RATE, CHANNELS) : opusHead(SAMPLE_RATE, CHANNELS);
  // Chunks without a duration: one AAC frame is 1024 samples, Opus 20 ms.
  for (const c of out.chunks) if (!c.durUs) c.durUs = codec === 'aac' ? (1024 / SAMPLE_RATE) * 1e6 : 20000;
  if (!out.chunks.length) throw new Error('The sound encoder gave no data.');
  return out;
}
