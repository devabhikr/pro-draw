/**
 * Built-in sounds, made by the app itself from simple maths (no sound files,
 * nothing to download, free to use in any video). Each one is saved in a
 * project only by its name (`sfx:pencil`), so it costs no space.
 */
import type { AudioKind } from '@/types/document';

export const SAMPLE_RATE = 48000;

export interface BuiltinSound {
  id: string;
  name: string;
  kind: AudioKind;
  /** Seconds. */
  length: number;
  /** Made to repeat smoothly (pencil, brush, tunes). */
  loops?: boolean;
  make(sr: number): [Float32Array, Float32Array];
}

/** Small repeatable random numbers, so a sound is the same every time. */
function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

const mono = (a: Float32Array): [Float32Array, Float32Array] => [a, a.slice()];

/** Filtered noise: one-pole high-pass then low-pass (cut-offs in Hz, low-pass can change over time). */
function noise(n: number, sr: number, seed: number, hp: number, lp: (i: number) => number) {
  const r = rng(seed);
  const out = new Float32Array(n);
  const ah = Math.exp((-2 * Math.PI * hp) / sr);
  let hpPrev = 0;
  let hpOut = 0;
  let lpOut = 0;
  for (let i = 0; i < n; i++) {
    const x = r();
    hpOut = ah * (hpOut + x - hpPrev);
    hpPrev = x;
    const al = 1 - Math.exp((-2 * Math.PI * lp(i)) / sr);
    lpOut += al * (hpOut - lpOut);
    out[i] = lpOut;
  }
  return out;
}

function normalize(a: Float32Array, peak: number) {
  let m = 0;
  for (const v of a) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < a.length; i++) a[i] = (a[i] / m) * peak;
  return a;
}

/** Scratchy strokes: noise shaped by short swells, faded at both ends so it loops cleanly. */
function strokes(len: number, sr: number, seed: number, hp: number, lp: number, rate: number, peak: number) {
  const n = Math.round(len * sr);
  const base = normalize(noise(n, sr, seed, hp, () => lp), 1);
  const r = rng(seed + 7);
  const env = new Float32Array(n);
  const step = 1 / rate;
  for (let t = 0.02; t < len - 0.05; t += step * (0.75 + 0.5 * Math.abs(r()))) {
    const d = step * (0.6 + 0.3 * Math.abs(r()));
    const amp = 0.55 + 0.45 * Math.abs(r());
    const i0 = Math.round(t * sr);
    const i1 = Math.min(n, Math.round((t + d) * sr));
    for (let i = i0; i < i1; i++) {
      const p = (i - i0) / (i1 - i0);
      env[i] = Math.max(env[i], amp * Math.sin(Math.PI * p) ** 0.6);
    }
  }
  for (let i = 0; i < n; i++) base[i] *= env[i];
  return mono(normalize(base, peak));
}

function tone(out: Float32Array, sr: number, at: number, freq: number, dur: number, amp: number, harmonics: number[] = [1], decay = 4) {
  const i0 = Math.round(at * sr);
  const n = Math.min(out.length - i0, Math.round(dur * sr));
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const env = Math.min(1, t / 0.006) * Math.exp(-decay * t) * Math.min(1, (n - i) / (0.02 * sr));
    let v = 0;
    harmonics.forEach((h, k) => (v += h * Math.sin(2 * Math.PI * freq * (k + 1) * t)));
    out[i0 + i] += amp * env * v;
  }
}

const note = (semitonesFromA4: number) => 440 * 2 ** (semitonesFromA4 / 12);
// Semitones from A4 for C major notes.
const N: Record<string, number> = { C3: -21, G3: -14, A3: -12, F3: -16, E3: -17, C4: -9, D4: -7, E4: -5, F4: -4, G4: -2, A4: 0, C5: 3, D5: 5, E5: 7, G5: 10 };

/** A little tune: melody notes on beats (`-` = rest), bass notes every 2 beats. */
function tune(sr: number, bpm: number, melody: string[], bass: string[], pluck: number[], decay: number): [Float32Array, Float32Array] {
  const beat = 60 / bpm;
  const len = melody.length * beat;
  const L = new Float32Array(Math.round(len * sr));
  melody.forEach((m, i) => m !== '-' && tone(L, sr, i * beat, note(N[m]), beat * 1.6, 0.28, pluck, decay));
  bass.forEach((b, i) => b !== '-' && tone(L, sr, i * beat * 2, note(N[b]), beat * 1.9, 0.22, [1, 0.25], decay * 0.6));
  normalize(L, 0.7);
  return mono(L);
}

export const BUILTIN_SOUNDS: BuiltinSound[] = [
  { id: 'sfx:pencil', name: 'Pencil drawing', kind: 'effect', length: 2, loops: true, make: (sr) => strokes(2, sr, 11, 1800, 6000, 6, 0.5) },
  { id: 'sfx:marker', name: 'Marker drawing', kind: 'effect', length: 2, loops: true, make: (sr) => strokes(2, sr, 23, 700, 3000, 3.5, 0.45) },
  { id: 'sfx:brush', name: 'Brush painting', kind: 'effect', length: 2, loops: true, make: (sr) => strokes(2, sr, 37, 150, 1100, 2.2, 0.5) },
  {
    id: 'sfx:pop',
    name: 'Pop',
    kind: 'effect',
    length: 0.25,
    make: (sr) => {
      const a = new Float32Array(Math.round(0.25 * sr));
      let ph = 0;
      for (let i = 0; i < a.length; i++) {
        const t = i / sr;
        ph += (2 * Math.PI * (300 + 700 * Math.exp(-t * 40))) / sr;
        a[i] = Math.sin(ph) * Math.exp(-t * 28) * Math.min(1, t / 0.002);
      }
      return mono(normalize(a, 0.8));
    },
  },
  {
    id: 'sfx:boing',
    name: 'Boing (jump)',
    kind: 'effect',
    length: 0.6,
    make: (sr) => {
      // A spring: the note jumps up, then wobbles as it dies away.
      const a = new Float32Array(Math.round(0.6 * sr));
      let ph = 0;
      for (let i = 0; i < a.length; i++) {
        const t = i / sr;
        ph += (2 * Math.PI * (170 + 330 * Math.min(1, t / 0.16) + 45 * Math.sin(2 * Math.PI * 15 * t) * Math.min(1, t / 0.1))) / sr;
        a[i] = (Math.sin(ph) + 0.3 * Math.sin(2 * ph)) * Math.exp(-t * 7) * Math.min(1, t / 0.005) * Math.min(1, (0.6 - t) / 0.03);
      }
      return mono(normalize(a, 0.8));
    },
  },
  {
    id: 'sfx:bubble',
    name: 'Bubble pop',
    kind: 'effect',
    length: 0.3,
    make: (sr) => {
      // A round "bloop": the note slides up fast, like a bubble bursting.
      const a = new Float32Array(Math.round(0.3 * sr));
      let ph = 0;
      for (let i = 0; i < a.length; i++) {
        const t = i / sr;
        ph += (2 * Math.PI * (380 + 900 * (1 - Math.exp(-t * 30)))) / sr;
        a[i] = (Math.sin(ph) + 0.25 * Math.sin(2 * ph)) * Math.exp(-t * 16) * Math.min(1, t / 0.004);
      }
      return mono(normalize(a, 0.75));
    },
  },
  {
    id: 'sfx:ding',
    name: 'Ding',
    kind: 'effect',
    length: 1.5,
    make: (sr) => {
      const a = new Float32Array(Math.round(1.5 * sr));
      tone(a, sr, 0, 1318.5, 1.5, 1, [1, 0, 0.35, 0, 0.12], 3.2);
      return mono(normalize(a, 0.6));
    },
  },
  {
    id: 'sfx:tick',
    name: 'Tick',
    kind: 'effect',
    length: 0.2,
    make: (sr) => {
      // A small wood block knock.
      const a = new Float32Array(Math.round(0.2 * sr));
      tone(a, sr, 0, 1050, 0.2, 1, [1, 0, 0.3], 45);
      tone(a, sr, 0, 520, 0.2, 0.5, [1], 30);
      return mono(normalize(a, 0.55));
    },
  },
  {
    id: 'sfx:wrong',
    name: 'Oops (wrong)',
    kind: 'effect',
    length: 0.7,
    make: (sr) => {
      // Two low "uh-oh" notes going down, a soft buzzy sound.
      const a = new Float32Array(Math.round(0.7 * sr));
      const buzz = [1, 0.5, 0.33, 0.25, 0.2];
      tone(a, sr, 0, 233, 0.3, 0.5, buzz, 5);
      tone(a, sr, 0.28, 175, 0.42, 0.5, buzz, 4);
      return mono(normalize(a, 0.6));
    },
  },
  {
    id: 'sfx:yes',
    name: 'Yes! (right)',
    kind: 'effect',
    length: 1,
    make: (sr) => {
      // Three bright notes going up.
      const a = new Float32Array(Math.round(1 * sr));
      const bell = [1, 0, 0.3, 0, 0.1];
      tone(a, sr, 0, note(N.C5), 0.5, 0.45, bell, 5);
      tone(a, sr, 0.1, note(N.E5), 0.5, 0.45, bell, 5);
      tone(a, sr, 0.2, note(N.G5), 0.8, 0.5, bell, 3.5);
      return mono(normalize(a, 0.6));
    },
  },
  {
    id: 'sfx:sparkle',
    name: 'Sparkle',
    kind: 'effect',
    length: 1.2,
    make: (sr) => {
      const a = new Float32Array(Math.round(1.2 * sr));
      const r = rng(5);
      for (let k = 0; k < 14; k++) tone(a, sr, k * 0.055 + Math.abs(r()) * 0.03, 2000 + Math.abs(r()) * 2600, 0.35, 0.5 + 0.5 * Math.abs(r()), [1, 0.2], 14);
      return mono(normalize(a, 0.5));
    },
  },
  {
    id: 'sfx:whoosh',
    name: 'Whoosh',
    kind: 'effect',
    length: 0.8,
    make: (sr) => {
      const n = Math.round(0.8 * sr);
      const a = noise(n, sr, 3, 100, (i) => 400 + 3600 * Math.sin((Math.PI * i) / n));
      for (let i = 0; i < n; i++) a[i] *= Math.sin((Math.PI * i) / n) ** 2;
      return mono(normalize(a, 0.6));
    },
  },
  {
    id: 'sfx:tada',
    name: 'Ta-da!',
    kind: 'effect',
    length: 1.8,
    make: (sr) => {
      const a = new Float32Array(Math.round(1.8 * sr));
      const brass = [1, 0.6, 0.4, 0.25, 0.15];
      for (const s of ['C4', 'E4', 'G4']) tone(a, sr, 0, note(N[s]), 0.22, 0.3, brass, 6);
      for (const s of ['C4', 'E4', 'G4', 'C5']) tone(a, sr, 0.25, note(N[s]), 1.5, 0.3, brass, 1.8);
      return mono(normalize(a, 0.65));
    },
  },
  {
    id: 'sfx:clap',
    name: 'Clapping',
    kind: 'effect',
    length: 2.4,
    make: (sr) => {
      // Many hands: short bright noise bursts, a crowd of claps that fades out.
      const n = Math.round(2.4 * sr);
      const L = new Float32Array(n);
      const R = new Float32Array(n);
      const r = rng(77);
      for (const out of [L, R]) {
        for (let k = 0; k < 46; k++) {
          const at = Math.abs(r()) * 2.1;
          const burst = noise(Math.round(0.06 * sr), sr, 100 + k + (out === R ? 500 : 0), 700, () => 4200);
          const i0 = Math.round(at * sr);
          const amp = (0.5 + 0.5 * Math.abs(r())) * (1 - at / 2.4);
          for (let i = 0; i < burst.length && i0 + i < n; i++) out[i0 + i] += burst[i] * amp * Math.exp((-i / sr) * 55);
        }
      }
      return [normalize(L, 0.6), normalize(R, 0.6)];
    },
  },
  {
    id: 'sfx:tune-happy',
    name: 'Happy tune',
    kind: 'music',
    length: 8,
    loops: true,
    make: (sr) =>
      tune(sr, 120, ['C5', 'E5', 'G5', 'E5', 'D5', 'C5', 'D5', 'E5', 'C5', 'A4', 'G4', 'A4', 'C5', 'D5', 'C5', '-'], ['C3', 'G3', 'A3', 'E3', 'F3', 'C3', 'G3', 'C3'], [1, 0.5, 0.15], 3.5),
  },
  {
    id: 'sfx:tune-calm',
    name: 'Calm tune',
    kind: 'music',
    length: 12.8,
    loops: true,
    make: (sr) =>
      tune(sr, 75, ['E4', 'G4', 'C5', 'G4', 'A4', 'G4', 'E4', 'D4', 'E4', 'G4', 'A4', 'C5', 'G4', 'E4', 'D4', '-'], ['C3', 'A3', 'F3', 'G3', 'C3', 'A3', 'G3', 'C3'], [1, 0.3], 1.6),
  },
];

export const builtinSound = (src: string) => BUILTIN_SOUNDS.find((s) => s.id === src);
