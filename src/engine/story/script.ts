/**
 * Own voice file with a timed script: you make one voice file outside the app
 * and write when each line starts ("0:03 First draw a big circle"). The app cuts
 * the voice at those times and puts each piece on its step.
 */
import type { StoryStep } from './story';
import { colourName } from './templates';

export interface ScriptLine {
  /** Where the line starts in the voice file, seconds. */
  start: number;
  /** Where it ends (only from subtitle files); else it runs to the next line. */
  end?: number;
  /** Step number from the step list (1 = first), when written. */
  step?: number;
  text: string;
}

/** "3", "3.5", "0:03", "1:02.5", "00:01:02,500" → seconds (null when not a time). */
export function parseTime(s: string): number | null {
  const m = /^(?:(\d+):)?(?:(\d+):)?(\d+(?:[.,]\d+)?)$/.exec(s.trim());
  if (!m) return null;
  const parts = [m[1], m[2], m[3]].filter((x) => x !== undefined).map((x) => parseFloat(x!.replace(',', '.')));
  return parts.reduce((t, p) => t * 60 + p, 0);
}

const TIME = String.raw`\d+(?::\d+){0,2}(?:[.,]\d+)?`;

/**
 * Reads the script. Each line: a time, then (if you want) the step number, then the words.
 * "0:03 First draw a big circle", "[0:03] 2. Now the rays", "0:03 - #2 Now the rays".
 * Subtitle files (SRT / VTT, "00:00:03,000 --> 00:00:05,200") work too.
 */
export function parseScript(text: string): ScriptLine[] {
  const out: ScriptLine[] = [];
  const rows = text.replace(/\r/g, '').split('\n');
  const srt = new RegExp(String.raw`^\s*(${TIME})\s*-->\s*(${TIME})`);
  const plain = new RegExp(String.raw`^\s*[\[(]?(${TIME})(?=[\s\])\-–:|]|$)[\])]?\s*[-–:|]?\s*(.*)$`);
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const sm = srt.exec(row);
    if (sm) {
      // Subtitle: the words are on the next lines, until an empty line.
      const words: string[] = [];
      while (i + 1 < rows.length && rows[i + 1].trim()) words.push(rows[++i].trim());
      const start = parseTime(sm[1]);
      const end = parseTime(sm[2]);
      if (start !== null) out.push({ ...stepOf(words.join(' ')), start, end: end !== null && end > start ? end : undefined });
      continue;
    }
    const pm = plain.exec(row);
    if (!pm) continue;
    // A plain number on its own line is a subtitle counter, not a time.
    if (!pm[2].trim() && /^\s*\d+\s*$/.test(row)) continue;
    const start = parseTime(pm[1]);
    if (start === null) continue;
    out.push({ ...stepOf(pm[2]), start });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** "#2 words", "2. words", "2) words", "Step 2: words" → step 2. */
function stepOf(s: string): { step?: number; text: string } {
  const m = /^\s*(?:#\s*(\d+)|step\s*(\d+)\s*[:.)-]?|(\d+)\s*[.)])\s*(.*)$/i.exec(s);
  if (!m) return { text: s.trim() };
  return { step: Number(m[1] ?? m[2] ?? m[3]), text: m[4].trim() };
}

/** Name of a step for the list: "Draw (red)", "Colour sky blue". */
export function stepLabel(st: Pick<StoryStep, 'phase' | 'colour'>, lang: 'en' | 'hi' = 'en'): string {
  const c = st.colour ? colourName(st.colour, lang) : '';
  return st.phase === 'draw' ? `Draw${c ? ` (${c})` : ''}` : `Colour${c ? ` ${c}` : ''}`;
}

/** The numbered step list to copy, to write one voice line per step. */
/** Names the app makes itself ("Line 33", "Blue 2") say nothing new, so they are left out. */
const madeName = (name: string) => !name.trim() || /^[a-z]+(?: [a-z]+)? \d+$/i.test(name.trim());

export function stepListText(steps: Pick<StoryStep, 'phase' | 'colour' | 'name'>[], lang: 'en' | 'hi' = 'en'): string {
  return steps.map((st, i) => `${i + 1}. ${stepLabel(st, lang)}${madeName(st.name) ? '' : ` - ${st.name}`}`).join('\n');
}

/** Where a line can go. */
export type Place = Pick<StoryStep, 'phase'>;

export interface Piece {
  /** Index of the step in the step list. */
  step: number;
  start: number;
  end: number;
  text: string;
}

/**
 * Which piece of the voice goes on which step. Lines with a step number go there;
 * lines without one go to the draw steps in order (colour steps stay quiet),
 * or to every step when there are no draw steps.
 * A piece runs from its time to the next line's time (or the end of the voice).
 */
export function placeScript(lines: ScriptLine[], steps: Place[], voiceEnd: number): { pieces: Piece[]; unused: number } {
  const free = steps.map((s, i) => (s.phase === 'draw' ? i : -1)).filter((i) => i >= 0);
  const order = free.length ? free : steps.map((_, i) => i);
  // Step numbers you wrote are kept for those lines first; the other lines fill the rest in order.
  const ok = (l: ScriptLine) => !!l.step && l.step >= 1 && l.step <= steps.length;
  const taken = new Set<number>(lines.filter(ok).map((l) => l.step! - 1));
  const used = new Set<number>();
  const pieces: Piece[] = [];
  let next = 0;
  let unused = 0;
  lines.forEach((l, k) => {
    const end = Math.min(voiceEnd, l.end ?? lines[k + 1]?.start ?? voiceEnd);
    if (!(end > l.start + 0.05)) {
      unused++;
      return;
    }
    let step = -1;
    if (ok(l)) step = l.step! - 1;
    else {
      while (next < order.length && taken.has(order[next])) next++;
      if (next < order.length) step = order[next++];
    }
    if (step < 0 || used.has(step)) {
      unused++;
      return;
    }
    used.add(step);
    pieces.push({ step, start: l.start, end, text: l.text });
  });
  return { pieces, unused };
}

/** Cuts off quiet bits at the start and end of a piece (keeps a tiny gap). Sample indexes. */
export function trimQuiet(pcm: Float32Array, rate: number, from: number, to: number): [number, number] {
  let peak = 0;
  for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(pcm[i]));
  const th = Math.max(0.004, peak * 0.04);
  let a = from;
  let b = to;
  while (a < b && Math.abs(pcm[a]) < th) a++;
  while (b > a && Math.abs(pcm[b - 1]) < th) b--;
  const pad = Math.round(rate * 0.06);
  return a >= b ? [from, from] : [Math.max(from, a - pad), Math.min(to, b + pad)];
}

/**
 * A script with no times: one line per row, a step number in front if you want
 * ("5. Now colour the sun"). Empty rows and a title-like first row with ":" are kept as lines too,
 * so only truly empty rows are skipped.
 */
export function parsePlainLines(text: string): { step?: number; text: string }[] {
  return text
    .replace(/\r/g, '')
    .split('\n')
    .map((r) => r.trim())
    .filter(Boolean)
    .map(stepOf)
    .filter((l) => l.text);
}

/** Does the script have any times in it? */
export const scriptHasTimes = (text: string) => parseScript(text).length > 0;

const FRAME = 0.02;

/**
 * Picks one pause between every two lines: long pauses, so that each line's talking fits how
 * long its words are. Pauses inside a line do not count as talking. Needs enough pauses.
 */
function bestPauses(gaps: { at: number; len: number }[], on: boolean[], lineLengths: number[]): number[] {
  const n = lineLengths.length;
  const talked = [0];
  for (const v of on) talked.push(talked[talked.length - 1] + (v ? FRAME : 0));
  const all = talked[talked.length - 1];
  /** Talking up to each pause; the end of the voice is the last one. */
  const upTo = [...gaps.map((g) => talked[Math.round(g.at / FRAME)]), all];
  // Short lines take a bit longer than their letters say.
  const units = lineLengths.map((c) => Math.max(1, c) + 3);
  const perUnit = all / units.reduce((a, b) => a + b, 0);
  const usual = gaps.map((g) => g.len).sort((a, b) => b - a)[n - 2];
  // Long enough is enough: voices sometimes stop for long inside a line.
  const badPause = (g: { len: number }) => 4 * Math.max(0, Math.log(usual / g.len));
  const badLength = (talk: number, line: number) => {
    const want = units[line] * perUnit;
    return ((talk - want) / (0.3 * want + 0.2)) ** 2;
  };
  // cost[j]: the best way to end line k at pause j.
  let cost = upTo.map((t, j) => (j < gaps.length ? badLength(t, 0) + badPause(gaps[j]) : Infinity));
  const from: number[][] = [];
  for (let k = 1; k < n; k++) {
    const next = upTo.map(() => Infinity);
    from.push(upTo.map(() => -1));
    for (let j = k; j < upTo.length; j++) {
      const end = j === gaps.length;
      if (end !== (k === n - 1)) continue;
      for (let i = k - 1; i < j; i++) {
        const c = cost[i] + badLength(upTo[j] - upTo[i], k) + (end ? 0 : badPause(gaps[j]));
        if (c < next[j]) [next[j], from[k - 1][j]] = [c, i];
      }
    }
    cost = next;
  }
  const picked: number[] = [];
  for (let k = n - 2, j = gaps.length; k >= 0; k--) picked.unshift(gaps[(j = from[k][j])].at);
  return picked;
}

/**
 * Finds where each of `lines` starts in one voice file, by itself (no times written).
 * It looks for the quiet pauses between lines: the longest pauses near where each line
 * should start (judged by how long its words are) are picked. Works for any language.
 * Returns one start time (seconds) per line, or fewer when the voice has too few pauses.
 */
export function findLineStarts(pcm: Float32Array, rate: number, lineLengths: number[]): number[] {
  const n = lineLengths.length;
  const hop = Math.max(1, Math.round(rate * FRAME));
  const frames = Math.floor(pcm.length / hop);
  if (!n || !frames) return [];
  const rms = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0;
    for (let i = f * hop; i < (f + 1) * hop; i++) s += pcm[i] * pcm[i];
    rms[f] = Math.sqrt(s / hop);
  }
  // "Loud" = talking. The bar is set from the loud parts, so soft and loud files both work.
  const sorted = Float32Array.from(rms).sort();
  const loud = sorted[Math.floor(frames * 0.9)] || 0;
  const th = Math.max(0.002, loud * 0.12);
  const on = Array.from(rms, (v) => v >= th);
  // Ignore tiny clicks: a talking run must be at least 60 ms.
  let f = 0;
  while (f < frames) {
    if (!on[f]) {
      f++;
      continue;
    }
    let g = f;
    while (g < frames && on[g]) g++;
    if ((g - f) * FRAME < 0.06) for (let k = f; k < g; k++) on[k] = false;
    f = g;
  }
  const first = on.indexOf(true);
  const last = on.lastIndexOf(true);
  if (first < 0) return [];
  const t0 = first * FRAME;
  if (n === 1) return [Math.max(0, t0 - 0.05)];
  // Pauses inside the talking: [start of quiet, start of next talking].
  const gaps: { at: number; len: number }[] = [];
  for (let k = first; k <= last; ) {
    if (on[k]) {
      k++;
      continue;
    }
    let e = k;
    while (e <= last && !on[e]) e++;
    const len = (e - k) * FRAME;
    if (len >= 0.12) gaps.push({ at: e * FRAME, len });
    k = e;
  }
  if (!gaps.length) return [Math.max(0, t0 - 0.05)];
  if (gaps.length >= n - 1) return [t0, ...bestPauses(gaps, on, lineLengths)].map((t) => Math.max(0, t - 0.05));
  const span = (last + 1) * FRAME - t0;
  const total = lineLengths.reduce((a, b) => a + Math.max(1, b), 0);
  let acc = 0;
  const expected = lineLengths.slice(0, -1).map((c) => t0 + (span * (acc += Math.max(1, c))) / total);
  const sigma = Math.max(1.2, span / (2 * n));
  const score = (g: { at: number; len: number }, k: number) => g.len / (1 + ((g.at - expected[k]) / sigma) ** 2);
  // Pick n-1 pauses in time order with the best total score (when there are enough).
  const want = Math.min(n - 1, gaps.length);
  const G = gaps.length;
  const best: Float64Array[] = [];
  const from: Int32Array[] = [];
  for (let k = 0; k < want; k++) {
    best.push(new Float64Array(G).fill(-Infinity));
    from.push(new Int32Array(G).fill(-1));
    // The k-th boundary should match the expected line it stands for; when there are too few pauses, match by position.
    const ek = want === n - 1 ? k : Math.round(((k + 1) * (n - 1)) / (want + 1)) - 1;
    let runBest = -Infinity;
    let runIdx = -1;
    for (let j = k; j < G - (want - 1 - k); j++) {
      if (k > 0 && best[k - 1][j - 1] > runBest) {
        runBest = best[k - 1][j - 1];
        runIdx = j - 1;
      }
      const prev = k === 0 ? 0 : runBest;
      if (prev === -Infinity) continue;
      best[k][j] = prev + score(gaps[j], Math.max(0, ek));
      from[k][j] = runIdx;
    }
  }
  let j = -1;
  let top = -Infinity;
  best[want - 1].forEach((v, i) => v > top && ((top = v), (j = i)));
  const picked: number[] = [];
  for (let k = want - 1; k >= 0 && j >= 0; k--) {
    picked.unshift(gaps[j].at);
    j = from[k][j];
  }
  return [Math.max(0, t0 - 0.05), ...picked.map((t) => Math.max(0, t - 0.05))];
}
