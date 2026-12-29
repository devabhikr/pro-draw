/**
 * Animation → video export.
 *
 * Frames are rendered offline, one by one at exact times, with the same
 * renderer as image export (`renderComposite({ time })`), so the video matches
 * the editor preview and never depends on how fast the computer renders.
 *
 * Encoders are pluggable (`VideoEncoderBackend`):
 *  - WebCodecs (VP9/VP8) + the built-in WebM muxer: frame-accurate, default.
 *  - WebCodecs (H.264) + the built-in MP4 muxer: frame-accurate MP4 that
 *    plays everywhere (phones, YouTube, editors). No FFmpeg download needed.
 *  - MediaRecorder fallback for browsers without WebCodecs (WebM only, paced
 *    in real time).
 */
import { paintRealBrush } from '../realBrush';
import type { ProjectDocument } from '@/types/document';
import { popupOn } from '@/engine/theme/popup';
import { PopupStage, preparePopup } from '../popup3d';
import { painterOn } from '@/engine/painter/show';
import { PainterStage, preparePainting } from '../painter';
import { renderComposite } from '@/engine/rendering/composite';
import { WebmMuxer } from './webmMuxer';
import { Mp4Muxer } from './mp4Muxer';
import { encodeAudio, pickAudioCodec, renderMix, type AudioCodec, type EncodedAudio } from './audioTrack';
import { audibleClips } from '@/engine/audio/audioMix';

export interface VideoSettings {
  /** Output height in px (width follows the canvas aspect ratio, rounded to even). */
  height: 720 | 1080 | 2160;
  fps: 24 | 30 | 60;
  /** Seconds (defaults to the timeline duration). */
  duration: number;
  /** Bits per second. */
  bitrate: number;
  /** File type (default WebM). */
  container?: VideoContainer;
}

export type VideoContainer = 'webm' | 'mp4';

export interface VideoEncoderBackend {
  readonly name: string;
  start(width: number, height: number, fps: number, bitrate: number): Promise<void>;
  addFrame(canvas: HTMLCanvasElement, timeUs: number, durationUs: number, keyFrame: boolean): Promise<void>;
  finish(durationMs: number): Promise<Blob>;
  cancel(): void;
  /** Sound codecs this file type can hold, best first (empty = no sound). */
  readonly audioCodecs: AudioCodec[];
  /** Adds the sound track (before `finish`). */
  setAudio?(a: EncodedAudio): void;
}

export const outputSize = (doc: ProjectDocument, h: number) => {
  const height = Math.round(h / 2) * 2;
  const width = Math.round((doc.canvas.width / doc.canvas.height) * height / 2) * 2;
  return { width, height };
};

// ---------------------------------------------------------------- WebCodecs

class WebCodecsBackend implements VideoEncoderBackend {
  readonly name = 'WebCodecs';
  readonly audioCodecs: AudioCodec[] = ['opus'];
  private encoder: VideoEncoder | null = null;
  private muxer: WebmMuxer | null = null;
  private error: Error | null = null;

  static async pickCodec(width: number, height: number, fps: number, bitrate: number) {
    if (typeof VideoEncoder === 'undefined') return null;
    for (const [codec, mux] of [
      ['vp09.00.40.08', 'V_VP9'],
      ['vp09.00.10.08', 'V_VP9'],
      ['vp8', 'V_VP8'],
    ] as const) {
      try {
        const cfg: VideoEncoderConfig = { codec, width, height, framerate: fps, bitrate, latencyMode: 'quality' };
        const r = await VideoEncoder.isConfigSupported(cfg);
        if (r.supported) return { cfg, mux };
      } catch {
        /* try the next codec */
      }
    }
    return null;
  }

  async start(width: number, height: number, fps: number, bitrate: number) {
    const pick = await WebCodecsBackend.pickCodec(width, height, fps, bitrate);
    if (!pick) throw new Error('This browser cannot encode WebM video (VP8/VP9) at this size.');
    this.muxer = new WebmMuxer({ codec: pick.mux, width, height, fps });
    this.encoder = new VideoEncoder({
      output: (chunk) => {
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        this.muxer!.addFrame(data, chunk.timestamp, chunk.type === 'key');
      },
      error: (e) => {
        this.error = e instanceof Error ? e : new Error(String(e));
      },
    });
    this.encoder.configure(pick.cfg);
  }

  setAudio(a: EncodedAudio) {
    this.muxer!.setAudio(a);
  }

  async addFrame(canvas: HTMLCanvasElement, timeUs: number, durationUs: number, keyFrame: boolean) {
    if (this.error) throw this.error;
    const enc = this.encoder!;
    // Back-pressure: let the encoder catch up so memory stays bounded.
    while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
    const frame = new VideoFrame(canvas, { timestamp: Math.round(timeUs), duration: Math.round(durationUs) });
    try {
      enc.encode(frame, { keyFrame });
    } finally {
      frame.close();
    }
  }

  async finish(durationMs: number) {
    await this.encoder!.flush();
    if (this.error) throw this.error;
    this.encoder!.close();
    if (!this.muxer!.frameCount) throw new Error('The encoder produced no frames.');
    return this.muxer!.finalize(durationMs);
  }

  cancel() {
    try {
      this.encoder?.close();
    } catch {
      /* already closed */
    }
  }
}

// ---------------------------------------------------------------- WebCodecs H.264 → MP4

/** H.264 profiles/levels to try, most capable first (High 5.1 covers 4K). */
const AVC_CODECS = ['avc1.640033', 'avc1.640028', 'avc1.4d0033', 'avc1.4d0028', 'avc1.42e033', 'avc1.42e028', 'avc1.42e01f'];

class Mp4Backend implements VideoEncoderBackend {
  readonly name = 'WebCodecs H.264';
  readonly audioCodecs: AudioCodec[] = ['aac', 'opus'];
  private encoder: VideoEncoder | null = null;
  private muxer: Mp4Muxer | null = null;
  private error: Error | null = null;

  static async pickCodec(width: number, height: number, fps: number, bitrate: number) {
    if (typeof VideoEncoder === 'undefined') return null;
    for (const codec of AVC_CODECS) {
      try {
        const cfg: VideoEncoderConfig = { codec, width, height, framerate: fps, bitrate, latencyMode: 'quality', avc: { format: 'avc' } };
        const r = await VideoEncoder.isConfigSupported(cfg);
        if (r.supported) return cfg;
      } catch {
        /* try the next profile */
      }
    }
    return null;
  }

  async start(width: number, height: number, fps: number, bitrate: number) {
    const cfg = await Mp4Backend.pickCodec(width, height, fps, bitrate);
    if (!cfg) throw new Error('This browser cannot encode MP4 (H.264) video at this size. Try a smaller size or WebM.');
    this.muxer = new Mp4Muxer({ width, height });
    this.encoder = new VideoEncoder({
      output: (chunk, meta) => {
        if (meta?.decoderConfig?.description) this.muxer!.setDecoderConfig(meta.decoderConfig.description);
        const data = new Uint8Array(chunk.byteLength);
        chunk.copyTo(data);
        this.muxer!.addFrame(data, chunk.timestamp, chunk.type === 'key');
      },
      error: (e) => {
        this.error = e instanceof Error ? e : new Error(String(e));
      },
    });
    this.encoder.configure(cfg);
  }

  setAudio(a: EncodedAudio) {
    this.muxer!.setAudio(a);
  }

  async addFrame(canvas: HTMLCanvasElement, timeUs: number, durationUs: number, keyFrame: boolean) {
    if (this.error) throw this.error;
    const enc = this.encoder!;
    while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 4));
    const frame = new VideoFrame(canvas, { timestamp: Math.round(timeUs), duration: Math.round(durationUs) });
    try {
      enc.encode(frame, { keyFrame });
    } finally {
      frame.close();
    }
  }

  async finish(durationMs: number) {
    await this.encoder!.flush();
    if (this.error) throw this.error;
    this.encoder!.close();
    if (!this.muxer!.frameCount) throw new Error('The encoder produced no frames.');
    return this.muxer!.finalize(durationMs);
  }

  cancel() {
    try {
      this.encoder?.close();
    } catch {
      /* already closed */
    }
  }
}

/** Whether this browser can make MP4 files at this size. */
export const canExportMp4 = async (width: number, height: number, fps: number, bitrate: number) => !!(await Mp4Backend.pickCodec(width, height, fps, bitrate));

// ---------------------------------------------------------------- MediaRecorder fallback

class MediaRecorderBackend implements VideoEncoderBackend {
  readonly name = 'MediaRecorder';
  readonly audioCodecs: AudioCodec[] = [];
  private rec: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  private out: HTMLCanvasElement | null = null;
  private track: CanvasCaptureMediaStreamTrack | null = null;
  private startWall = 0;

  async start(width: number, height: number, fps: number, bitrate: number) {
    if (typeof MediaRecorder === 'undefined') throw new Error('This browser cannot record video.');
    this.out = document.createElement('canvas');
    this.out.width = width;
    this.out.height = height;
    const stream = this.out.captureStream(0);
    this.track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) throw new Error('This browser cannot record WebM video.');
    this.rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: bitrate });
    this.rec.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.rec.start();
    this.startWall = performance.now();
    void fps;
  }

  async addFrame(canvas: HTMLCanvasElement, timeUs: number) {
    // MediaRecorder stamps frames with wall-clock time, so pace them in real time.
    const due = this.startWall + timeUs / 1000;
    const wait = due - performance.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.out!.getContext('2d')!.drawImage(canvas, 0, 0);
    this.track!.requestFrame();
  }

  async finish() {
    const rec = this.rec!;
    await new Promise<void>((res) => {
      rec.onstop = () => res();
      rec.stop();
    });
    const blob = new Blob(this.chunks, { type: 'video/webm' });
    if (!blob.size) throw new Error('The recording is empty.');
    return blob;
  }

  cancel() {
    if (this.rec && this.rec.state !== 'inactive') this.rec.stop();
  }
}

export async function createBackend(width: number, height: number, fps: number, bitrate: number, container: VideoContainer = 'webm'): Promise<VideoEncoderBackend> {
  if (container === 'mp4') return new Mp4Backend();
  if (await WebCodecsBackend.pickCodec(width, height, fps, bitrate)) return new WebCodecsBackend();
  return new MediaRecorderBackend();
}

// ---------------------------------------------------------------- export loop

export interface ExportProgress {
  frame: number;
  frames: number;
  phase: 'sound' | 'rendering' | 'finishing';
}

export class ExportCancelled extends Error {
  constructor() {
    super('Export cancelled');
  }
}

export interface VideoResult {
  blob: Blob;
  backend: string;
  width: number;
  height: number;
  /** Sound codec in the file (null = silent video). */
  audio: AudioCodec | null;
  /** Why some or all sound is missing, for the person to read. */
  audioWarning?: string;
}

/** Mixes and encodes the project's sound for this backend. */
async function makeSound(doc: ProjectDocument, duration: number, backend: VideoEncoderBackend, signal?: AbortSignal): Promise<{ audio: EncodedAudio | null; warning?: string }> {
  if (!audibleClips(doc, duration).length) return { audio: null };
  const codec = backend.setAudio ? await pickAudioCodec(backend.audioCodecs) : null;
  if (!codec) return { audio: null, warning: 'This browser cannot add sound to this video type, so the video has no sound. Try MP4 in Chrome.' };
  const { buffer, failed } = await renderMix(doc, duration);
  const warning = failed.length ? `Some sounds could not be read and were left out: ${failed.join(', ')}.` : undefined;
  if (!buffer) return { audio: null, warning };
  return { audio: await encodeAudio(buffer, codec, signal), warning };
}

/** Renders the animation (and its sound) to a WebM or MP4 blob. Abort with the signal. */
export async function exportVideo(doc: ProjectDocument, s: VideoSettings, onProgress: (p: ExportProgress) => void, signal?: AbortSignal): Promise<VideoResult> {
  const { width, height } = outputSize(doc, s.height);
  const frames = Math.max(1, Math.round(s.duration * s.fps));
  const backend = await createBackend(width, height, s.fps, s.bitrate, s.container);
  onProgress({ frame: 0, frames, phase: 'sound' });
  const sound = await makeSound(doc, frames / s.fps, backend, signal).catch((e) => {
    throw signal?.aborted ? new ExportCancelled() : e;
  });
  if (signal?.aborted) throw new ExportCancelled();
  // Paint like a painter: plan the strokes first (kept from the preview when nothing changed).
  const painting = painterOn(doc) ? new PainterStage(await preparePainting(doc.painter!)) : null;
  if (signal?.aborted) throw new ExportCancelled();
  // Real brush: paint every line and colour picture before the frames (normal pen and brush if it cannot run).
  if (!painting) await paintRealBrush(doc).catch((e) => console.warn('Real brush could not paint; using the normal pen and brush.', e));
  if (signal?.aborted) throw new ExportCancelled();
  // 3D pop-up ending: make the toy first (the flat picture stays if this computer cannot draw 3D).
  let stage: PopupStage | null = null;
  if (!painting && popupOn(doc)) {
    await preparePopup(doc)
      .then(() => (stage = new PopupStage()))
      .catch((e) => console.warn('The 3D pop-up could not be drawn; the picture stays flat.', e));
    if (signal?.aborted) {
      (stage as PopupStage | null)?.dispose();
      throw new ExportCancelled();
    }
  }
  const popup = stage && ((d: ProjectDocument, e: number, w: number, h: number) => stage!.render(d, e, w, h));
  await backend.start(width, height, s.fps, s.bitrate);
  if (sound.audio) backend.setAudio!(sound.audio);
  const scale = height / doc.canvas.height;
  const frameCanvas = document.createElement('canvas');
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const octx = out.getContext('2d')!;
  const frameUs = 1e6 / s.fps;
  try {
    for (let i = 0; i < frames; i++) {
      if (signal?.aborted) throw new ExportCancelled();
      const t = i / s.fps;
      // Video frames always have an opaque background.
      const img = await renderComposite(doc, { scale, time: t, canvas: frameCanvas, transparent: false, noCache: true, popup: popup ?? undefined, painter: painting ? (d, time, w, h) => painting.render(d, time, w, h) : undefined });
      octx.fillStyle = doc.canvas.transparent ? '#ffffff' : doc.canvas.background;
      octx.fillRect(0, 0, width, height);
      octx.drawImage(img, 0, 0, width, height);
      await backend.addFrame(out, i * frameUs, frameUs, i % (s.fps * 2) === 0);
      onProgress({ frame: i + 1, frames, phase: 'rendering' });
    }
    onProgress({ frame: frames, frames, phase: 'finishing' });
    const blob = await backend.finish(frames * (1000 / s.fps));
    return { blob, backend: backend.name, width, height, audio: sound.audio?.codec ?? null, audioWarning: sound.warning };
  } catch (e) {
    backend.cancel();
    throw e;
  } finally {
    (stage as PopupStage | null)?.dispose();
  }
}
