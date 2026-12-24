/**
 * Video templates: ready-made videos picked with one tap. Each one sets the
 * video style, the board, the colour box, the colouring tool, the game and the
 * effects together. The picture, and what belongs to the person (logo, own hand,
 * picture name, story voice), stay as they are.
 */
import type { ProjectDocument, VideoStyle, VideoTheme } from '@/types/document';
import { DEFAULT_THEME, themeOf } from './theme';
import { styleOf } from './style';

export type TemplateId = 'learn-colours' | 'guess-colour' | 'guess-picture' | 'dot-to-dot' | 'counting' | 'shapes' | 'night-glow' | 'art-class' | 'oops' | 'short-loop';

export interface VideoTemplate {
  id: TemplateId;
  name: string;
  /** One short line for the card. */
  text: string;
  icon: string;
  style: VideoStyle;
  theme: Partial<VideoTheme>;
}

export const VIDEO_TEMPLATES: VideoTemplate[] = [
  {
    id: 'learn-colours',
    name: 'Learn colours',
    text: 'A voice says each colour: "Red!", "Blue!"',
    icon: '🔤',
    style: 'colour-names',
    theme: { board: 'paper', colourBox: 'markers', boxPlace: 'left', brush: 'marker', colourLook: 'marker', learn: true, pickFx: true, finishFx: true },
  },
  {
    id: 'guess-colour',
    name: 'Guess the colour',
    text: 'It asks "What colour?", waits, then shows the answer.',
    icon: '❓',
    style: 'draw-fill',
    theme: { frame: 'crayon', colourBox: 'crayons', brush: 'crayon', colourLook: 'crayon', guess: true, finishFx: true, cheerSfx: true },
  },
  {
    id: 'guess-picture',
    name: 'Guess the picture',
    text: 'Chalkboard. The drawing stops: "Can you guess?"',
    icon: '🤔',
    style: 'draw-fill',
    theme: { board: 'chalkboard', guessPicture: true, scratchSfx: true, finishFx: true },
  },
  {
    id: 'dot-to-dot',
    name: 'Dot to dot',
    text: 'The pen joins the dots 1, 2, 3, then colours.',
    icon: '🔵',
    style: 'trace',
    theme: { board: 'notebook', colourBox: 'pencils', brush: 'pencil', dashed: true, dashKind: 'dot', dotNumbers: true, guide: true, scratchSfx: true, finishFx: true },
  },
  {
    id: 'counting',
    name: 'Counting 1, 2, 3',
    text: 'Parts of the same colour are counted.',
    icon: '🔢',
    style: 'draw-fill',
    theme: { board: 'paper', frame: 'crayon', count: true, bounceFx: true, fillPopSfx: true, finishFx: true },
  },
  {
    id: 'shapes',
    name: 'Learn shapes',
    text: 'Circle, square, star: the names pop up.',
    icon: '🔺',
    style: 'draw-fill',
    theme: { frame: 'stars', shapes: true, magicDone: true, finishFx: true },
  },
  {
    id: 'night-glow',
    name: 'Night glow',
    text: 'Shining neon lines, sparkles and fireworks.',
    icon: '🌙',
    style: 'draw-fill',
    theme: { neon: true, magicPick: true, magicDone: true, magicFinish: true, cheerSfx: true },
  },
  {
    id: 'art-class',
    name: 'Art class',
    text: 'Easel and paint palette. Writes the name at the end.',
    icon: '🎨',
    style: 'draw-fill',
    theme: { board: 'easel', colourBox: 'palette', boxPlace: 'left', scratchSfx: true, traceName: true },
  },
  {
    id: 'oops',
    name: 'Oops, wrong colour!',
    text: 'A silly colour first, then the right one.',
    icon: '🤪',
    style: 'draw-fill',
    theme: { board: 'paper', silly: true, pickFx: true, bounceFx: true, finishFx: true, cheerSfx: true },
  },
  {
    id: 'short-loop',
    name: 'Loop for Shorts',
    text: 'Only colouring, and the end joins the start.',
    icon: '🔁',
    style: 'colour-only',
    theme: { brush: 'circle', fillPopSfx: true, bounceFx: true, loop: true },
  },
];

export const templateInfo = (id: string | null | undefined) => VIDEO_TEMPLATES.find((t) => t.id === id) ?? null;

/** Settings that belong to the person or to this picture, not to a look: a template never changes them. */
const KEEP = ['logo', 'ownHand', 'pictureName', 'namePos', 'nameLang', 'finishText', 'mirror', 'glitterFx'] as const satisfies readonly (keyof VideoTheme)[];

/** The whole theme a template gives; anything an earlier template or choice turned on goes off. */
export function templateTheme(cur: VideoTheme, t: VideoTemplate): VideoTheme {
  const kept: Partial<VideoTheme> = {};
  for (const k of KEEP) if (cur[k] !== undefined) Object.assign(kept, { [k]: cur[k] });
  return { ...DEFAULT_THEME, ...t.theme, ...kept };
}

/** Settings that are off, false or empty count as the same. */
const plain = (t: VideoTheme) =>
  JSON.stringify(
    Object.entries(t)
      .filter(([, v]) => v !== undefined && v !== false)
      .sort(([a], [b]) => (a < b ? -1 : 1)),
  );

/** The template this video uses now, or null when settings were changed after it. */
export function templateOf(doc: Pick<ProjectDocument, 'theme' | 'style'>): TemplateId | null {
  const cur = themeOf(doc);
  const now = plain(cur);
  return VIDEO_TEMPLATES.find((t) => t.style === styleOf(doc) && plain(templateTheme(cur, t)) === now)?.id ?? null;
}

const KEY = 'prodraw.lastTemplate';

/** The template picked last time on this device (for the next new video), or null when a plain style was picked. */
export function lastTemplate(): TemplateId | null {
  try {
    return templateInfo(localStorage.getItem(KEY))?.id ?? null;
  } catch {
    return null;
  }
}

export function rememberTemplate(id: TemplateId | null) {
  try {
    if (id) localStorage.setItem(KEY, id);
    else localStorage.removeItem(KEY);
  } catch {
    /* storage unavailable */
  }
}
