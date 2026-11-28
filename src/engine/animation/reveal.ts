/**
 * Reveal animation: a cover layer (solid colour, white by default) is erased
 * by recorded "reveal strokes" to uncover the artwork below. The artwork itself
 * is never modified, and the strokes are stored as data on the cover layer, so
 * the reveal can be replayed deterministically at any time (timeline scrub,
 * playback, video export) and re-timed with speed / pause settings.
 *
 * Pure scheduling lives in `revealSchedule` (unit-tested); `RevealPlayer`
 * renders the cover at a given time incrementally into its own canvas.
 */
import type { Layer, RevealBrush, RevealData, RevealStroke } from '@/types/document';
import { Stroke, type BrushSettings } from '../brushes/brushEngine';

export const DEFAULT_REVEAL: RevealData = { coverColor: '#ffffff', strokes: [], speed: 1, maxGap: 0.4, leadIn: 0.5 };

export const DEFAULT_REVEAL_BRUSH: RevealBrush = { size: 70, hardness: 0.6, opacity: 1, flow: 1, smoothing: 0.45, spacing: 0.08, pressureSize: true };

export const revealBrushSettings = (b: RevealBrush): BrushSettings => ({ kind: 'eraser', pressureOpacity: false, color: '#000000', ...b });

export interface ScheduledStroke {
  index: number;
  /** Seconds on the timeline. */
  start: number;
  end: number;
}

/** Duration of the recorded stroke in seconds (at speed 1). */
export const strokeDuration = (s: RevealStroke) => (s.points.length >= 4 ? s.points[s.points.length - 1] / 1000 : 0);

/**
 * Places each stroke on the timeline: lead-in, then strokes in recording order
 * separated by the pause the artist took (capped at maxGap), all divided by speed.
 * A minimum duration keeps single-click dabs visible for at least one frame.
 */
export function revealSchedule(r: RevealData): { strokes: ScheduledStroke[]; total: number } {
  const speed = Math.max(0.05, r.speed);
  let t = Math.max(0, r.leadIn);
  const out: ScheduledStroke[] = [];
  r.strokes.forEach((s, i) => {
    if (i > 0) t += Math.min(Math.max(0, s.pauseBefore), Math.max(0, r.maxGap)) / speed;
    const d = Math.max(1 / 60, strokeDuration(s) / speed);
    out.push({ index: i, start: t, end: t + d });
    t += d;
  });
  return { strokes: out, total: out.length ? t : 0 };
}

export function fillCover(c: HTMLCanvasElement, color: string) {
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1;
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.restore();
}

const pointAt = (s: RevealStroke, i: number) => ({ x: s.points[i * 4], y: s.points[i * 4 + 1], pressure: s.points[i * 4 + 2], t: s.points[i * 4 + 3] });

/** Replays the whole stroke onto a canvas (used to rebuild the cover after a colour change). */
export function replayStroke(target: HTMLCanvasElement, s: RevealStroke, upToMs = Infinity, from?: Stroke): Stroke {
  const st = from ?? new Stroke(target, '', revealBrushSettings(s.brush), { erase: true, usePressure: s.usePressure, skipUndo: true });
  const n = s.points.length / 4;
  for (let i = st.recorded.length; i < n; i++) {
    const p = pointAt(s, i);
    if (p.t > upToMs) break;
    st.add(p);
  }
  return st;
}

/** Renders the full (end-state) cover: colour minus every stroke. */
export function renderFullCover(target: HTMLCanvasElement, r: RevealData) {
  fillCover(target, r.coverColor);
  for (const s of r.strokes) replayStroke(target, s).end();
}

/**
 * Incremental renderer for one cover layer. `renderAt(t)` only draws what is
 * new since the last call when time moves forward; going back (or a change to
 * the reveal data) starts again from a clean cover.
 */
export class RevealPlayer {
  readonly canvas: HTMLCanvasElement;
  private data: RevealData | null = null;
  private time = -1;
  private strokeIdx = 0;
  private current: Stroke | null = null;
  private schedule: ScheduledStroke[] = [];

  constructor(width: number, height: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
  }

  private reset(r: RevealData) {
    this.data = r;
    this.schedule = revealSchedule(r).strokes;
    this.strokeIdx = 0;
    this.current = null;
    this.time = -1;
    fillCover(this.canvas, r.coverColor);
  }

  renderAt(r: RevealData, t: number, width: number, height: number) {
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.data = null;
    }
    if (r !== this.data || t < this.time) this.reset(r);
    this.time = t;
    const speed = Math.max(0.05, r.speed);
    while (this.strokeIdx < this.schedule.length) {
      const sc = this.schedule[this.strokeIdx];
      if (t < sc.start) break;
      const s = r.strokes[sc.index];
      if (t >= sc.end) {
        replayStroke(this.canvas, s, Infinity, this.current ?? undefined).end();
        this.current = null;
        this.strokeIdx++;
        continue;
      }
      this.current = replayStroke(this.canvas, s, (t - sc.start) * speed * 1000, this.current ?? undefined);
      break;
    }
  }
}

const players = new Map<string, RevealPlayer>();

/** Shared player per cover layer (live view, export). */
export function revealPlayerFor(layerId: string, width: number, height: number): RevealPlayer {
  let p = players.get(layerId);
  if (!p) {
    p = new RevealPlayer(width, height);
    players.set(layerId, p);
  }
  return p;
}

export const isRevealCover = (l: Layer | undefined): l is Layer & { reveal: RevealData } => !!l && l.type === 'mask' && !!l.reveal;

/** Latest end time across all reveal covers in the document. */
export function revealTotal(layers: Record<string, Layer>): number {
  let total = 0;
  for (const l of Object.values(layers)) if (isRevealCover(l)) total = Math.max(total, revealSchedule(l.reveal).total);
  return total;
}
