/**
 * Video styles: what kind of video a project makes. Tracing is the same for
 * every style, so one traced picture can make all of them; the style only
 * changes how it plays and which buttons are shown.
 */
import type { ProjectDocument, VideoStyle } from '@/types/document';

export interface StyleInfo {
  id: VideoStyle;
  name: string;
  /** One short line for the picker. */
  text: string;
  /** Small picture for the picker card. */
  icon: string;
}

export const VIDEO_STYLES: StyleInfo[] = [
  { id: 'draw-fill', name: 'Draw, then colour', text: 'The lines draw one by one, then each part gets its colour.', icon: '✏️' },
  { id: 'colour-only', name: 'Colour only', text: 'The outline is there from the start. Only the colouring moves.', icon: '🖍️' },
  { id: 'teaching', name: 'Teaching', text: 'A voice says a line for each step: what we draw and colour now.', icon: '🗣️' },
  { id: 'colour-names', name: 'Colour names', text: 'When a colour is picked, its name pops up in that colour.', icon: '🔤' },
  { id: 'trace', name: 'Trace the picture', text: 'Lines wait as dots, the finished picture shows in a corner, and the pen copies it over the dots.', icon: '🔵' },
];

export const styleOf = (doc: Pick<ProjectDocument, 'style'>): VideoStyle => doc.style ?? 'draw-fill';
export const styleInfo = (s: VideoStyle) => VIDEO_STYLES.find((x) => x.id === s) ?? VIDEO_STYLES[0];

/** Colour only: lines are already there at the start (no line drawing, no pen). */
export const outlinesFromStart = (doc: Pick<ProjectDocument, 'style'>) => styleOf(doc) === 'colour-only';

/** The style picked last time on this device (for the next new video). */
export function lastStyle(): VideoStyle {
  try {
    const s = localStorage.getItem('prodraw.lastStyle');
    if (VIDEO_STYLES.some((x) => x.id === s)) return s as VideoStyle;
  } catch {
    /* storage unavailable */
  }
  return 'draw-fill';
}

export function rememberStyle(s: VideoStyle) {
  try {
    localStorage.setItem('prodraw.lastStyle', s);
  } catch {
    /* storage unavailable */
  }
}

/** How the waiting lines are drawn: a dash pattern for a line of width w. Dots are round dots. */
export function waitDash(doc: Pick<ProjectDocument, 'theme'>, w: number): { width: number; dash: string } {
  if (doc.theme?.dashKind === 'dot') return { width: w * 1.5, dash: `0.01 ${(w * 3.4).toFixed(2)}` };
  return { width: w, dash: `${(w * 2.6).toFixed(2)} ${(w * 2.4).toFixed(2)}` };
}
