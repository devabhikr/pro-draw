/** Undoable edits to the project's sound: add, change and remove clips. */
import type { AudioClip, AudioKind, AudioSettings, ProjectDocument } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { animationStore } from '@/stores/animationStore';
import { toast, uiStore } from '@/stores/uiStore';
import { uid } from '@/utils/id';
import { audioSettings, clipEnd, liveClip } from '@/engine/audio/audioMix';
import { BUILTIN_SOUNDS, builtinSound } from '@/services/audio/builtinSounds';
import { SOUND_FILES, soundFile } from '@/services/audio/soundFiles';
import { readAudioBlob } from '@/services/audio/audioSources';
import { drawSchedule, hasDrawAnim } from '@/engine/animation/drawAnim';

const doc = () => documentStore.getState().doc;

function setAudio(label: string, fn: (a: AudioSettings, d: ProjectDocument) => AudioSettings) {
  documentStore.getState().apply(label, (d) => ({ ...d, audio: fn(audioSettings(d), d) }));
}

export const selectClip = (id: string | null) => uiStore.setState({ audioClipId: id });

const DEFAULT_VOLUME: Record<AudioKind, number> = { music: 0.5, voice: 1, effect: 0.8 };

/** Adds a clip at `start` (default: the playhead). Music fills to the end of the video and repeats. */
export function addClip(c: Pick<AudioClip, 'name' | 'kind' | 'src' | 'length'> & Partial<AudioClip>): AudioClip {
  const d = doc();
  const start = Math.max(0, c.start ?? (c.kind === 'music' ? 0 : animationStore.getState().time));
  const toEnd = Math.max(0.1, d.timeline.duration - start);
  const given = Object.fromEntries(Object.entries(c).filter(([, v]) => v !== undefined)) as Partial<AudioClip>;
  const clip: AudioClip = {
    id: uid('a'),
    trimStart: 0,
    volume: DEFAULT_VOLUME[c.kind],
    fadeIn: c.kind === 'music' ? 1 : 0,
    fadeOut: c.kind === 'music' ? 2 : 0,
    loop: c.kind === 'music',
    muted: false,
    ...(c.kind === 'music' ? { toEnd: true } : {}),
    ...given,
    name: c.name,
    kind: c.kind,
    src: c.src,
    length: c.length,
    start,
    duration: c.kind === 'music' ? toEnd : Math.min(c.length, c.duration ?? c.length),
  };
  setAudio(`Add ${clip.name}`, (a) => ({ ...a, clips: [...a.clips, clip] }));
  selectClip(clip.id);
  return clip;
}

export function addBuiltin(id: string, start?: number) {
  const s = builtinSound(id);
  if (!s) return null;
  return addClip({ name: s.name, kind: s.kind, src: s.id, length: s.length, start, loop: s.kind === 'music' });
}

export async function addFile(file: Blob & { name?: string }, kind: AudioKind, start?: number) {
  const { src, length } = await readAudioBlob(file);
  const name = (file.name ?? '').replace(/\.[^.]+$/, '') || (kind === 'voice' ? 'Voice' : kind === 'music' ? 'Music' : 'Sound');
  return addClip({ name, kind, src, length, start });
}

export function updateClip(id: string, patch: Partial<AudioClip>, label = 'Change sound') {
  const d = doc();
  const c = audioSettings(d).clips.find((x) => x.id === id);
  if (!c) return;
  // Typing a length means "stop there": the music no longer follows the video end.
  const next = fixClip({ ...liveClip(c, d.timeline.duration), ...('duration' in patch ? { toEnd: false } : {}), ...patch });
  if ((Object.keys(next) as (keyof AudioClip)[]).every((k) => next[k] === c[k])) return; // nothing changed: no undo step
  setAudio(label, (a) => ({ ...a, clips: a.clips.map((x) => (x.id === id ? next : x)) }));
}

/** Keeps a clip's numbers sensible after an edit. */
function fixClip(c: AudioClip): AudioClip {
  const trimStart = Math.max(0, Math.min(c.trimStart, Math.max(0, c.length - 0.05)));
  const maxDur = c.loop ? 3600 : c.length - trimStart;
  return { ...c, start: Math.max(0, c.start), trimStart, duration: Math.max(0.05, Math.min(c.duration, maxDur)), volume: Math.max(0, Math.min(2, c.volume)), fadeIn: Math.max(0, c.fadeIn), fadeOut: Math.max(0, c.fadeOut) };
}

export function removeClip(id: string) {
  const c = audioSettings(doc()).clips.find((x) => x.id === id);
  setAudio(`Delete ${c?.name ?? 'sound'}`, (a) => ({ ...a, clips: a.clips.filter((x) => x.id !== id) }));
  if (uiStore.getState().audioClipId === id) selectClip(null);
}

export function setDuck(duck: boolean) {
  setAudio(duck ? 'Music quieter under voice' : 'Music same level under voice', (a) => ({ ...a, duck }));
}

/** Makes the clip last until the end of the video (repeating when the sound is shorter). */
export function fillToEnd(id: string) {
  const d = doc();
  const c = audioSettings(d).clips.find((x) => x.id === id);
  if (!c) return;
  updateClip(id, { loop: true, toEnd: true, duration: Math.max(0.1, d.timeline.duration - c.start) }, 'Sound to the end');
}

/** Joins time spans that are less than `gap` apart. */
export function joinSpans(spans: [number, number][], gap: number): [number, number][] {
  const out: [number, number][] = [];
  for (const s of [...spans].filter(([a, b]) => b - a > 0.02).sort((a, b) => a[0] - b[0])) {
    const last = out[out.length - 1];
    if (last && s[0] - last[1] <= gap) last[1] = Math.max(last[1], s[1]);
    else out.push([s[0], s[1]]);
  }
  return out;
}

/**
 * Adds a pencil (or marker) sound while each line draws, and a brush sound
 * while each shape is coloured, following the draw & colour animation.
 * Running it again replaces the sounds it made before.
 */
export function addDrawingSounds(): number {
  const d = doc();
  const lines: [number, number][] = [];
  const paint: [number, number][] = [];
  let marker = false;
  for (const lid of d.layerOrder) {
    const l = d.layers[lid];
    if (!l.visible || !hasDrawAnim(l)) continue;
    if (l.drawAnim.pen === 'marker') marker = true;
    for (const it of drawSchedule(d, l).items) {
      if (it.drawEnd > it.drawStart) lines.push([it.drawStart, it.drawEnd]);
      if (it.ink && it.fillEnd > it.fillStart) lines.push([it.fillStart, it.fillEnd]);
      else if (it.fillEnd > it.fillStart && l.drawAnim.fillStyle !== 'fade') paint.push([it.fillStart, it.fillEnd]);
    }
  }
  if (!lines.length && !paint.length) {
    toast('Nothing draws yet. First turn on "Animate drawing" for your picture, then add drawing sounds.', 'info');
    return 0;
  }
  const pen = builtinSound(marker ? 'sfx:marker' : 'sfx:pencil')!;
  const brush = builtinSound('sfx:brush')!;
  const make = (s: typeof pen, [a, b]: [number, number], vol: number, n: number): AudioClip => ({
    id: uid('a'),
    name: `${s.name} ${n}`,
    kind: 'effect',
    src: s.id,
    length: s.length,
    start: a,
    duration: b - a,
    trimStart: ((n * 0.37) % 1) * (s.length / 2),
    volume: vol,
    fadeIn: 0.05,
    fadeOut: 0.12,
    loop: true,
    muted: false,
    auto: true,
  });
  const added = [...joinSpans(lines, 0.15).map((s, i) => make(pen, s, 0.6, i + 1)), ...joinSpans(paint, 0.15).map((s, i) => make(brush, s, 0.5, i + 1))];
  setAudio('Add drawing sounds', (a) => ({ ...a, clips: [...a.clips.filter((c) => !c.auto), ...added] }));
  toast(`Added ${added.length} drawing sounds: ${pen.name.toLowerCase()} while lines draw, brush while colouring.`, 'success');
  return added.length;
}

export function removeDrawingSounds() {
  setAudio('Remove drawing sounds', (a) => ({ ...a, clips: a.clips.filter((c) => !c.auto) }));
}

/** One volume for all drawing sounds. */
export function setAutoVolume(volume: number) {
  setAudio('Drawing sounds volume', (a) => ({ ...a, clips: a.clips.map((c) => (c.auto ? { ...c, volume } : c)) }));
}

/** Adds a ready-made sound file (music plays for the whole video, others at the playhead). */
export function addSoundFile(src: string, start?: number) {
  const s = soundFile(src);
  if (!s) return null;
  return addClip({ name: s.name, kind: s.kind, src: s.src, length: s.length, start, loop: s.kind === 'music' });
}

/** A tune to use as background music: a ready-made one, or the person's own file. */
export type Tune = Pick<AudioClip, 'name' | 'src' | 'length'>;

/** Every ready-made tune, nicest first. */
export const TUNES: (Tune & { mood: string })[] = [
  ...SOUND_FILES.filter((s) => s.kind === 'music').map((s) => ({ name: s.name, src: s.src, length: s.length, mood: s.mood ?? '' })),
  ...BUILTIN_SOUNDS.filter((s) => s.kind === 'music').map((s) => ({ name: s.name, src: s.id, length: s.length, mood: 'Simple beeps' })),
];

/** The music clips, in the order they play. */
export const musicClips = (a: AudioSettings | undefined): AudioClip[] => (a?.clips ?? []).filter((c) => c.kind === 'music' && !c.auto).sort((x, y) => x.start - y.start);

/** The tune that the music buttons change: the selected one, else the first. */
export function currentMusic(a: AudioSettings | undefined, selected: string | null): AudioClip | null {
  const list = musicClips(a);
  return list.find((c) => c.id === selected) ?? list[0] ?? null;
}

/** Plays this tune behind the video. It takes the place of the tune that is there, at the same volume. */
export function setMusic(t: Tune) {
  const cur = currentMusic(doc().audio, uiStore.getState().audioClipId);
  if (!cur) return addClip({ ...t, kind: 'music', start: 0 });
  updateClip(cur.id, { name: t.name, src: t.src, length: t.length, trimStart: 0, loop: true, muted: false }, `Music: ${t.name}`);
  selectClip(cur.id);
  return cur;
}

const CHANGE_FADE = 1;

/** Changes to another tune at the playhead: the tune before fades out there, the new one plays on. */
export function changeMusicHere(t: Tune) {
  const d = doc();
  const end = d.timeline.duration;
  const at = animationStore.getState().time;
  const list = musicClips(d.audio).map((c) => liveClip(c, end));
  if (!list.length || at < 0.5 || at > end - 0.5) return setMusic(t);
  const next = list.find((c) => c.start > at + 0.05);
  const clip: AudioClip = {
    ...(list.filter((c) => c.start <= at).pop() ?? list[0]),
    id: uid('a'),
    name: t.name,
    src: t.src,
    length: t.length,
    start: at,
    duration: (next?.start ?? end) - at,
    trimStart: 0,
    fadeIn: CHANGE_FADE,
    fadeOut: 2,
    loop: true,
    muted: false,
    toEnd: !next,
  };
  const keep = (c: AudioClip): AudioClip | null => {
    const l = liveClip(c, end);
    if (c.kind !== 'music' || c.auto || l.start > at + 0.05 || clipEnd(l) <= at) return c;
    return at - l.start < 0.1 ? null : { ...l, duration: at + CHANGE_FADE / 2 - l.start, fadeOut: CHANGE_FADE, toEnd: false };
  };
  setAudio(`Music: ${t.name}`, (a) => ({ ...a, clips: [...a.clips.map(keep).filter((c) => c !== null), clip] }));
  selectClip(clip.id);
  return clip;
}

export function removeMusic() {
  setAudio('No music', (a) => ({ ...a, clips: a.clips.filter((c) => c.kind !== 'music' || c.auto) }));
  selectClip(null);
}

/** One volume for all the background music. */
export function setMusicVolume(volume: number) {
  setAudio('Music volume', (a) => ({ ...a, clips: a.clips.map((c) => (c.kind === 'music' && !c.auto ? { ...c, volume, muted: false } : c)) }));
}

/** Uses the person's own file as the background music. */
export async function setMusicFile(file: File) {
  const { src, length } = await readAudioBlob(file);
  return setMusic({ name: file.name.replace(/\.[^.]+$/, '') || 'Music', src, length });
}
