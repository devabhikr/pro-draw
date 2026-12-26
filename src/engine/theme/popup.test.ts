import { afterEach, describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import type { ProjectDocument } from '@/types/document';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, updateLayer } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { DEFAULT_DRAW_ANIM, drawAnimTotal } from '../animation/drawAnim';
import { finishEnd, finishScale, finishStart, funClips, magicStart, popupStart } from './fun';
import { DEFAULT_THEME } from './theme';
import { fillHoles, isPopupReady, pillow, POPUP_LEN, POPUP_PUFF, POPUP_SHOW, popupHeights, popupPose, popupRest, popupToy, setPopupReady } from './popup';

const style = { fill: { kind: 'solid' as const, color: '#ff0000' }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } };
const square = (d: ProjectDocument, size: number, x: number, y: number) =>
  addObject(d, createPathObject(buildShape('rectangle', size, size, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), d.layerOrder[0], style, 'Sq', false, { x, y }));

function doc(theme: Partial<ProjectDocument['theme']>): ProjectDocument {
  let d = createDocument();
  d = square(square(d, 100, 100, 300), 100, 400, 300);
  d = updateLayer(d, d.layerOrder[0], { drawAnim: { ...DEFAULT_DRAW_ANIM } });
  return { ...d, theme: { ...DEFAULT_THEME, ...theme }, timeline: { ...d.timeline, duration: 60 } };
}

const N = 60;
const disc = (r: number, cx = N / 2, cy = N / 2) => Uint8Array.from({ length: N * N }, (_, i) => (Math.hypot((i % N) - cx, Math.floor(i / N) - cy) <= r ? 1 : 0));
const area = (m: Uint8Array) => m.reduce((a, b) => a + b, 0);
const mid = (N * N) / 2 + N / 2;

describe('3D pop-up ending', () => {
  afterEach(() => setPopupReady(null));

  it('is off unless turned on', () => {
    const d = doc({});
    expect(popupStart(d)).toBeNull();
    expect(finishEnd(d)).toBe(0);
  });

  it('starts when the picture is done, and the other end effects wait for the jump', () => {
    const d = doc({ popupFx: true, finishFx: true, magicFinish: true });
    const s = popupStart(d)!;
    expect(s).toBeGreaterThan(drawAnimTotal(d));
    expect(finishStart(d)).toBeCloseTo(s + POPUP_SHOW, 5);
    expect(magicStart(d)).toBeCloseTo(s + POPUP_SHOW, 5);
    expect(finishEnd(doc({ popupFx: true }))).toBeCloseTo(s + POPUP_LEN, 5);
    // The toy jumps, so the flat bounce stays off.
    expect(finishScale(d, s + POPUP_SHOW + 0.2)).toBe(1);
  });

  it('has sounds that come with the app', () => {
    const clips = funClips(doc({ popupFx: true })).filter((c) => c.id.startsWith('popup-'));
    expect(clips).toHaveLength(3);
    for (const c of clips) expect(existsSync(`public/${c.src}`)).toBe(true);
  });

  it('leaves out a sky as big as the page', () => {
    let d = doc({ popupFx: true });
    expect(popupToy(d)!.members.size).toBe(2);
    d = square(d, d.canvas.width, 0, 0);
    expect(popupToy(d)!.members.size).toBe(2);
  });

  it('takes the shapes off the flat picture only while the toy is up and ready', () => {
    const d = doc({ popupFx: true });
    const s = popupStart(d)!;
    expect(popupRest(d, s, s + 1)).toBeNull();
    setPopupReady(d);
    expect(popupRest(d, s, s - 0.1)).toBeNull();
    const rest = popupRest(d, s, s + 1)!;
    expect(Object.values(rest.objects).every((o) => !o.visible)).toBe(true);
    // A changed picture needs a new toy.
    expect(isPopupReady({ ...d, objects: { ...d.objects } })).toBe(false);
  });

  it('starts flat, then puffs up and turns both ways', () => {
    expect(popupPose(0)).toMatchObject({ puff: 0, lit: 0, z: 0, yaw: 0 });
    expect(popupPose(POPUP_PUFF + 2).puff).toBeCloseTo(1, 1);
    const yaws = Array.from({ length: 50 }, (_, i) => popupPose(i / 10).yaw);
    expect(Math.max(...yaws)).toBeGreaterThan(0.4);
    expect(Math.min(...yaws)).toBeLessThan(-0.4);
  });

  it('blows a circle up into half a ball', () => {
    const h = pillow(disc(20), N, N);
    expect(h[mid]).toBeGreaterThan(18);
    expect(h[mid]).toBeLessThan(23);
    expect(h[0]).toBe(0);
  });

  it('fills holes but not the outside', () => {
    const inner = disc(10);
    const ring = disc(20).map((v, i) => (v && !inner[i] ? 1 : 0));
    const f = fillHoles(ring, N, N);
    expect(f[mid]).toBe(1);
    expect(f[0]).toBe(0);
  });

  it('puts a small part on top of a big one', () => {
    const run = (parts: Uint8Array[]) => {
      const g = popupHeights(disc(25), parts.map((mask) => ({ mask, area: area(mask) })), N, N, 2);
      let s = g.next();
      while (!s.done) s = g.next();
      return s.value;
    };
    expect(run([disc(25), disc(6)])[mid]).toBeGreaterThan(run([disc(25)])[mid] + 1);
  });
});
