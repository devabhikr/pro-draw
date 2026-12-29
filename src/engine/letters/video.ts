/** The settings of a letter video: ready-made sets, changing words, and which voice each line has. */
import { NUMBERS } from './pictures/numbers';
import { SHAPES } from './pictures/shapes';
import { THINGS } from './pictures/things';
import { SWAR } from './pictures/swar';
import { DA_TO_BHA, KA_TO_THA, MA_TO_GYA } from './pictures/vyanjan';
import { isPicture } from './own';
import READY from './readyVoices.json';
import type { LetterPicture, LetterVideo, LineKey, PageLineKey, SetId, VideoItem, VideoLine, VoiceClip } from './types';

export const SETS: { id: SetId; name: string; pictures: LetterPicture[] }[] = [
  { id: 'numbers', name: '1 to 10', pictures: NUMBERS },
  { id: 'swar', name: 'अ to अः', pictures: SWAR },
  { id: 'ka', name: 'क to ठ', pictures: KA_TO_THA },
  { id: 'da', name: 'ड to भ', pictures: DA_TO_BHA },
  { id: 'ma', name: 'म to ज्ञ', pictures: MA_TO_GYA },
  { id: 'shapes', name: 'Shapes', pictures: SHAPES },
  { id: 'things', name: 'Things to draw', pictures: THINGS },
];

export const PICTURES: LetterPicture[] = SETS.flatMap((s) => s.pictures);
const byId = new Map(PICTURES.map((p) => [p.id, p]));
/** Makes your own picture known, so videos can use it. */
export const addPicture = (p: LetterPicture) => void byId.set(p.id, p);
export const isOwn = (id: string) => id.startsWith('own-');
export const pictureOf = (id: string): LetterPicture => {
  const p = byId.get(id);
  if (!p) throw new Error(`Unknown picture "${id}".`);
  return p;
};

export const LINE_KEYS: LineKey[] = ['write', 'step1', 'step2', 'step3', 'step4', 'step5', 'paint', 'talk', 'end', 'recap'];
/** The words of the whole "Things to draw" video. */
const THING_PAGES: Partial<Record<PageLineKey, string>> = { recap: 'देखो, कितना आसान था!' };
export const PAGE_LINE_KEYS: PageLineKey[] = ['intro', 'shape1', 'shape2', 'shape3', 'recap', 'bye'];

// ---------------------------------------------------------------- ready voices

const ready = READY as Record<string, { text: string; length: number; env: string }>;
/** The ready sound of a line of the whole video. All Hindi letters share the ones of अ to अः. */
const pageId = (set: SetId, line: PageLineKey) => (line.startsWith('shape') ? line : `${['ka', 'da', 'ma'].includes(set) ? 'swar' : set}-${line}`);
/** The ready sound with exactly these words. The "end" line is also used on the last page. */
function readyId(video: LetterVideo, ref: LineRef, text: string): string | undefined {
  const names = ref.item ? (ref.line === 'recap' ? ['recap', 'end'] : [ref.line]).map((l) => `${ref.item.picture}-${l}`) : [pageId(video.set, ref.line)];
  return names.find((n) => ready[n]?.text === text);
}

const readyClips = new Map<string, VoiceClip>();
function readyClip(id: string): VoiceClip {
  const r = ready[id];
  let c = readyClips.get(id);
  if (!c) readyClips.set(id, (c = { src: `letters/voice/${id}.mp3`, length: r.length, env: [...r.env].map((d) => Number(d) / 9) }));
  return c;
}

// ---------------------------------------------------------------- new videos

let nextKey = 0;
const newKey = () => `${Date.now().toString(36)}-${(nextKey++).toString(36)}`;

export function newItem(picture: string): VideoItem {
  const p = pictureOf(picture);
  const lines: VideoItem['lines'] = {};
  for (const k of LINE_KEYS) if (k in p.lines) lines[k] = { text: p.lines[k]! };
  return { key: newKey(), picture, on: true, word: p.word, lines, colours: {} };
}

const TITLES: Record<SetId, [title: string, subtitle: string, end: string]> = {
  numbers: ['1 से 10', 'चित्र बनाओ!', '1 से 10'],
  swar: ['अ से अः', 'चित्र बनाओ!', 'अ से अः'],
  ka: ['क से ठ', 'चित्र बनाओ!', 'क से ठ'],
  da: ['ड से भ', 'चित्र बनाओ!', 'ड से भ'],
  ma: ['म से ज्ञ', 'चित्र बनाओ!', 'म से ज्ञ'],
  shapes: ['गोला, तिकोन, चौकोर', 'चित्र बनाओ!', 'अगली बार क्या बनाएँ?'],
  things: ['चित्र बनाना सीखो', 'चलो शुरू करें!', 'अब तुम बनाओ!'],
};

export function newVideo(set: SetId): LetterVideo {
  const lines = {} as LetterVideo['lines'];
  for (const k of PAGE_LINE_KEYS) lines[k] = { text: ready[pageId(set, k)]?.text ?? (set === 'things' ? THING_PAGES[k] : '') ?? '' };
  const [title, subtitle, endTitle] = TITLES[set];
  return {
    version: 1,
    set,
    items: SETS.find((s) => s.id === set)!.pictures.map((p, i) => ({ ...newItem(p.id), on: set !== 'things' || i === 0 })),
    lines,
    penVoice: 'ready',
    pictureVoice: 'ready',
    fullVoice: false,
    voiceVolume: 1,
    speed: 1,
    hold: 0.75,
    music: 'sounds/music/playful-pizzicato.mp3',
    musicVolume: 1,
    effects: true,
    dance: true,
    glow: true,
    firstPage: set !== 'shapes' && set !== 'things',
    lastPage: true,
    title,
    subtitle,
    endTitle,
  };
}

/** The video as a file. Your own pictures go with it, so it opens on any device. */
export function videoJson(video: LetterVideo): string {
  const own = [...new Set(video.items.map((i) => i.picture).filter(isOwn))].map(pictureOf);
  return JSON.stringify(own.length ? { ...video, own } : video);
}

/** Reads a saved video. Pictures this version does not know are left out. */
export function parseVideo(json: string): LetterVideo {
  let v: (Partial<LetterVideo> & { own?: unknown }) | null = null;
  try {
    v = JSON.parse(json);
  } catch {
    /* told below */
  }
  if (!v || typeof v !== 'object' || v.version !== 1 || !SETS.some((s) => s.id === v.set) || !Array.isArray(v.items)) throw new Error('This is not a letter video file.');
  const { own, ...saved } = v;
  if (Array.isArray(own)) for (const p of own) if (isPicture(p)) addPicture(p);
  const base = newVideo(v.set!);
  const items = v.items
    .filter((i) => i && byId.has(i.picture))
    .map((i) => ({ ...newItem(i.picture), ...i, key: newKey(), lines: i.lines ?? {}, colours: i.colours ?? {} }));
  return { ...base, ...saved, items, lines: { ...base.lines, ...v.lines } } as LetterVideo;
}

// ---------------------------------------------------------------- lines and voices

/** One line of the video: of an item, or of the whole video. */
export type LineRef = { item: VideoItem; line: LineKey } | { item: null; line: PageLineKey };

export const lineAt = (video: LetterVideo, ref: LineRef): VideoLine | undefined => (ref.item ? ref.item.lines[ref.line] : video.lines[ref.line]);

/** Changes one line, in a new copy of the video. */
export function withLine(video: LetterVideo, ref: LineRef, line: VideoLine): LetterVideo {
  if (!ref.item) return { ...video, lines: { ...video.lines, [ref.line]: line } };
  const { key } = ref.item;
  return { ...video, items: video.items.map((i) => (i.key === key ? { ...i, lines: { ...i.lines, [ref.line]: line } } : i)) };
}

/** Which voice says a new line. The picture has a voice of its own; the pencil says the rest. */
export function voiceFor(video: LetterVideo, ref: LineRef): { voice: string; pitch: number } {
  // English words need the English voice; without any words it does not matter.
  const lang = /[a-z]/i.test(lineAt(video, ref)?.text ?? '') && !/[ऀ-ॿ]/.test(lineAt(video, ref)!.text) ? 'en' : 'hi';
  if (ref.item && ref.line === 'talk') {
    const p = pictureOf(ref.item.picture);
    return { voice: video.pictureVoice === 'ready' ? `st-${lang}-${p.voice}` : video.pictureVoice, pitch: p.pitch };
  }
  return { voice: video.penVoice === 'ready' ? `st-${lang}-F2` : video.penVoice, pitch: video.penVoice === 'ready' ? 1.06 : 1 };
}

export function voiceKey(video: LetterVideo, ref: LineRef): string {
  const { voice, pitch } = voiceFor(video, ref);
  return `${voice}|${pitch}|${lineAt(video, ref)?.text.trim() ?? ''}`;
}

/** The "end" line, when the last page says exactly the same words. */
const sameAsEnd = (ref: LineRef): VideoLine | undefined => {
  const end = ref.item && ref.line === 'recap' ? ref.item.lines.end : undefined;
  return end && end.text.trim() === ref.item!.lines.recap?.text.trim() ? end : undefined;
};

/** The sound of a line: from your one voice file (when it is on), your own, else the ready one when the words are unchanged, else the one made for these words. */
export function clipFor(video: LetterVideo, ref: LineRef): VoiceClip | null {
  const line = lineAt(video, ref);
  if (!line) return null;
  if (video.fullVoice && line.full) return line.full;
  if (line.own) return line.own;
  const end = video.fullVoice && sameAsEnd(ref);
  if (end && end.full) return end.full;
  const text = line.text.trim();
  if (!text) return null;
  const chosen = ref.item && ref.line === 'talk' ? video.pictureVoice : video.penVoice;
  const id = chosen === 'ready' ? readyId(video, ref, text) : undefined;
  if (id) return readyClip(id);
  return line.made?.key === voiceKey(video, ref) ? line.made : null;
}

/** How long a line takes. A line with no sound yet gets a guess, so the video is already about right. */
export function lineLength(video: LetterVideo, ref: LineRef): number {
  const clip = clipFor(video, ref);
  if (clip) return clip.length;
  const text = lineAt(video, ref)?.text.trim() ?? '';
  return text ? 0.5 + text.length * 0.075 : 0;
}

export const usesShapes = (video: LetterVideo) => video.items.some((i) => i.on && pictureOf(i.picture).kind === 'shapes');

/** Every line that is said in the video. */
export function spokenLines(video: LetterVideo): LineRef[] {
  const out: LineRef[] = [];
  if (video.firstPage) out.push({ item: null, line: 'intro' });
  if (usesShapes(video)) for (const line of ['shape1', 'shape2', 'shape3'] as const) out.push({ item: null, line });
  for (const item of video.items) if (item.on) for (const line of LINE_KEYS) if (item.lines[line] && (line !== 'recap' || video.lastPage)) out.push({ item, line });
  if (video.lastPage) out.push({ item: null, line: 'recap' }, { item: null, line: 'bye' });
  return out;
}

/** Lines with words but no sound yet. */
export const silentLines = (video: LetterVideo) => spokenLines(video).filter((r) => lineAt(video, r)?.text.trim() && !clipFor(video, r));

// ---------------------------------------------------------------- one voice file for the whole video

/** The lines to say in one go. Words the last page only repeats are not asked for twice. */
export const linesToSay = (video: LetterVideo, inOrder: LineRef[]) => inOrder.filter((r) => lineAt(video, r)?.text.trim() && !sameAsEnd(r));

const mapLines = (video: LetterVideo, fn: (line: VideoLine, ref: LineRef) => VideoLine): LetterVideo => {
  const each = <K extends string>(lines: Partial<Record<K, VideoLine>>, ref: (k: K) => LineRef) =>
    Object.fromEntries(Object.entries<VideoLine | undefined>(lines).map(([k, l]) => [k, l && fn(l, ref(k as K))]));
  return {
    ...video,
    lines: each(video.lines, (line) => ({ item: null, line })) as LetterVideo['lines'],
    items: video.items.map((item) => ({ ...item, lines: each(item.lines, (line) => ({ item, line })) })),
  };
};
const idOf = (r: LineRef) => `${r.item?.key ?? ''}|${r.line}`;

/** Puts the pieces of one voice file on their lines. Changed words are changed in the video too. */
export function withFullVoice(video: LetterVideo, pieces: { ref: LineRef; text: string; clip: VoiceClip }[]): LetterVideo {
  const byLine = new Map(pieces.map((p) => [idOf(p.ref), p]));
  return {
    ...mapLines(video, (line, ref) => {
      const piece = byLine.get(idOf(ref));
      if (piece) return { ...line, text: piece.text, full: piece.clip };
      const end = sameAsEnd(ref) && byLine.get(idOf({ item: ref.item!, line: 'end' }));
      return { ...line, text: end ? end.text : line.text, full: undefined };
    }),
    fullVoice: true,
  };
}

export const withoutFullVoice = (video: LetterVideo): LetterVideo => ({ ...mapLines(video, (line) => ({ ...line, full: undefined })), fullVoice: false });

export const fullPieces = (video: LetterVideo) => [...Object.values(video.lines), ...video.items.flatMap((i) => Object.values(i.lines))].filter((l) => l?.full).length;

/** A new word for a picture: the lines that say the old word say the new one. */
export function withWord(item: VideoItem, word: string): VideoItem {
  const old = item.word.trim();
  const lines = { ...item.lines };
  if (old && word.trim()) for (const k of LINE_KEYS) if (lines[k]?.text.includes(old)) lines[k] = { ...lines[k]!, text: lines[k]!.text.replaceAll(old, word.trim()) };
  return { ...item, word, lines };
}

/** The names of the drawing steps, as they are written on the page. The colouring is the last one. */
export function stepsOf(item: VideoItem): string[] {
  const { steps = [] } = pictureOf(item.picture);
  return [...steps.map((s, i) => item.steps?.[i] ?? s), isHindi(item) ? 'रंग भरो' : 'Colour it'];
}
export const isHindi = (item: VideoItem) => /[ऀ-ॿ]/.test(item.word || pictureOf(item.picture).word);

export const colourOf = (item: VideoItem, part: number): string | undefined => item.colours[part] ?? pictureOf(item.picture).parts[part].fill;

/** Paints a part; with `same`, also the parts that have the same colour now. */
export function withColour(item: VideoItem, part: number, colour: string, same: boolean): VideoItem {
  const now = colourOf(item, part);
  const colours = { ...item.colours };
  pictureOf(item.picture).parts.forEach((p, i) => {
    if (p.fill && (i === part || (same && colourOf(item, i) === now))) colours[i] = colour;
  });
  return { ...item, colours };
}

/** Moves an item up or down in the list. */
export function moveItem(video: LetterVideo, key: string, by: -1 | 1): LetterVideo {
  const items = [...video.items];
  const i = items.findIndex((x) => x.key === key);
  const j = i + by;
  if (i < 0 || j < 0 || j >= items.length) return video;
  [items[i], items[j]] = [items[j], items[i]];
  return { ...video, items };
}
