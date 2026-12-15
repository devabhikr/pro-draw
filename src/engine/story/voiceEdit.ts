/**
 * Small voice editor for your own voice file: the voice (one mono sound) and the
 * line marks on it (where each line starts). Cut, copy, paste, trim the quiet ends
 * and move a mark. Every edit gives a new voice; the old one is kept for undo.
 */
import { trimQuiet } from './script';

export interface VoiceMark {
  /** Where the line starts, seconds. */
  start: number;
  text: string;
  /** Step number you wrote (1 = first), if any. */
  step?: number;
}

export interface EditedVoice {
  pcm: Float32Array;
  rate: number;
  marks: VoiceMark[];
}

const clampT = (v: EditedVoice, t: number) => Math.max(0, Math.min(v.pcm.length / v.rate, t));
const at = (v: EditedVoice, t: number) => Math.round(clampT(v, t) * v.rate);

/** Removes the part from a to b (seconds). Marks after it move back; marks inside go to the cut. */
export function cutPart(v: EditedVoice, a: number, b: number): EditedVoice {
  const i = at(v, Math.min(a, b));
  const j = at(v, Math.max(a, b));
  if (j <= i) return v;
  const pcm = new Float32Array(v.pcm.length - (j - i));
  pcm.set(v.pcm.subarray(0, i), 0);
  pcm.set(v.pcm.subarray(j), i);
  const ta = i / v.rate;
  const len = (j - i) / v.rate;
  const marks = v.marks.map((m) => ({ ...m, start: m.start >= ta + len ? m.start - len : m.start > ta ? ta : m.start }));
  return { ...v, pcm, marks };
}

/** A copy of the part from a to b (seconds). */
export function copyPart(v: EditedVoice, a: number, b: number): Float32Array {
  return v.pcm.slice(at(v, Math.min(a, b)), at(v, Math.max(a, b)));
}

/** Puts a copied part in at time t. Marks after t move on. */
export function pastePart(v: EditedVoice, t: number, clip: Float32Array): EditedVoice {
  if (!clip.length) return v;
  const i = at(v, t);
  const pcm = new Float32Array(v.pcm.length + clip.length);
  pcm.set(v.pcm.subarray(0, i), 0);
  pcm.set(clip, i);
  pcm.set(v.pcm.subarray(i), i + clip.length);
  const ti = i / v.rate;
  const len = clip.length / v.rate;
  return { ...v, pcm, marks: v.marks.map((m) => (m.start > ti + 1e-6 ? { ...m, start: m.start + len } : m)) };
}

/** Where the talking starts and ends (seconds), with a tiny gap kept. */
export function talkSpan(v: EditedVoice): [number, number] {
  const [a, b] = trimQuiet(v.pcm, v.rate, 0, v.pcm.length);
  return b > a ? [a / v.rate, b / v.rate] : [0, v.pcm.length / v.rate];
}

/** Cuts the quiet bits at the start and the end of the voice. */
export function trimEnds(v: EditedVoice): EditedVoice {
  const [a, b] = talkSpan(v);
  return cutPart(cutPart(v, b, v.pcm.length / v.rate), 0, a);
}

/** Moves mark k to time t, kept between its neighbours (lines stay in order). */
export function moveMark(v: EditedVoice, k: number, t: number): EditedVoice {
  const gap = 0.1;
  const lo = k > 0 ? v.marks[k - 1].start + gap : 0;
  const hi = k < v.marks.length - 1 ? v.marks[k + 1].start - gap : v.pcm.length / v.rate - gap;
  const start = Math.max(lo, Math.min(hi, t));
  return { ...v, marks: v.marks.map((m, i) => (i === k ? { ...m, start } : m)) };
}

/** The wave to draw: for each of `cols` columns from t0 to t1, the lowest and highest value. */
export function wavePeaks(v: EditedVoice, t0: number, t1: number, cols: number): Float32Array {
  const out = new Float32Array(cols * 2);
  const a = t0 * v.rate;
  const per = ((t1 - t0) * v.rate) / cols;
  for (let c = 0; c < cols; c++) {
    const i0 = Math.max(0, Math.floor(a + c * per));
    const i1 = Math.min(v.pcm.length, Math.max(i0 + 1, Math.floor(a + (c + 1) * per)));
    let lo = 0;
    let hi = 0;
    // Long columns: look at up to ~400 samples (fast enough to redraw while dragging).
    const stepI = Math.max(1, Math.floor((i1 - i0) / 400));
    for (let i = i0; i < i1; i += stepI) {
      const s = v.pcm[i];
      if (s < lo) lo = s;
      if (s > hi) hi = s;
    }
    out[c * 2] = lo;
    out[c * 2 + 1] = hi;
  }
  return out;
}
