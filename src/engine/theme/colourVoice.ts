/**
 * Colour names said out loud: a ready-made voice clip for every colour name,
 * in English and Hindi (public/colour-names/<lang>/<key>.mp3, made once with the
 * free Kokoro voice, so it works offline and costs nothing). Used by "Colour names":
 * when a new colour is picked its name pops up and is said, and again in the end recap.
 */
import type { ProjectDocument } from '@/types/document';
import { colourKey } from '../story/templates';

/** Seconds of each clip, by language and colour key. */
export const COLOUR_CLIP_LENGTH: Record<'en' | 'hi', Record<string, number>> = {"en": {"black": 0.67, "blue": 0.62, "brown": 0.7, "cream": 0.94, "darkgreen": 0.96, "green": 0.7, "grey": 0.65, "lightblue": 0.89, "orange": 0.74, "pink": 0.62, "purple": 0.7, "red": 0.6, "skyblue": 0.89, "white": 0.65, "yellow": 0.65}, "hi": {"black": 0.86, "blue": 0.91, "brown": 0.91, "cream": 1.25, "darkgreen": 1.18, "green": 0.86, "grey": 0.91, "lightblue": 1.25, "orange": 1.01, "pink": 0.96, "purple": 0.96, "red": 0.89, "skyblue": 1.1, "white": 0.96, "yellow": 0.89}};

/** Say the names (on unless switched off), when colour names are on. */
export const sayNamesOn = (doc: Pick<ProjectDocument, 'theme'>) => !!doc.theme?.learn && doc.theme.sayNames !== false;

/** The clip that says a colour's name (null for an unknown colour). */
export function colourVoice(hex: string, lang: 'en' | 'hi'): { src: string; length: number } | null {
  const k = colourKey(hex);
  const length = k ? COLOUR_CLIP_LENGTH[lang][k] : undefined;
  return k && length ? { src: `colour-names/${lang}/${k}.mp3`, length } : null;
}

/** Every clip file (for the offline cache). */
export const ALL_COLOUR_CLIPS = (['en', 'hi'] as const).flatMap((l) => Object.keys(COLOUR_CLIP_LENGTH[l]).map((k) => `colour-names/${l}/${k}.mp3`));
