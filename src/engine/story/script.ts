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
export function placeScript(lines: ScriptLine[], steps: Pick<StoryStep, 'phase'>[], voiceEnd: number): { pieces: Piece[]; unused: number } {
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
