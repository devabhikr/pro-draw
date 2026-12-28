/** The sound of a letter video. The same plan plays live in the preview and goes into the exported file. */
import type { Cue, Film } from '@/engine/letters/film';
import { loadSource } from '@/services/audio/audioSources';
import { SAMPLE_RATE } from '@/services/audio/builtinSounds';

const FILES: Partial<Record<Cue['sound'], string>> = Object.fromEntries(['magic', 'bounce', 'chimes', 'triangle', 'win', 'claps', 'xylo-up'].map((n) => [n, `sounds/fx/${n}.mp3`]));

/** How loud each kind of sound is in the mix. */
const LEVEL = { voice: 0.95, file: 0.5, scratch: 0.12, brush: 0.15, pop: 0.3, swish: 0.16 };
/** All voices and all music are brought to the same loudness first (average level). */
const VOICE_RMS = 0.2;
const MUSIC_RMS = 0.06;
/** The music gets this quiet while somebody talks. */
const DUCKED = 0.45;

type Point = [t: number, value: number];

/** How loud the music is over time: softer from each line's start to its end. */
export function duckPoints(film: Film): Point[] {
  const talks: [number, number][] = [];
  for (const s of [...film.said].filter((x) => x.src).sort((a, b) => a.t - b.t)) {
    const last = talks[talks.length - 1];
    // Short breaks between lines do not bring the music back.
    if (last && s.t - last[1] < 0.8) last[1] = Math.max(last[1], s.t + s.length);
    else talks.push([s.t, s.t + s.length]);
  }
  return talks.flatMap(([a, b]): Point[] => [
    [a - 0.2, 1],
    [a, DUCKED],
    [b, DUCKED],
    [b + 0.4, 1],
  ]);
}

export function levelAt(points: Point[], t: number): number {
  const i = points.findIndex((p) => p[0] > t);
  if (!points.length) return 1;
  if (i === 0) return points[0][1];
  if (i < 0) return points[points.length - 1][1];
  const [t0, a] = points[i - 1];
  const [t1, b] = points[i];
  return a + ((b - a) * (t - t0)) / (t1 - t0);
}

function automate(param: AudioParam, points: Point[], from: number, at: number) {
  param.setValueAtTime(levelAt(points, from), at);
  for (const [t, v] of points) if (t > from) param.linearRampToValueAtTime(v, at + t - from);
}

// ---------------------------------------------------------------- made sounds

const made = new Map<string, AudioBuffer>();
function make(name: string, seconds: number, sample: (t: number, noise: () => number) => number): AudioBuffer {
  let buf = made.get(name);
  if (!buf) {
    buf = new AudioBuffer({ length: Math.round(seconds * SAMPLE_RATE), sampleRate: SAMPLE_RATE, numberOfChannels: 1 });
    const d = buf.getChannelData(0);
    let r = 7;
    const noise = () => ((r = (r * 16807) % 2147483647) / 2147483647) * 2 - 1;
    for (let i = 0; i < d.length; i++) d[i] = sample(i / SAMPLE_RATE, noise);
    made.set(name, buf);
  }
  return buf;
}

/** Hiss that is only loud between two pitches (made with two simple filters). */
function hiss(low: number, high: number) {
  const a = 1 - Math.exp((-2 * Math.PI * high) / SAMPLE_RATE);
  const b = 1 - Math.exp((-2 * Math.PI * low) / SAMPLE_RATE);
  // The filters make it softer; this brings it back.
  const gain = 1.6 / Math.sqrt(a);
  let x = 0;
  let y = 0;
  return (noise: () => number) => {
    x += a * (noise() - x);
    y += b * (x - y);
    return Math.max(-1, Math.min(1, (x - y) * gain));
  };
}

/** Long enough for any stroke: it repeats. */
const RUB = 6;
function madeSound(sound: Cue['sound']): AudioBuffer {
  if (sound === 'pop') return make('pop', 0.12, (t) => Math.sin(2 * Math.PI * (420 * t + 3200 * t * t)) * Math.exp(-28 * t));
  if (sound === 'swish') {
    const h = hiss(300, 3000);
    return make('swish', 0.5, (t, n) => h(n) * Math.sin(Math.PI * t * 2) ** 2);
  }
  const pencil = sound === 'scratch';
  const h = pencil ? hiss(2200, 6500) : hiss(500, 2200);
  // The hand goes to and fro.
  return make(sound, RUB, (t, n) => h(n) * (0.55 + 0.45 * Math.sin(t * (pencil ? 34 : 22) + 2 * Math.sin(t * 5))));
}

// ---------------------------------------------------------------- loading

export interface LetterSounds {
  buffers: Map<string, AudioBuffer>;
  /** What could not be read. */
  failed: number;
}

const sourcesOf = (film: Film): string[] => {
  const { video } = film;
  const out = new Set<string>();
  for (const s of film.said) if (s.src) out.add(s.src);
  if (video.effects) for (const c of film.cues) if (FILES[c.sound]) out.add(FILES[c.sound]!);
  if (video.music) out.add(video.music);
  return [...out];
};

export async function loadLetterSounds(film: Film): Promise<LetterSounds> {
  const buffers = new Map<string, AudioBuffer>();
  let failed = 0;
  await Promise.all(
    sourcesOf(film).map((src) =>
      loadSource(src).then(
        (b) => buffers.set(src, b),
        () => failed++,
      ),
    ),
  );
  return { buffers, failed };
}

const levels = new WeakMap<AudioBuffer, number>();
/** How loud a sound is where there is sound (quiet gaps do not count). */
function rms(buf: AudioBuffer): number {
  let v = levels.get(buf);
  if (v === undefined) {
    const d = buf.getChannelData(0);
    let sum = 0;
    let n = 0;
    for (let i = 0; i < d.length; i++)
      if (Math.abs(d[i]) > 0.004) {
        sum += d[i] * d[i];
        n++;
      }
    levels.set(buf, (v = n ? Math.sqrt(sum / n) : 1));
  }
  return v;
}

// ---------------------------------------------------------------- playing

/**
 * Puts every sound of the film on the clock of `ctx`: film time `from` is heard at `at`.
 * Gives the running sounds, so the preview can stop them.
 */
export function scheduleLetters(ctx: BaseAudioContext, film: Film, buffers: Map<string, AudioBuffer>, { from, at, destination }: { from: number; at: number; destination: AudioNode }): AudioScheduledSourceNode[] {
  const { video } = film;
  const running: AudioScheduledSourceNode[] = [];
  // Everything together stays under the limit, softly.
  const soft = ctx.createWaveShaper();
  soft.curve = Float32Array.from({ length: 2049 }, (_, i) => Math.tanh(((i - 1024) / 1024) * 2.1) * 0.95);
  const half = ctx.createGain();
  half.gain.value = 0.5;
  half.connect(soft);
  soft.connect(destination);

  const play = (buf: AudioBuffer, t: number, volume: number, out: AudioNode = half) => {
    const late = from - t;
    if (late >= buf.duration) return;
    const s = ctx.createBufferSource();
    const g = ctx.createGain();
    s.buffer = buf;
    g.gain.value = volume;
    s.connect(g).connect(out);
    s.start(at + Math.max(0, -late), Math.max(0, late));
    running.push(s);
  };
  /** The pencil or the brush, as long as its stroke. */
  const rub = (cue: Cue, volume: number) => {
    const end = cue.t + cue.length!;
    if (end <= from) return;
    const s = ctx.createBufferSource();
    const g = ctx.createGain();
    s.buffer = madeSound(cue.sound);
    s.loop = true;
    const start = Math.max(cue.t, from);
    automate(
      g.gain,
      [
        [cue.t, 0],
        [cue.t + Math.min(0.03, cue.length! / 2), volume],
        [Math.max(cue.t + cue.length! / 2, end - 0.05), volume],
        [end, 0],
      ],
      start,
      at + start - from,
    );
    s.connect(g).connect(half);
    s.start(at + start - from, (cue.t * 1.7) % (RUB - 1));
    s.stop(at + end - from);
    running.push(s);
  };

  for (const s of film.said) {
    const buf = s.src && buffers.get(s.src);
    if (buf) play(buf, s.t, LEVEL.voice * video.voiceVolume * Math.min(8, VOICE_RMS / rms(buf)));
  }
  if (video.effects)
    for (const c of film.cues) {
      const file = FILES[c.sound];
      if (file) {
        const buf = buffers.get(file);
        if (buf) play(buf, c.t, LEVEL.file * c.gain);
      } else if (c.sound === 'scratch' || c.sound === 'brush') rub(c, LEVEL[c.sound]);
      else play(madeSound(c.sound), c.t, LEVEL[c.sound as 'pop' | 'swish'] * c.gain);
    }
  const music = video.music && buffers.get(video.music);
  if (music && video.musicVolume > 0 && from < film.total) {
    const s = ctx.createBufferSource();
    s.buffer = music;
    s.loop = true;
    const volume = ctx.createGain();
    volume.gain.value = (MUSIC_RMS / rms(music)) * video.musicVolume;
    const duck = ctx.createGain();
    automate(duck.gain, duckPoints(film), from, at);
    const fade = ctx.createGain();
    const end = film.total;
    automate(
      fade.gain,
      [
        [0, 0],
        [0.4, 1],
        [Math.max(0.5, end - 1.2), 1],
        [Math.max(0.6, end), 0],
      ],
      from,
      at,
    );
    s.connect(volume).connect(duck).connect(fade).connect(half);
    s.start(at, from % music.duration);
    s.stop(at + end - from);
    running.push(s);
  }
  return running;
}

/** The whole sound in one piece, for the exported file. */
export async function mixLetters(film: Film, seconds: number): Promise<{ buffer: AudioBuffer; failed: number }> {
  const { buffers, failed } = await loadLetterSounds(film);
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * SAMPLE_RATE), SAMPLE_RATE);
  scheduleLetters(ctx, film, buffers, { from: 0, at: 0, destination: ctx.destination });
  return { buffer: await ctx.startRendering(), failed };
}
