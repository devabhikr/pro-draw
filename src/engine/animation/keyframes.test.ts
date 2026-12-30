import { describe, expect, it } from 'vitest';
import { createDocument, createPathObject } from '@/services/projectService';
import { addObject, removeObjects } from '../document/mutations';
import { buildShape } from '../paths/primitives';
import { autoKey, deleteKeyframesAt, evaluateTrack, keyAllProps, keyframesEnd, moveKeyframes, setEasingAt, syncAnimated } from './keyframes';

const style = { fill: { kind: 'solid' as const, color: '#ff0000' }, stroke: { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null } };

function setup() {
  let doc = createDocument();
  const o = createPathObject(buildShape('rectangle', 100, 100, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never), doc.layerOrder[0], style, 'Box', false, { x: 100, y: 100 });
  doc = addObject(doc, o);
  return { doc, id: o.id };
}

describe('keyframes', () => {
  it('interpolates with easing and holds outside the keyed range', () => {
    const tr = { id: 't', targetId: 'o', property: 'x' as const, keyframes: [{ id: 'a', time: 1, value: 0, easing: 'linear' as const }, { id: 'b', time: 3, value: 100, easing: 'linear' as const }] };
    expect(evaluateTrack(tr, 0)).toBe(0);
    expect(evaluateTrack(tr, 2)).toBe(50);
    expect(evaluateTrack(tr, 5)).toBe(100);
    expect(evaluateTrack({ ...tr, keyframes: [{ ...tr.keyframes[0], easing: 'step' }, tr.keyframes[1]] }, 2.9)).toBe(0);
    expect(evaluateTrack({ ...tr, keyframes: [{ ...tr.keyframes[0], easing: 'easeInOut' }, tr.keyframes[1]] }, 1.5)).toBeLessThan(25);
  });

  it('auto-keys edits of animated shapes and syncs values with time', () => {
    const s = setup();
    let doc = keyAllProps(s.doc, s.id, 0);
    // At t = 2 the user moves the shape to x = 500: that becomes a keyframe.
    const moved = { ...doc, objects: { ...doc.objects, [s.id]: { ...doc.objects[s.id], transform: { ...doc.objects[s.id].transform, x: 500 } } } };
    doc = autoKey(doc, moved, 2);
    const xTrack = doc.timeline.tracks.find((t) => t.property === 'x')!;
    expect(xTrack.keyframes.map((k) => [k.time, k.value])).toEqual([
      [0, 100],
      [2, 500],
    ]);
    expect(syncAnimated(doc, 0).objects[s.id].transform.x).toBe(100);
    expect(syncAnimated(doc, 1).objects[s.id].transform.x).toBe(300);
    expect(syncAnimated(doc, 2).objects[s.id].transform.x).toBe(500);
    // Non-animated shapes are edited normally.
    const plainMoved = { ...s.doc, objects: { ...s.doc.objects, [s.id]: { ...s.doc.objects[s.id], transform: { ...s.doc.objects[s.id].transform, x: 500 } } } };
    expect(autoKey(s.doc, plainMoved, 2)).toBe(plainMoved);
  });

  it('retimes, re-eases and deletes keyframes', () => {
    const s = setup();
    let doc = keyAllProps(keyAllProps(s.doc, s.id, 0), s.id, 1);
    doc = moveKeyframes(doc, [s.id], 1, 2.5);
    expect(doc.timeline.tracks[0].keyframes.map((k) => k.time)).toEqual([0, 2.5]);
    doc = setEasingAt(doc, [s.id], 0, 'linear');
    expect(doc.timeline.tracks.every((t) => t.keyframes[0].easing === 'linear')).toBe(true);
    doc = deleteKeyframesAt(doc, [s.id], 0);
    expect(doc.timeline.tracks.every((t) => t.keyframes.length === 1)).toBe(true);
    doc = deleteKeyframesAt(doc, [s.id], 2.5);
    expect(doc.timeline.tracks).toHaveLength(0);
  });

  it('a deleted shape does not make the video longer', () => {
    const s = setup();
    const doc = keyAllProps(keyAllProps(s.doc, s.id, 0), s.id, 40);
    expect(keyframesEnd(doc)).toBe(40);
    expect(keyframesEnd(removeObjects(doc, [s.id]))).toBe(0);
  });
});
