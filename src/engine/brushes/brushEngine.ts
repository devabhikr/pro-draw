/**
 * Stamp-based raster brush engine.
 *
 * A stroke is rendered into a private stroke buffer at full strength and
 * composited onto the layer with the brush opacity when the stroke ends. This
 * keeps opacity consistent along a stroke (no dark overlaps), like
 * Krita/Photoshop. Erasers and the reveal eraser work directly on the target
 * with destination-out. Every stroke records its dirty rectangle so undo stores
 * only the pixels it touched.
 */
import type { Vec2 } from '@/types/document';
import { clampRect, ctxOf, type RasterPatch, type RasterRect } from '../raster/surfaces';

export type BrushKind = 'pencil' | 'brush' | 'soft' | 'marker' | 'airbrush' | 'eraser';

export interface BrushSettings {
  kind: BrushKind;
  size: number; // diameter in document px
  opacity: number; // 0..1, applied per stroke
  flow: number; // 0..1, per stamp
  hardness: number; // 0..1
  spacing: number; // fraction of diameter between stamps
  smoothing: number; // 0..1 input stabilizer
  pressureSize: boolean;
  pressureOpacity: boolean;
  color: string;
}

export const BRUSH_PRESETS: Record<BrushKind, Omit<BrushSettings, 'color'>> = {
  pencil: { kind: 'pencil', size: 3, opacity: 1, flow: 1, hardness: 1, spacing: 0.08, smoothing: 0.2, pressureSize: true, pressureOpacity: true },
  brush: { kind: 'brush', size: 18, opacity: 1, flow: 0.9, hardness: 0.8, spacing: 0.08, smoothing: 0.35, pressureSize: true, pressureOpacity: false },
  soft: { kind: 'soft', size: 60, opacity: 0.8, flow: 0.25, hardness: 0, spacing: 0.1, smoothing: 0.3, pressureSize: false, pressureOpacity: true },
  marker: { kind: 'marker', size: 22, opacity: 0.6, flow: 1, hardness: 0.9, spacing: 0.05, smoothing: 0.3, pressureSize: false, pressureOpacity: false },
  airbrush: { kind: 'airbrush', size: 80, opacity: 1, flow: 0.06, hardness: 0, spacing: 0.05, smoothing: 0.2, pressureSize: false, pressureOpacity: true },
  eraser: { kind: 'eraser', size: 30, opacity: 1, flow: 1, hardness: 0.7, spacing: 0.08, smoothing: 0.2, pressureSize: true, pressureOpacity: false },
};

// ---------------------------------------------------------------- tips

const tipCache = new Map<string, HTMLCanvasElement>();

/** A round brush tip with a hardness falloff, tinted with the colour. */
export function brushTip(diameter: number, hardness: number, color: string): HTMLCanvasElement {
  const d = Math.max(1, Math.round(diameter * 2) / 2);
  const key = `${d}|${hardness.toFixed(2)}|${color}`;
  let tip = tipCache.get(key);
  if (tip) return tip;
  const size = Math.max(2, Math.ceil(d) + 2);
  tip = document.createElement('canvas');
  tip.width = tip.height = size;
  const ctx = tip.getContext('2d')!;
  const r = d / 2;
  const c = size / 2;
  if (hardness >= 0.99 || d <= 2) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(c, c, Math.max(0.5, r), 0, Math.PI * 2);
    ctx.fill();
  } else {
    const g = ctx.createRadialGradient(c, c, 0, c, c, r);
    const rgb = hexToRgb(color);
    g.addColorStop(0, `rgba(${rgb},1)`);
    g.addColorStop(Math.max(0.01, hardness), `rgba(${rgb},1)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  if (tipCache.size > 200) tipCache.clear();
  tipCache.set(key, tip);
  return tip;
}

export function hexToRgb(hex: string): string {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((x) => x + x).join('') : h;
  const n = parseInt(v.slice(0, 6), 16) || 0;
  return `${(n >> 16) & 255},${(n >> 8) & 255},${n & 255}`;
}

// ---------------------------------------------------------------- stroke

export interface StrokePoint extends Vec2 {
  pressure: number;
  t: number; // ms since stroke start
}

export interface StrokeOptions {
  /** Draw directly on the target with destination-out (erasers / reveal). */
  erase: boolean;
  /** Use pressure (false for mouse input, which reports a constant). */
  usePressure: boolean;
  /** Skip the undo snapshot (replay / rendering only). */
  skipUndo?: boolean;
}

/**
 * One brush stroke against a target canvas. Call `add()` for each input point,
 * then `end()` which returns the undo patch.
 */
export class Stroke {
  private buffer: HTMLCanvasElement | null = null;
  private backup: HTMLCanvasElement | null = null;
  private last: StrokePoint | null = null;
  private smoothed: Vec2 | null = null;
  private residue = 0;
  private dirty: { x0: number; y0: number; x1: number; y1: number } | null = null;
  readonly recorded: StrokePoint[] = [];
  private sprayTimer: ReturnType<typeof setInterval> | null = null;

  constructor(
    readonly target: HTMLCanvasElement,
    readonly layerId: string,
    readonly brush: BrushSettings,
    readonly opts: StrokeOptions,
  ) {
    // Snapshot for undo: a GPU copy is far cheaper than getImageData of the whole canvas.
    if (!opts.skipUndo) {
      this.backup = document.createElement('canvas');
      this.backup.width = target.width;
      this.backup.height = target.height;
      this.backup.getContext('2d')!.drawImage(target, 0, 0);
    }
    if (!opts.erase) {
      this.buffer = document.createElement('canvas');
      this.buffer.width = target.width;
      this.buffer.height = target.height;
    }
  }

  /** The live stroke buffer (shown above the layer with the brush opacity while painting). */
  get previewCanvas(): HTMLCanvasElement | null {
    return this.buffer;
  }

  private markDirty(x: number, y: number, r: number) {
    const pad = r + 2;
    if (!this.dirty) this.dirty = { x0: x - pad, y0: y - pad, x1: x + pad, y1: y + pad };
    else {
      this.dirty.x0 = Math.min(this.dirty.x0, x - pad);
      this.dirty.y0 = Math.min(this.dirty.y0, y - pad);
      this.dirty.x1 = Math.max(this.dirty.x1, x + pad);
      this.dirty.y1 = Math.max(this.dirty.y1, y + pad);
    }
  }

  private stamp(x: number, y: number, pressure: number) {
    const b = this.brush;
    const p = this.opts.usePressure ? Math.max(0.05, pressure) : 1;
    const d = b.size * (b.pressureSize ? 0.25 + 0.75 * p : 1);
    const alpha = b.flow * (b.pressureOpacity ? p : 1) * (this.opts.erase ? b.opacity : 1);
    const ctx = this.opts.erase ? ctxOf(this.target) : this.buffer!.getContext('2d')!;
    ctx.save();
    ctx.globalAlpha = Math.min(1, alpha);
    ctx.globalCompositeOperation = this.opts.erase ? 'destination-out' : 'source-over';
    if (b.kind === 'airbrush') {
      // Spray: scattered soft dots inside the radius.
      const tip = brushTip(Math.max(1, d * 0.08), 0.3, b.color);
      const n = Math.max(4, Math.round(d * 0.6));
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * d * 0.5;
        ctx.drawImage(tip, x + Math.cos(a) * r - tip.width / 2, y + Math.sin(a) * r - tip.height / 2);
      }
    } else if (b.kind === 'marker') {
      // Chisel tip: a flat ellipse at a fixed angle.
      const tip = brushTip(d, b.hardness, b.color);
      ctx.translate(x, y);
      ctx.rotate(-Math.PI / 4);
      ctx.scale(1, 0.35);
      ctx.drawImage(tip, -tip.width / 2, -tip.height / 2);
    } else {
      const tip = brushTip(d, b.hardness, b.color);
      ctx.drawImage(tip, x - tip.width / 2, y - tip.height / 2);
    }
    ctx.restore();
    this.markDirty(x, y, d / 2);
  }

  add(raw: StrokePoint) {
    this.recorded.push(raw);
    // Input stabilizer: exponential smoothing toward the raw point.
    const k = Math.min(0.92, this.brush.smoothing * 0.92);
    const pt = this.smoothed ? { x: this.smoothed.x + (raw.x - this.smoothed.x) * (1 - k), y: this.smoothed.y + (raw.y - this.smoothed.y) * (1 - k) } : { x: raw.x, y: raw.y };
    this.smoothed = pt;
    const cur: StrokePoint = { ...raw, x: pt.x, y: pt.y };
    if (!this.last) {
      this.stamp(cur.x, cur.y, cur.pressure);
      this.last = cur;
      if (this.brush.kind === 'airbrush') this.sprayTimer = setInterval(() => this.last && this.stamp(this.last.x, this.last.y, this.last.pressure), 40);
      return;
    }
    const dx = cur.x - this.last.x;
    const dy = cur.y - this.last.y;
    const dist = Math.hypot(dx, dy);
    const step = Math.max(0.5, this.brush.size * this.brush.spacing);
    let t = step - this.residue;
    while (t <= dist) {
      const f = t / dist;
      this.stamp(this.last.x + dx * f, this.last.y + dy * f, this.last.pressure + (cur.pressure - this.last.pressure) * f);
      t += step;
    }
    this.residue = dist - (t - step);
    this.last = cur;
  }

  /** Composites the stroke and returns an undo patch (null if nothing changed). */
  end(): RasterPatch | null {
    if (this.sprayTimer) clearInterval(this.sprayTimer);
    const target = this.target;
    if (this.buffer) {
      const ctx = ctxOf(target);
      ctx.save();
      ctx.globalAlpha = this.brush.opacity;
      ctx.drawImage(this.buffer, 0, 0);
      ctx.restore();
    }
    if (!this.dirty || !this.backup) return null;
    const rect = clampRect({ x: this.dirty.x0, y: this.dirty.y0, w: this.dirty.x1 - this.dirty.x0, h: this.dirty.y1 - this.dirty.y0 }, target.width, target.height);
    if (!rect) return null;
    return snapshotPatch(this.layerId, this.backup, target, rect);
  }

  cancel() {
    if (this.sprayTimer) clearInterval(this.sprayTimer);
    if (!this.backup) return;
    const ctx = ctxOf(this.target);
    ctx.clearRect(0, 0, this.target.width, this.target.height);
    ctx.drawImage(this.backup, 0, 0);
  }
}

export function snapshotPatch(layerId: string, before: HTMLCanvasElement, after: HTMLCanvasElement, rect: RasterRect): RasterPatch {
  return {
    layerId,
    rect,
    before: before.getContext('2d', { willReadFrequently: true })!.getImageData(rect.x, rect.y, rect.w, rect.h),
    after: ctxOf(after).getImageData(rect.x, rect.y, rect.w, rect.h),
  };
}

/** Records a whole-surface change (fill, clear, merge) as an undo patch. */
export function beginSurfaceEdit(target: HTMLCanvasElement, layerId: string) {
  const backup = document.createElement('canvas');
  backup.width = target.width;
  backup.height = target.height;
  backup.getContext('2d')!.drawImage(target, 0, 0);
  return (rect?: RasterRect): RasterPatch | null => {
    const r = clampRect(rect ?? { x: 0, y: 0, w: target.width, h: target.height }, target.width, target.height);
    return r ? snapshotPatch(layerId, backup, target, r) : null;
  };
}
