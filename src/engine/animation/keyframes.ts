/**
 * Keyframe animation of shape properties (position, scale, rotation, opacity).
 *
 * Tracks live in `doc.timeline.tracks`. An animated object's own transform and
 * opacity always hold its value at the current playhead time (they are synced
 * whenever time changes, outside the undo history), so every editor tool,
 * hit test and renderer keeps working unchanged. Editing an animated property
 * writes a keyframe at the playhead ("auto-key") instead of a fixed value.
 */
import type { AnimatableProperty, AnimationTrack, Id, Keyframe, ProjectDocument, SceneObject } from '@/types/document';

export const OBJECT_PROPS = ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'opacity'] as const;
export type ObjectProp = (typeof OBJECT_PROPS)[number];
export type Easing = Keyframe['easing'];

const EASE: Record<Easing, (f: number) => number> = {
  linear: (f) => f,
  easeIn: (f) => f * f * f,
  easeOut: (f) => 1 - (1 - f) ** 3,
  easeInOut: (f) => (f < 0.5 ? 4 * f * f * f : 1 - (-2 * f + 2) ** 3 / 2),
  step: () => 0,
};

/** Value of a track at time t. The easing of a keyframe shapes the segment that leaves it. */
export function evaluateTrack(track: AnimationTrack, t: number): number | null {
  const ks = track.keyframes;
  if (!ks.length) return null;
  if (t <= ks[0].time) return ks[0].value;
  const last = ks[ks.length - 1];
  if (t >= last.time) return last.value;
  let i = 0;
  while (i < ks.length - 2 && ks[i + 1].time <= t) i++;
  const a = ks[i];
  const b = ks[i + 1];
  const f = (t - a.time) / (b.time - a.time || 1);
  return a.value + (b.value - a.value) * EASE[a.easing](Math.max(0, Math.min(1, f)));
}

export const propOf = (o: SceneObject, p: ObjectProp): number => (p === 'opacity' ? o.opacity : o.transform[p]);

function withProp(o: SceneObject, p: ObjectProp, v: number): SceneObject {
  if (p === 'opacity') return o.opacity === v ? o : { ...o, opacity: Math.max(0, Math.min(1, v)) };
  return o.transform[p] === v ? o : { ...o, transform: { ...o.transform, [p]: v } };
}

export function tracksByTarget(doc: ProjectDocument): Map<Id, AnimationTrack[]> {
  const m = new Map<Id, AnimationTrack[]>();
  for (const tr of doc.timeline.tracks) {
    if (!(OBJECT_PROPS as readonly string[]).includes(tr.property)) continue;
    const list = m.get(tr.targetId);
    if (list) list.push(tr);
    else m.set(tr.targetId, [tr]);
  }
  return m;
}

/** Document with every animated object's properties set to their values at time t (same doc if nothing changes). */
export function syncAnimated(doc: ProjectDocument, t: number): ProjectDocument {
  if (!doc.timeline.tracks.length) return doc;
  let objects: ProjectDocument['objects'] | null = null;
  for (const [id, tracks] of tracksByTarget(doc)) {
    const o = (objects ?? doc.objects)[id];
    if (!o) continue;
    let next = o;
    for (const tr of tracks) {
      const v = evaluateTrack(tr, t);
      if (v !== null) next = withProp(next, tr.property as ObjectProp, v);
    }
    if (next !== o) {
      objects ??= { ...doc.objects };
      objects[id] = next;
    }
  }
  return objects ? { ...doc, objects } : doc;
}

const uidK = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** Inserts or replaces the keyframe at time t (within half a frame) on a track. */
export function upsertKeyframe(track: AnimationTrack, t: number, value: number, fps: number, easing?: Easing): AnimationTrack {
  const eps = 0.5 / fps;
  const ks = track.keyframes.slice();
  const i = ks.findIndex((k) => Math.abs(k.time - t) <= eps);
  if (i >= 0) ks[i] = { ...ks[i], value, ...(easing ? { easing } : {}) };
  else {
    ks.push({ id: uidK(), time: t, value, easing: easing ?? 'easeInOut' });
    ks.sort((a, b) => a.time - b.time);
  }
  return { ...track, keyframes: ks };
}

/** Writes keyframes at time t for the given object properties (creating tracks as needed). */
export function setKeyframes(doc: ProjectDocument, objectId: Id, t: number, values: Partial<Record<ObjectProp, number>>): ProjectDocument {
  const fps = doc.timeline.fps;
  const tracks = doc.timeline.tracks.slice();
  for (const [p, v] of Object.entries(values) as [ObjectProp, number][]) {
    const i = tracks.findIndex((tr) => tr.targetId === objectId && tr.property === p);
    if (i >= 0) tracks[i] = upsertKeyframe(tracks[i], t, v, fps);
    else tracks.push(upsertKeyframe({ id: `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, targetId: objectId, property: p as AnimatableProperty, keyframes: [] }, t, v, fps));
  }
  return { ...doc, timeline: { ...doc.timeline, tracks } };
}

/** Keyframes every animatable property of the object at time t with its current values. */
export function keyAllProps(doc: ProjectDocument, objectId: Id, t: number): ProjectDocument {
  const o = doc.objects[objectId];
  if (!o) return doc;
  const values = Object.fromEntries(OBJECT_PROPS.map((p) => [p, propOf(o, p)])) as Record<ObjectProp, number>;
  return setKeyframes(doc, objectId, t, values);
}

/** Removes keyframes at time t (within half a frame) for the objects; empty tracks are dropped. */
export function deleteKeyframesAt(doc: ProjectDocument, objectIds: Id[], t: number): ProjectDocument {
  const eps = 0.5 / doc.timeline.fps;
  const ids = new Set(objectIds);
  const tracks = doc.timeline.tracks
    .map((tr) => (ids.has(tr.targetId) ? { ...tr, keyframes: tr.keyframes.filter((k) => Math.abs(k.time - t) > eps) } : tr))
    .filter((tr) => tr.keyframes.length);
  return { ...doc, timeline: { ...doc.timeline, tracks } };
}

export function setEasingAt(doc: ProjectDocument, objectIds: Id[], t: number, easing: Easing): ProjectDocument {
  const eps = 0.5 / doc.timeline.fps;
  const ids = new Set(objectIds);
  const tracks = doc.timeline.tracks.map((tr) => (ids.has(tr.targetId) ? { ...tr, keyframes: tr.keyframes.map((k) => (Math.abs(k.time - t) <= eps ? { ...k, easing } : k)) } : tr));
  return { ...doc, timeline: { ...doc.timeline, tracks } };
}

/** Moves every keyframe of the objects at time `from` to time `to`. */
export function moveKeyframes(doc: ProjectDocument, objectIds: Id[], from: number, to: number): ProjectDocument {
  const eps = 0.5 / doc.timeline.fps;
  const ids = new Set(objectIds);
  const tracks = doc.timeline.tracks.map((tr) => {
    if (!ids.has(tr.targetId)) return tr;
    const moving = tr.keyframes.filter((k) => Math.abs(k.time - from) <= eps);
    if (!moving.length) return tr;
    const rest = tr.keyframes.filter((k) => Math.abs(k.time - from) > eps && Math.abs(k.time - to) > eps);
    return { ...tr, keyframes: [...rest, ...moving.map((k) => ({ ...k, time: Math.max(0, to) }))].sort((a, b) => a.time - b.time) };
  });
  return { ...doc, timeline: { ...doc.timeline, tracks } };
}

/**
 * Auto-key: after an edit, animated properties that changed on animated
 * objects become keyframes at time t. Returns `after` unchanged when nothing
 * animated was edited.
 */
export function autoKey(before: ProjectDocument, after: ProjectDocument, t: number): ProjectDocument {
  if (!after.timeline.tracks.length || before.objects === after.objects) return after;
  const animated = tracksByTarget(after);
  let doc = after;
  for (const [id, tracks] of animated) {
    const a = before.objects[id];
    const b = after.objects[id];
    if (!a || !b || a === b) continue;
    const changed: Partial<Record<ObjectProp, number>> = {};
    for (const p of OBJECT_PROPS) if (propOf(a, p) !== propOf(b, p)) changed[p] = propOf(b, p);
    if (!Object.keys(changed).length) continue;
    // Only properties that are animated get keyed; if any is animated, key all changed ones so the edit sticks.
    if (!tracks.length) continue;
    doc = setKeyframes(doc, id, t, changed);
  }
  return doc;
}

/** Times of all keyframes of an object (deduplicated). */
export function keyTimes(doc: ProjectDocument, objectId: Id): number[] {
  const eps = 0.5 / doc.timeline.fps;
  const out: number[] = [];
  for (const tr of doc.timeline.tracks)
    if (tr.targetId === objectId) for (const k of tr.keyframes) if (!out.some((x) => Math.abs(x - k.time) <= eps)) out.push(k.time);
  return out.sort((a, b) => a - b);
}

export function keyframesEnd(doc: ProjectDocument): number {
  let end = 0;
  // Keyframes of a deleted shape are kept for undo, but they are not in the video.
  for (const tr of doc.timeline.tracks) if (doc.objects[tr.targetId]) for (const k of tr.keyframes) end = Math.max(end, k.time);
  return end;
}
