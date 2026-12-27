/**
 * Audio timing maths and the Web Audio graph that plays a project's sounds.
 *
 * The same `scheduleMix` is used for live playback (AudioContext) and for
 * video export (OfflineAudioContext), so what you hear in the editor is what
 * ends up in the video.
 */
import type { AudioClip, AudioSettings, ProjectDocument } from '@/types/document';
import { funClips } from '../theme/fun';
import { painterOn } from '../painter/show';
import { storyClips } from '../story/story';

/** How much quieter music gets while a voice plays (when ducking is on). */
export const DUCK_LEVEL = 0.3;
const DUCK_RAMP = 0.25;

export const audioSettings = (doc: ProjectDocument): AudioSettings => doc.audio ?? { clips: [], duck: true };

/** Where the clip stops on the timeline (not cut by the video end). */
export const clipEnd = (c: AudioClip) => c.start + Math.max(0, c.duration);

/** The clip as it plays in a video of this length: music marked `toEnd` lasts exactly until the video ends. */
export const liveClip = (c: AudioClip, videoEnd: number): AudioClip => (c.toEnd && c.loop && c.start < videoEnd ? { ...c, duration: videoEnd - c.start } : c);

/** Clips that make sound inside a video of length `videoEnd`. */
export const audibleClips = (doc: ProjectDocument, videoEnd = doc.timeline.duration) =>
  [...audioSettings(doc).clips.map((c) => liveClip(c, videoEnd)), ...(painterOn(doc) ? [] : [...funClips(doc), ...storyClips(doc)])].filter((c) => !c.muted && c.volume > 0 && c.duration > 0 && c.start < videoEnd && c.length - c.trimStart > 0.001);

export interface Segment {
  /** Timeline time the piece starts. */
  when: number;
  /** Where in the source it starts. */
  offset: number;
  /** Seconds it plays. */
  dur: number;
}

/** The pieces of the source a clip plays (one, or several when it loops), cut at the video end. */
export function clipSegments(c: AudioClip, videoEnd: number): Segment[] {
  const end = Math.min(clipEnd(c), videoEnd);
  const piece = c.length - c.trimStart;
  if (c.muted || piece <= 0.001 || end <= c.start) return [];
  const out: Segment[] = [];
  for (let t = c.start; t < end - 1e-6; t += piece) {
    out.push({ when: t, offset: c.trimStart, dur: Math.min(piece, end - t) });
    if (!c.loop) break;
    if (out.length > 10000) break;
  }
  return out;
}

export type Envelope = [time: number, value: number][];

/** Volume over time for one clip: fade in, hold, fade out. */
export function clipEnvelope(c: AudioClip, videoEnd: number): Envelope {
  const end = Math.min(clipEnd(c), videoEnd);
  const len = Math.max(0, end - c.start);
  const v = Math.max(0, c.volume);
  const fi = Math.min(Math.max(0, c.fadeIn), len / 2);
  const fo = Math.min(Math.max(0, c.fadeOut), len / 2);
  const env: Envelope = [[c.start, fi > 0 ? 0 : v]];
  if (fi > 0) env.push([c.start + fi, v]);
  if (fo > 0) env.push([end - fo, v], [end, 0]);
  else env.push([end, v]);
  return env;
}

/** Time spans where a voice clip plays, joined when they touch. */
export function voiceSpans(clips: AudioClip[], videoEnd: number): [number, number][] {
  const spans = clips
    .filter((c) => c.kind === 'voice' && !c.muted && c.volume > 0)
    .map((c) => [c.start, Math.min(clipEnd(c), videoEnd)] as [number, number])
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
  const out: [number, number][] = [];
  for (const s of spans) {
    const last = out[out.length - 1];
    if (last && s[0] <= last[1] + DUCK_RAMP * 2) last[1] = Math.max(last[1], s[1]);
    else out.push([...s]);
  }
  return out;
}

/** Music level over time: full, dipping to DUCK_LEVEL while voices play. */
export function duckEnvelope(clips: AudioClip[], videoEnd: number): Envelope {
  const env: Envelope = [[0, 1]];
  for (const [a, b] of voiceSpans(clips, videoEnd)) {
    const down = Math.max(0, a - DUCK_RAMP);
    env.push([down, 1], [a, DUCK_LEVEL], [b, DUCK_LEVEL], [b + DUCK_RAMP, 1]);
  }
  return env;
}

/** Value of an envelope at time t (straight lines between points, flat outside). */
export function envelopeAt(env: Envelope, t: number): number {
  if (!env.length) return 1;
  if (t <= env[0][0]) return env[0][1];
  for (let i = 1; i < env.length; i++) {
    const [t1, v1] = env[i];
    if (t <= t1) {
      const [t0, v0] = env[i - 1];
      return t1 - t0 < 1e-9 ? v1 : v0 + ((v1 - v0) * (t - t0)) / (t1 - t0);
    }
  }
  return env[env.length - 1][1];
}

/** Programs an AudioParam with an envelope, starting at timeline time `from` = context time `at`. */
function applyEnvelope(param: AudioParam, env: Envelope, from: number, at: number) {
  param.setValueAtTime(envelopeAt(env, from), at);
  for (const [t, v] of env) if (t > from) param.linearRampToValueAtTime(v, at + (t - from));
}

/** Up to this level the mix is not touched at all. */
const SOFT_FROM = 0.8;
/** The loudest mix the limiter can take in (4 = four full-scale sounds at once). */
const SOFT_RANGE = 4;

/** Rounds off a mix that is too loud, so loud music plus a voice does not crackle. Never reaches 1. */
export function softLimit(x: number): number {
  const a = Math.abs(x);
  if (a <= SOFT_FROM) return x;
  const room = 1 - SOFT_FROM;
  return Math.sign(x) * (SOFT_FROM + room * 0.99 * Math.tanh((a - SOFT_FROM) / room));
}

let softCurve: Float32Array<ArrayBuffer> | null = null;

function softLimiter(ctx: BaseAudioContext, destination: AudioNode): AudioNode {
  if (!softCurve) {
    const n = 8001;
    softCurve = new Float32Array(n);
    for (let i = 0; i < n; i++) softCurve[i] = softLimit(((i / (n - 1)) * 2 - 1) * SOFT_RANGE);
  }
  const input = ctx.createGain();
  input.gain.value = 1 / SOFT_RANGE; // a wave shaper only reads -1..1
  const shaper = ctx.createWaveShaper();
  shaper.curve = softCurve;
  input.connect(shaper);
  shaper.connect(destination);
  return input;
}

export interface MixOptions {
  /** Timeline time to start from. */
  from: number;
  /** Context time that matches `from`. */
  at: number;
  videoEnd: number;
  destination: AudioNode;
}

/**
 * Builds the audio graph for all clips that have a decoded buffer, and starts
 * them. Returns the sources so live playback can stop them.
 */
export function scheduleMix(ctx: BaseAudioContext, doc: ProjectDocument, buffers: Map<string, AudioBuffer>, o: MixOptions): AudioBufferSourceNode[] {
  const settings = audioSettings(doc);
  const clips = audibleClips(doc, o.videoEnd);
  const sources: AudioBufferSourceNode[] = [];
  if (!clips.length) return sources;
  const master = softLimiter(ctx, o.destination);
  let duckNode: GainNode | null = null;
  const musicOut = () => {
    if (!settings.duck || !voiceSpans(clips, o.videoEnd).length) return master;
    if (!duckNode) {
      duckNode = ctx.createGain();
      applyEnvelope(duckNode.gain, duckEnvelope(clips, o.videoEnd), o.from, o.at);
      duckNode.connect(master);
    }
    return duckNode;
  };
  for (const c of clips) {
    const buf = buffers.get(c.src);
    if (!buf) continue;
    const segs = clipSegments(c, o.videoEnd).filter((s) => s.when + s.dur > o.from + 1e-4);
    if (!segs.length) continue;
    const gain = ctx.createGain();
    applyEnvelope(gain.gain, clipEnvelope(c, o.videoEnd), o.from, o.at);
    gain.connect(c.kind === 'music' ? musicOut() : master);
    for (const s of segs) {
      const skip = Math.max(0, o.from - s.when);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(gain);
      src.start(o.at + Math.max(0, s.when - o.from), s.offset + skip, s.dur - skip);
      sources.push(src);
    }
  }
  return sources;
}
