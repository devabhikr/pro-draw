import { describe, expect, it } from 'vitest';
import { createDocument } from '@/services/projectService';
import { audibleClips } from '@/engine/audio/audioMix';
import { planPainting, strayTouches } from './plan';
import { layoutPainter, momentAt, PAINT_HOLD, PAINT_START, painterSeconds, showOf } from './show';

/** A yellow round on blue, with a red spot and a black outline. */
function picture(n = 400) {
  const data = new Uint8ClampedArray(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const d = Math.hypot(x - n / 2, y - n / 2);
      const spot = Math.hypot(x - n * 0.5, y - n * 0.6);
      const c = d > n * 0.36 && d < n * 0.37 ? [10, 10, 10] : spot < n * 0.08 ? [220, 40, 40] : d < n * 0.37 ? [250, 210, 60] : [70, 130, 220];
      data.set([...c, 255], (y * n + x) * 4);
    }
  return { data, width: n, height: n };
}

const img = picture();
const plan = planPainting(img);
const page = { width: 1080, height: 1920 };

describe('paint like a painter', () => {
  it('paints the whole picture and ends like it', () => {
    const out = new Float32Array(400 * 400 * 3).fill(255);
    for (const p of plan.parts)
      p.px.forEach((i, k) => {
        const a = p.cover[k] / 255;
        for (let c = 0; c < 3; c++) out[i * 3 + c] = out[i * 3 + c] * (1 - a) + p.rgb[k * 3 + c] * a;
      });
    let diff = 0;
    for (let i = 0; i < 400 * 400; i++) for (let c = 0; c < 3; c++) diff += Math.abs(out[i * 3 + c] - img.data[i * 4 + c]);
    expect(diff / (400 * 400 * 3)).toBeLessThan(4);
  });

  it('paints big colours first and dark lines last, and stays on its own colour', () => {
    expect(plan.parts.length).toBeGreaterThanOrEqual(4);
    expect(plan.parts[0].kind).toBe('area');
    expect(plan.parts[plan.parts.length - 1].kind).toBe('lines');
    const red = plan.parts.findIndex((p) => p.colour[0] > 180 && p.colour[1] < 90);
    const yellow = plan.parts.findIndex((p) => p.colour[0] > 200 && p.colour[1] > 160);
    expect(yellow).toBeGreaterThanOrEqual(0);
    expect(red).toBeGreaterThan(yellow);
    for (const p of plan.parts) expect(strayTouches(plan, p).stray).toBe(0);
  });

  it('keeps pots and picture on the page, apart from each other', () => {
    for (const size of [page, { width: 1920, height: 1080 }, { width: 1000, height: 1000 }]) {
      const l = layoutPainter(size, plan, true);
      expect(l.x).toBeGreaterThanOrEqual(0);
      expect(l.y).toBeGreaterThanOrEqual(0);
      expect(l.x + l.w).toBeLessThanOrEqual(size.width + 0.01);
      expect(l.y + l.h).toBeLessThanOrEqual(size.height + 0.01);
      const t = l.tray!;
      expect(t.x + t.w <= l.x || t.y + t.h <= l.y).toBe(true);
    }
  });

  it('moves the brush without jumps and finishes in the wanted time', () => {
    const show = showOf(plan, true);
    const seconds = painterSeconds(show, 30);
    expect(seconds).toBe(30);
    const l = layoutPainter(page, plan, true);
    let last: { x: number; y: number } | null = null;
    let jump = 0;
    let part = 0;
    for (let t = PAINT_START; t < seconds - PAINT_HOLD; t += 1 / 240) {
      const m = momentAt(plan, show, l, { seconds }, t, page);
      expect(m.part).toBeGreaterThanOrEqual(part);
      part = m.part;
      const b = m.brush!;
      if (last) jump = Math.max(jump, Math.hypot(b.x - last.x, b.y - last.y));
      last = b;
    }
    expect(jump).toBeLessThan(page.height * 0.08);
    const end = momentAt(plan, show, l, { seconds }, seconds, page);
    expect(end).toMatchObject({ part: plan.parts.length, brush: null, blend: 1 });
  });

  it('paints skin with many tones flat first, then in whole layers from light to dark', () => {
    // A face with soft light from one side, two eyes and a white wall.
    const n = 400;
    const data = new Uint8ClampedArray(n * n * 4).fill(255);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const eye = Math.min(Math.hypot(x - 150, y - 170), Math.hypot(x - 250, y - 170));
        if (Math.hypot(x - 200, y - 200) > 150) continue;
        const k = 1 - Math.floor(Math.max(0, x - 130) / 45) * 0.13;
        data.set(eye < 8 ? [20, 15, 15] : eye < 16 ? [250, 250, 250] : [245 * k, 185 * k, 150 * k], (y * n + x) * 4);
      }
    const face = planPainting({ data, width: n, height: n }, { eyes: [{ x: 0.375, y: 0.425 }, { x: 0.625, y: 0.425 }] });
    const base = face.parts.find((p) => p.name === 'face')!;
    expect(new Set(Array.from({ length: base.px.length }, (_, k) => base.rgb.slice(k * 3, k * 3 + 3).join())).size).toBe(1);
    const shadows = face.parts.filter((p) => p.name === 'shadow');
    expect(shadows.length).toBeGreaterThanOrEqual(2);
    for (let k = 1; k < shadows.length; k++) {
      expect(shadows[k].colour[0]).toBeLessThan(shadows[k - 1].colour[0]);
      const under = new Set(shadows[k - 1].px);
      expect(shadows[k].px.every((i) => under.has(i))).toBe(true);
    }
  });

  it('leaves other projects alone', () => {
    const doc = createDocument('x', { width: 100, height: 100, background: '#ffffff', transparent: false });
    expect(doc.painter).toBeUndefined();
    expect(audibleClips(doc)).toEqual(audibleClips({ ...doc, painter: undefined }));
  });
});
