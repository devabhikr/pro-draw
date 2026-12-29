/** Letter videos: a number, a letter or three shapes become a picture that gets coloured and talks. */

export type PictureKind =
  /** The number's own line stays inside the picture (1 to 10). */
  | 'stay'
  /** The lines of the letter fly and bend into the picture (अ to अं, क to ज्ञ). */
  | 'bend'
  /** Copies of the circle, triangle and square fly into the picture. */
  | 'shapes'
  /** Drawn step by step, with a line for every step. */
  | 'steps'
  /** Only the letter, with eyes (अः, ङ and ञ have no picture). */
  | 'sign';

export interface PicturePart {
  /** The line (page points, 1080 wide). Left out when the part is one of the letter's own lines. */
  d?: string;
  /** This part is the letter's own line with this number. */
  glyph?: number;
  fill?: string;
  /** Only colour, no line around it. */
  only?: 'fill';
  /** The letter's line (or the shape) it grows out of. */
  from?: number;
  /** Drawing order. */
  n?: number;
  /** Appears at once, already coloured, when the picture is done. */
  pop?: boolean;
  /** A line that turns into the talking mouth. */
  mouth?: boolean;
  /** Line width. */
  lw?: number;
  /** Wings that flap. */
  flap?: boolean;
  /** Gets flatter when the face comes (the oval 0 becomes a round ball). */
  squash?: boolean;
  /** Turns while talking: x, y, how much. */
  jaw?: [number, number, number];
  /** Swings while dancing: x, y, how much. */
  swing?: [number, number, number];
  /** Does not dance with the rest (the sun). */
  still?: boolean;
}

/** What is said while a picture is made. */
export type LineKey = 'write' | 'step1' | 'step2' | 'step3' | 'step4' | 'step5' | 'paint' | 'talk' | 'end' | 'recap';

export interface LetterPicture {
  id: string;
  kind: PictureKind;
  letter: string;
  /** The number's name, next to it at the top. */
  name?: string;
  word: string;
  lines: Partial<Record<LineKey, string>>;
  /** Its ready voice: Supertonic style and how much higher it is made. */
  voice: string;
  pitch: number;
  /** The letter's lines, in writing order. */
  glyph?: string[];
  /** Names of the drawing steps, up to 5 (kind `steps`): a part's `n` is its step, from 1. */
  steps?: string[];
  parts: PicturePart[];
  /** x, y, size. */
  eyes: [number, number, number][];
  /** x, y, width. */
  mouth?: [number, number, number];
  blush?: [number, number][];
  /** Where it stands (it dances around this height). */
  base: number;
  /** Its lowest point, when that is under `base`. */
  foot?: number;
  /** Where the picture sits on the page. */
  dx?: number;
  dy: number;
  extra?: 'water' | 'house';
  /** For `squash` parts: which height stays, and how flat. */
  squash?: [number, number];
}

/** A voice sound for one line. */
export interface VoiceClip {
  /** Sound file or data URL. */
  src: string;
  length: number;
  /** How loud, 0..1, 20 times a second (moves the mouth). */
  env: number[];
}

export interface VideoLine {
  text: string;
  /** Your own recording or sound file: used whatever the text says. */
  own?: VoiceClip;
  /** Its piece of your one voice file for the whole video. */
  full?: VoiceClip;
  /** Made in the browser, and the words and voice it was made with. */
  made?: VoiceClip & { key: string };
}

export interface VideoItem {
  /** Different for every item, also when the same picture is used twice. */
  key: string;
  picture: string;
  on: boolean;
  word: string;
  /** Your names for the drawing steps. */
  steps?: string[];
  lines: Partial<Record<LineKey, VideoLine>>;
  /** Your colours: part number → colour. */
  colours: Record<number, string>;
}

export type SetId = 'numbers' | 'swar' | 'ka' | 'da' | 'ma' | 'shapes' | 'things';
export type PageLineKey = 'intro' | 'shape1' | 'shape2' | 'shape3' | 'recap' | 'bye';

export interface LetterVideo {
  version: 1;
  set: SetId;
  items: VideoItem[];
  /** Lines that belong to the whole video. */
  lines: Record<PageLineKey, VideoLine>;
  /** 'ready' = the voices that come with the app; otherwise a voice id. */
  penVoice: string;
  pictureVoice: string;
  /** Use the pieces of your one voice file. */
  fullVoice: boolean;
  voiceVolume: number;
  /** 1 = normal drawing speed, 2 = twice as fast. */
  speed: number;
  /** Seconds a finished picture stays. */
  hold: number;
  /** Music file, or '' for none. */
  music: string;
  musicVolume: number;
  effects: boolean;
  dance: boolean;
  glow: boolean;
  firstPage: boolean;
  lastPage: boolean;
  title: string;
  subtitle: string;
  endTitle: string;
}
