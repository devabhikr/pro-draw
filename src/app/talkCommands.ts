/** Undoable edits to the talking picture: its steps for the AI, its face, its lines and feelings. */
import type { Feeling, Id, TalkMove, PathObject, ProjectDocument, StoryLine, StorySettings, TalkSettings } from '@/types/document';
import { documentStore } from '@/stores/documentStore';
import { hasDrawAnim } from '@/engine/animation/drawAnim';
import { addObject, removeObjects, updateLayer, updateObject } from '@/engine/document/mutations';
import { buildShape } from '@/engine/paths/primitives';
import { isFacePart, STICKER_BOX } from '@/engine/theme/stickers';
import { jokeKey, storyOf } from '@/engine/story/story';
import { facePlan, planJoke, faceSteps, ownFace, talkSteps, type FacePlan, type TalkAnswer } from '@/engine/story/talkPrompt';
import { talkPictureSvg } from '@/engine/story/talkPicture';
import { defaultVoice } from '@/services/story/piper';
import { createLayer, createPathObject } from '@/services/projectService';
import { fitToAnimation } from './commands';

const apply = (label: string, fn: (d: ProjectDocument) => ProjectDocument) => documentStore.getState().apply(label, fn);

export const DEFAULT_TALK: TalkSettings = { on: false, what: '', nature: 'scared', steps: [], cute: true };

/** The settings, with the project's name as the picture's name until one is written. */
export function talkOf(doc: ProjectDocument): TalkSettings {
  const name = /^untitled/i.test(doc.name) ? '' : doc.name;
  return { ...DEFAULT_TALK, what: name, ...doc.story?.talk };
}

const withTalk = (d: ProjectDocument, patch: Partial<TalkSettings>, story: Partial<StorySettings> = {}): ProjectDocument => ({
  ...d,
  // A project with no story yet stays without a voice until the picture talks.
  story: { ...storyOf(d), on: d.story?.on ?? false, ...story, talk: { ...talkOf(d), ...patch } },
});

/** Numbers the steps for the AI. They are kept in the project, so the answer still fits after the app was closed. */
export function prepareTalk(patch: Pick<TalkSettings, 'what' | 'nature'>, lang: StorySettings['lang']): TalkSettings {
  apply('Talking picture prompt', (d) => withTalk(d, { ...patch, steps: talkSteps(d) }, { lang, ...(storyOf(d).lang === lang ? {} : { voice: defaultVoice(lang) }) }));
  return talkOf(documentStore.getState().doc);
}

/** The numbered picture as a PNG. */
export async function talkPicture(): Promise<Blob> {
  const doc = documentStore.getState().doc;
  const { svg, width, height } = talkPictureSvg(doc, talkOf(doc).steps);
  const k = Math.min(2, 1800 / Math.max(width, height));
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = Math.round(width * k);
    c.height = Math.round(height * k);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not make the numbered picture.'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

const faceIds = (d: ProjectDocument) => Object.values(d.objects).filter((o) => isFacePart(o.sticker)).map((o) => o.id);

/** Takes the face away and shows the picture's own eyes and mouth again. */
function withoutFace(d: ProjectDocument): ProjectDocument {
  let x = removeObjects(d, faceIds(d));
  for (const id of d.story?.talk?.hidden ?? []) if (x.objects[id]) x = updateObject(x, id, (o) => ({ ...o, visible: true }));
  return x;
}

function withFace(d: ProjectDocument, f: FacePlan): ProjectDocument {
  let x = d;
  let lid = x.layerOrder.find((id) => x.layers[id].name === 'Stickers' && x.layers[id].type === 'vector');
  if (!lid) {
    const l = createLayer('Stickers', 'vector');
    x = { ...x, layers: { ...x.layers, [l.id]: l }, layerOrder: [...x.layerOrder, l.id] };
    lid = l.id;
  }
  const add = (name: string, kind: 'eyes' | 'mouth', variant: string, at: { x: number; y: number }, scale: number) => {
    const geom = buildShape('rectangle', STICKER_BOX, STICKER_BOX, { cornerRadius: 0, sides: 4, innerRatio: 0.5 } as never);
    const o: PathObject = createPathObject(geom, lid!, { fill: { kind: 'solid', color: '#ffffff', opacity: 0 }, stroke: { paint: { kind: 'none' }, width: 0, cap: 'round', join: 'round', dash: null } }, name, false, { x: at.x, y: at.y, scaleX: scale, scaleY: scale });
    x = addObject(x, { ...o, sticker: { kind, variant, appear: 'talk' } });
  };
  // The eye is 60 and the mouth 60 wide in their 100 boxes.
  add('Left eye', 'eyes', 'talk-left', f.eyes[0], f.eye / 60);
  add('Right eye', 'eyes', 'talk-right', f.eyes[1], f.eye / 60);
  add('Mouth', 'mouth', 'talk-mouth', f.mouth, f.mouthWidth / 60);
  return x;
}

/** Puts steps in a new order: the shapes of each layer follow the order of their steps. */
function withOrder(d: ProjectDocument, steps: TalkSettings['steps'], order: number[]): ProjectDocument {
  let x = d;
  const listed = [...order, ...steps.map((_, i) => i + 1).filter((n) => !order.includes(n))];
  const ids = listed.flatMap((n) => steps[n - 1].ids);
  for (const l of Object.values(d.layers)) {
    if (!hasDrawAnim(l)) continue;
    const mine = ids.filter((id) => d.objects[id]?.layerId === l.id);
    if (mine.length) x = updateLayer(x, l.id, { drawAnim: { ...l.drawAnim, order: [...mine, ...l.drawAnim.order.filter((id) => !mine.includes(id))], orderPreset: 'custom' } });
  }
  return x;
}

/**
 * The picture talks: puts the face on, each line on the last shape of its step
 * (so it stays with that shape when the order changes), and the AI's order.
 * One undo step.
 */
export function applyTalkAnswer(a: TalkAnswer, opts: { order: boolean; hideOwn: boolean; joke?: boolean }): { lines: number } {
  let count = 0;
  apply('Make it talk', (d0) => {
    let d = withoutFace(d0);
    const old = storyOf(d).lines;
    const { steps } = talkOf(d);
    const plan = facePlan(d, a, steps);
    // Eyes and a mouth hidden last time are not in the steps any more, but they still must go.
    const hidden = opts.hideOwn ? ownFace(d, plan, [...steps.flatMap((s) => s.ids), ...(d.story?.talk?.hidden ?? [])]) : [];
    // The part with the face is drawn first: a face on an empty page looks odd.
    const first = faceSteps(d, plan, steps);
    const order = [...first, ...(a.order ?? steps.map((_, k) => k + 1)).filter((n) => !first.includes(n))];
    if (opts.order) d = withOrder(d, steps, order);
    for (const id of hidden) d = updateObject(d, id, (o) => ({ ...o, visible: false }));
    const lines: Record<Id, StoryLine> = {};
    const gone = new Set(hidden);
    const place = (n: number) => steps[n - 1]?.ids.filter((id) => d.objects[id] && !gone.has(id)).pop();
    const seq = a.lines.map((l) => l.step);
    // It cannot talk before that part is there. In its own first steps the lines wait for the last of them;
    // when your order is kept, the steps before it stay quiet.
    const ready = first.length ? (opts.order ? first[first.length - 1] : Math.max(...first)) : 0;
    const waiting = opts.order ? a.lines.filter((l) => first.includes(l.step) && l.step !== ready) : [];
    const given = a.lines
      .filter((l) => (opts.order ? !waiting.includes(l) : l.step >= ready))
      .map((l) => (l.step === ready && waiting.length ? { ...l, feel: waiting[0].feel, text: [...waiting, l].map((x) => x.text).join(' ') } : l));
    if (waiting.length && !given.some((l) => l.step === ready)) given.unshift({ ...waiting[0], step: ready, text: waiting.map((l) => l.text).join(' ') });
    for (const l of given) {
      // A step that was only the old eyes or mouth: its line goes to the step before it that has none.
      const id = place(l.step) ?? seq.slice(0, seq.indexOf(l.step)).reverse().map(place).find((x) => x && !lines[x]);
      if (!id || lines[id]) continue;
      // The same words keep the voice they had.
      const keep = old[id]?.text === l.text ? old[id].audio : undefined;
      lines[id] = { text: l.text, own: true, feel: l.feel, ...(l.move ? { move: l.move } : {}), ...(keep ? { audio: keep } : {}) };
      count++;
    }
    d = withFace(d, plan);
    d = withTalk(d, { on: true, hidden, joke: undefined }, { on: true, lines });
    return fitToAnimation(opts.joke ? withJoke(d, a.joke) : d);
  });
  return { lines: count };
}

/** Adds the wrong-colour joke (nothing when the picture has only one colour). Its line keeps the voice it had. */
function withJoke(d: ProjectDocument, want?: TalkAnswer['joke']): ProjectDocument {
  const s = storyOf(d);
  const j = planJoke(d, talkOf(d).steps, s.lang, want, talkOf(d).hidden);
  if (!j) return d;
  return withTalk(d, { joke: { id: j.id, colour: j.colour } }, { lines: { ...s.lines, [jokeKey(j.id)]: { text: j.text, own: true, feel: 'angry', move: 'surprise' } } });
}

/** The joke is there: a part gets a wrong colour and the picture says no. */
export function jokeOn(d: ProjectDocument): boolean {
  const j = d.story?.talk?.joke;
  return !!j && !!d.story!.lines[jokeKey(j.id)]?.text.trim();
}

/** Turns the wrong-colour joke on (with a ready-made line) or off. False when the picture has only one colour. */
export function setJoke(on: boolean): boolean {
  apply('Wrong-colour joke', (d) => {
    const lines = { ...storyOf(d).lines };
    const old = talkOf(d).joke;
    if (old) delete lines[jokeKey(old.id)];
    const plain = withTalk(d, { joke: undefined }, { lines });
    return fitToAnimation(on ? withJoke(plain) : plain);
  });
  return jokeOn(documentStore.getState().doc) === on;
}

/** Changes one line's move (null: the app picks). */
export function setLineMove(id: Id, move: TalkMove | null) {
  apply('Move', (d) => {
    const s = storyOf(d);
    const line = s.lines[id];
    if (!line) return d;
    const next: StoryLine = { ...line, ...(move ? { move } : {}) };
    if (!move) delete next.move;
    return { ...d, story: { ...s, lines: { ...s.lines, [id]: next } } };
  });
}

/** Changes one line's feeling. */
export function setLineFeel(id: Id, feel: Feeling) {
  apply('Feeling', (d) => {
    const s = storyOf(d);
    const line = s.lines[id];
    return line ? fitToAnimation({ ...d, story: { ...s, lines: { ...s.lines, [id]: { ...line, feel } } } }) : d;
  });
}

export const setTalkCute = (cute: boolean) => apply('Cute voice', (d) => withTalk(d, { cute }));

/** The picture stops talking: the face goes, its own eyes and mouth come back. The lines stay as a normal story. */
export function stopTalking() {
  apply('Stop talking', (d) => fitToAnimation(withTalk(withoutFace(d), { on: false, hidden: [] })));
}
