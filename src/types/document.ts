/**
 * ProDraw project data model.
 *
 * The document is a normalized, immutable tree: layers and objects live in
 * id-keyed maps and refer to each other by id. Every edit produces a new
 * document object that shares untouched entities by reference, which lets
 * the history system store only the entities that actually changed.
 */

export type Id = string;

export interface Vec2 {
  x: number;
  y: number;
}

/**
 * corner    – handles move independently (or are absent).
 * smooth    – handles stay collinear, lengths are independent.
 * symmetric – handles stay collinear and equal in length.
 */
export type AnchorType = 'corner' | 'smooth' | 'symmetric';

/** A Bezier anchor. Handles are stored as offsets relative to the anchor. */
export interface Anchor {
  id: Id;
  x: number;
  y: number;
  hin: Vec2 | null;
  hout: Vec2 | null;
  type: AnchorType;
}

/** Path geometry in the object's local coordinate space. */
export interface PathGeometry {
  anchors: Anchor[];
  closed: boolean;
  /**
   * Optional extra closed rings of a compound shape (e.g. holes from image
   * tracing, drawn with the even-odd fill rule). They move, scale and rotate
   * with the shape; node editing works on the main outline.
   */
  holes?: Anchor[][];
}

export interface GradientStop {
  offset: number; // 0..1
  color: string; // #rrggbb
  opacity: number; // 0..1
}

/** Gradient coordinates are in objectBoundingBox units (0..1). */
export type Paint =
  | { kind: 'none' }
  | { kind: 'solid'; color: string; opacity?: number }
  | { kind: 'linear'; stops: GradientStop[]; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'radial'; stops: GradientStop[]; cx: number; cy: number; r: number }
  /** Repeating vector pattern in two colours (tile size scales with `scale`). */
  | { kind: 'pattern'; pattern: PatternName; color: string; background: string; scale: number; rotation: number }
  /** Colour with a natural-media grain (paper, crayon…), drawn with SVG noise so it stays resolution independent. */
  | { kind: 'texture'; texture: TextureName | ShinyName; color: string; scale: number; strength: number }
  /** A picture inside the shape. `src` is a data URL (downscaled on import) so projects stay self-contained. */
  | { kind: 'image'; src: string; fit: 'cover' | 'contain' | 'tile'; scale: number; averageColor: string };

export type TextureName = 'paper' | 'crayon' | 'canvas' | 'watercolor' | 'chalk' | 'glitter';

/** Shiny textures (see engine/rendering/shinyTextures.ts). */
export type ShinyName = 'glitterfade' | 'metal' | 'rainbow' | 'bronze' | 'gems' | 'holo' | 'shimmer' | 'cream' | 'gloss' | 'gold';

export type PatternName = 'dots' | 'stripes' | 'checks' | 'grid' | 'zigzag' | 'stars' | 'hearts' | 'waves';

export type PaintKind = Paint['kind'];

export interface StrokeStyle {
  paint: Paint;
  width: number;
  cap: 'butt' | 'round' | 'square';
  join: 'miter' | 'round' | 'bevel';
  dash: number[] | null;
}

/** World matrix = translate(x, y) · rotate(rotation°) · scale(scaleX, scaleY). */
export interface Transform {
  x: number;
  y: number;
  rotation: number; // degrees
  scaleX: number;
  scaleY: number;
}

interface BaseObject {
  id: Id;
  name: string;
  layerId: Id;
  visible: boolean;
  locked: boolean;
  opacity: number;
  transform: Transform;
}

/** Every vector object (pen paths, rectangles, ellipses, stars…) is a path. */
export interface PathObject extends BaseObject {
  kind: 'path';
  geometry: PathGeometry;
  fill: Paint;
  stroke: StrokeStyle;
  fillRule: 'nonzero' | 'evenodd';
  /** Animated sticker: drawn instead of the path (the path is its box for picking and moving). */
  sticker?: StickerData;
}

export type StickerKind = 'eyes' | 'mouth' | 'star' | 'sparkle' | 'motion';

/** An animated sticker drawn in place of the shape's box (eyes, mouth, star…). */
export interface StickerData {
  kind: StickerKind;
  /** Look of the sticker, e.g. eyes: round, cute, happy, one. */
  variant: string;
  /** When it shows in the video: when the picture is done (default), from the start, just before the picture's first talking line ('talk'), or at a time (s). */
  appear?: 'done' | 'start' | 'talk' | number;
}

/** Future object kinds (text, image) extend this union. */
export type SceneObject = PathObject;

export type LayerType = 'vector' | 'raster' | 'background' | 'reference' | 'mask' | 'animation' | 'group';

export interface Layer {
  id: Id;
  name: string;
  type: LayerType;
  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode: 'normal' | 'multiply' | 'screen' | 'overlay';
  /** Vector layers: object ids, bottom → top. */
  objectIds: Id[];
  /** Group parent (Phase 4). */
  parentId: Id | null;
  /** Raster / reference layers: pixel data lives in IndexedDB under this asset id (Phase 5/7). */
  assetId?: Id | null;
  /** Mask layers: the layers this mask reveals (Phase 6). */
  maskTargets?: Id[];
  /** Reveal cover layers: cover colour and the recorded reveal strokes. */
  reveal?: RevealData;
  /** Vector layers: automatic "draw the lines, then colour in" animation. */
  drawAnim?: DrawAnimation;
  /**
   * A sketch to draw over: shown while you work, but never in the video,
   * the exported picture, or while the animation plays.
   */
  guide?: boolean;
  /** Layers made with the Steps tool: the hand-drawn lines, or the colours tapped in. */
  steps?: 'lines' | 'colours';
}

/**
 * smart: big outlines first, then the details inside each one, top to bottom (like a person draws);
 * the others sort by position or size; stack: layer stacking order.
 */
export type DrawOrderPreset = 'smart' | 'top-bottom' | 'left-right' | 'large-small' | 'small-large' | 'stack';

/**
 * Auto draw & colour animation of a vector layer: each shape's outline draws
 * itself, then the shape is coloured in. Timing is derived from outline length
 * (drawSpeed, clamped) unless overridden per shape.
 */
export interface DrawAnimation {
  /** Object ids in drawing order. Objects missing from the list follow in stacking order. */
  order: Id[];
  orderPreset: DrawOrderPreset | 'custom';
  /** 'outlines-first': all lines are drawn, then shapes are coloured one by one. */
  sequence: 'outlines-first' | 'shape-by-shape';
  /** Seconds before the first shape (after `startAfter`'s layer finishes, when set). */
  startAt: number;
  /** Start when this other animated layer has finished (for a Colours layer under a Lines layer). */
  startAfter?: Id | null;
  /** Only colour the shapes in: no outline is drawn (the lines are on another layer). */
  colourOnly?: boolean;
  /**
   * Colour-only layer: small black parts (pupils, eyebrows, black spots) are filled
   * in with the pen while the lines are drawn, right after the line they sit on,
   * not later with the brush. On (undefined) by default; false turns it off.
   */
  blackWithLines?: boolean;
  /**
   * Also animate colouring shapes whose colour is the same as (or very close to)
   * the background, like white on white. Off (undefined) by default: those shapes
   * just appear, because painting them would show nothing and waste video time.
   */
  colourBackgroundShapes?: boolean;
  /** Outline drawing speed in document px per second. */
  drawSpeed: number;
  minDraw: number;
  maxDraw: number;
  /** Seconds to colour in each shape. */
  fillDuration: number;
  /** Pause between shapes, seconds. */
  gap: number;
  /** brush: painted in with back-and-forth brush strokes; wipe: left-to-right sweep; fade: fades in. */
  fillStyle: 'brush' | 'wipe' | 'fade';
  /** Show a colour palette on screen; the brush visits it to pick each colour before painting. */
  palette?: boolean;
  /** Seconds the brush takes to go to the palette, pick the colour and come back. */
  pickDuration?: number;
  /** Line used while drawing shapes that have no stroke of their own. */
  lineColor: string;
  lineWidth: number;
  /** Keep that drawn line after the shape is coloured. */
  keepLines: boolean;
  /** Show a pen at the drawing point while lines are drawn. */
  pencil: boolean;
  /** Which pen draws the lines: a yellow pencil (default) or a marker pen. */
  pen?: 'pencil' | 'marker';
  /** A cartoon hand holds the pen and the paint brush. */
  hand?: boolean;
  /** Brush strokes: brush speed in px/s, so colour time follows the size of the shape (unset = fixed fillDuration). */
  fillSpeed?: number;
  /** Brush strokes: how big the colouring brush is (1 = normal, up to 4). */
  brushSize?: number;
  /** Extra pause (s) before a new part of the picture: a shape that does not touch the one before it. */
  partPause?: number;
  overrides: Record<Id, { draw?: number; fill?: number; guess?: boolean; move?: ShapeMove | 'none' }>;
  /**
   * Colour from picture: every shape is coloured with its own part of this
   * coloured picture (shading, shine and glitter included) instead of its flat colour.
   * The flat colour stays for the colour box and colour names.
   */
  picture?: ColourPicture;
}

/** A little move a shape does when its colouring is done. */
export type ShapeMove = 'jump' | 'pop' | 'wiggle' | 'shake' | 'spin' | 'jelly' | 'flip' | 'swing' | 'heartbeat';

/** A coloured picture placed on the page (document px). */
export interface ColourPicture {
  /** Data URL (downscaled on import). */
  src: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Each part twinkles and shines when it is coloured. */
  shine?: boolean;
}

/** Brush settings captured with each reveal stroke so replay is exact. */
export interface RevealBrush {
  size: number;
  hardness: number;
  opacity: number;
  flow: number;
  smoothing: number;
  spacing: number;
  pressureSize: boolean;
}

export interface RevealStroke {
  id: Id;
  brush: RevealBrush;
  usePressure: boolean;
  /** Flattened [x, y, pressure, tMs, …] relative to the stroke start. */
  points: number[];
  /** Idle time before this stroke while recording (ms), capped when replaying. */
  pauseBefore: number;
}

export interface RevealData {
  coverColor: string;
  strokes: RevealStroke[];
  /** Playback speed multiplier for the recorded strokes. */
  speed: number;
  /** Maximum pause between strokes during playback (seconds). */
  maxGap: number;
  /** Delay before the first stroke (seconds). */
  leadIn: number;
}

export interface CanvasSettings {
  width: number;
  height: number;
  background: string;
  transparent: boolean;
}

export type AnimatableProperty = 'x' | 'y' | 'scaleX' | 'scaleY' | 'rotation' | 'opacity' | 'reveal';

export interface Keyframe {
  id: Id;
  time: number; // seconds
  value: number;
  easing: 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'step';
}

export interface AnimationTrack {
  id: Id;
  targetId: Id; // object or layer id
  property: AnimatableProperty;
  keyframes: Keyframe[];
}

export interface TimelineSettings {
  duration: number; // seconds
  fps: 24 | 30 | 60;
  tracks: AnimationTrack[];
}

export type AudioKind = 'music' | 'voice' | 'effect';

/**
 * One sound on the timeline: background music, a recorded voice, or a sound effect.
 * Times are in seconds. The clip plays the source from `trimStart` for `duration`
 * seconds, starting at `start` on the timeline; with `loop` it repeats the
 * source (from `trimStart`) until `duration` is filled.
 */
export interface AudioClip {
  id: Id;
  name: string;
  kind: AudioKind;
  /** A data URL of the sound file, or `sfx:<name>` for a built-in sound that the app makes itself. */
  src: string;
  /** Length of the whole source sound, seconds. */
  length: number;
  start: number;
  duration: number;
  trimStart: number;
  /** 0..2 (1 = as recorded). */
  volume: number;
  fadeIn: number;
  fadeOut: number;
  loop: boolean;
  muted: boolean;
  /** Background music: always repeats until the video ends, also when the video gets longer or shorter. */
  toEnd?: boolean;
  /** Made by "Add drawing sounds" (replaced when that runs again). */
  auto?: boolean;
}

export interface AudioSettings {
  clips: AudioClip[];
  /** Music gets quieter while a voice clip plays. */
  duck: boolean;
}

/** Look of the video: what the picture is drawn on, the frame, the colour box and the colouring tool. */
/** A small picture (channel logo) shown in a corner for the whole video. */
export interface ThemeLogo {
  /** The picture as a data URL (made small when it is picked). */
  src: string;
  corner: 'tl' | 'tr' | 'bl' | 'br';
  /** Size as a part of the video's shorter side (default 0.16). */
  size?: number;
}

/** Your own hand: 1 or more pictures (PNG data URLs) shown one after another so the hand moves a little. */
export interface OwnHand {
  on: boolean;
  frames: string[];
  /** Width / height of the pictures. */
  aspect: number;
  /** The pen tip in each picture, as a fraction of its width and height. */
  tips: Vec2[];
  /** The pictures were made taller by this much to carry the arm off the page (the hand keeps its size). */
  grow?: number;
  /** Height of the hand, as a part of the canvas height (0.2 to 1.2). */
  size: number;
  /** Pictures per second (0 = no shaking). */
  fps: number;
}

export interface VideoTheme {
  /** none: the page colour; the others draw a board behind the picture. */
  board: 'none' | 'paper' | 'notebook' | 'chalkboard' | 'easel';
  frame: 'none' | 'wood' | 'crayon' | 'stars';
  /** What the colours are picked from (shown when a layer has "colour box" on). */
  colourBox: 'dishes' | 'palette' | 'crayons' | 'pencils' | 'markers';
  boxPlace: 'bottom' | 'left' | 'right' | 'top';
  /** What colours the shapes in. */
  brush: 'brush' | 'crayon' | 'pencil' | 'marker' | 'circle';
  /** Fun when a colour is picked: it wiggles, paint splashes, a pop sound. */
  pickFx?: boolean;
  /** Fun at the end: the picture bounces, confetti and stars, big text and clapping. */
  finishFx?: boolean;
  /** Glitter shapes twinkle, shine and pop stars when coloured (on unless false). */
  glitterFx?: boolean;
  /** Your own hand pictures, used instead of the cartoon pen, brush and hand. */
  ownHand?: OwnHand;
  /** At the end, the picture puffs up like a 3D balloon toy, tilts and jumps. */
  popupFx?: boolean;
  /** At the end, a rainbow of colours sweeps across the picture. */
  rainbowFx?: boolean;
  /** Each part bounces when it is done colouring. */
  bounceFx?: boolean;
  /** The move every part does when it is coloured ('mix': a different one each time). A shape's own choice wins. */
  partMove?: ShapeMove | 'mix';
  /** Magic effects: glowing sparkles burst out in the colour when a colour is picked. */
  magicPick?: boolean;
  /** Magic effects: little stars pop out of each part when it is coloured. */
  magicDone?: boolean;
  /** Magic effects: confetti cannons and fireworks when the picture is done. */
  magicFinish?: boolean;
  /** How the colour looks: flat (default), real crayon or real marker. */
  colourLook?: 'flat' | 'crayon' | 'marker';
  /** Neon: glowing lines and colours on a dark night board. */
  neon?: boolean;
  /** Neon: colour of the (dark) lines (default bright blue). */
  neonLine?: string;
  /** Sound effects: a pencil scratch while each line draws. */
  scratchSfx?: boolean;
  /** Sound effects: a bubble pop when each part is fully coloured. */
  fillPopSfx?: boolean;
  /** Sound effects: kids cheer "Yay!" with clapping when the picture is done. */
  cheerSfx?: boolean;
  /** Text shown at the end (default "Well done!"). */
  finishText?: string;
  /** Game: before each new colour, ask "what colour?", count down, pick a wrong colour, then the right one. */
  guess?: boolean;
  /** Seconds to think in the guessing game (default 3). */
  guessWait?: number;
  /** Guessing game: which shapes ask "what colour?": every new colour (default) or only the shapes you tick. */
  guessPick?: 'new' | 'picked';
  /** Guessing game: a voice says "What colour is this?", "Oops!" and "Great job!" (on unless false). */
  guessVoice?: boolean;
  /** Guessing game: a small coloured copy of the finished picture in a corner, so children can answer (on unless false). */
  guessCard?: boolean;
  /** Guessing game: which top corner the copy sits in (default right). */
  guessCardPos?: 'left' | 'right';
  /** Learn colours: each new colour's name pops up big, and a recap of all colours at the end. */
  learn?: boolean;
  /** Learn colours: also say each colour's name out loud (on unless false). */
  sayNames?: boolean;
  /** Where the colour name pops up (page coordinates). Empty: next to the colour box. */
  namePos?: Vec2;
  /** Language of the colour names, shown and said (default: the Story language, else English). */
  nameLang?: 'en' | 'hi';
  /** Matching sides one after another: in a picture that is the same left and right, each part's twin is drawn and coloured right after it. */
  mirror?: boolean;
  /** Counting: shapes of the same colour get numbers 1, 2, 3… as they are coloured, and a count at the end. */
  count?: boolean;
  /** Guess the picture: the drawing stops part way to ask "what is it?", then shows the answer. */
  guessPicture?: boolean;
  /** The answer for "guess the picture" (default: the project name). */
  pictureName?: string;
  /** Shapes: each new clear shape (circle, square, triangle…) glows and its name pops up, and a card at the end. */
  shapes?: boolean;
  /** Wrong-colour fun: a few big parts are coloured a silly colour first, then "Oops!", wiped and coloured right. */
  silly?: boolean;
  /** Lines wait as light dashed lines from the start, then get inked over. */
  dashed?: boolean;
  /** How the waiting lines look: dashes (default) or round dots. */
  dashKind?: 'dash' | 'dot';
  /** Dot to dot: the big outline lines wait as numbered dots (1, 2, 3…) that the pen joins in order. */
  dotNumbers?: boolean;
  /** Dot to dot: about how many numbers (default 20). */
  dotCount?: number;
  /** Trace the picture: the finished coloured picture shows in a corner from the start, as a guide to copy. */
  guide?: boolean;
  /** Where the guide picture's centre sits, as parts of the page (0..1). Default: top right corner. */
  guideAt?: Vec2;
  /** Guide picture width as a part of the page width (default 0.2). */
  guideSize?: number;
  /** Write the picture's name at the bottom when it is finished, traced letter by letter. */
  traceName?: boolean;
  /** Loop ending: after the end, the picture fades back to how the video starts, so it plays round and round smoothly. */
  loop?: boolean;
  /** Channel logo in a corner of the video. */
  logo?: ThemeLogo;
  /** Real brush (p5.brush): hand-made looking lines and colours in the animation and video. Off unless switched on. */
  realBrush?: RealBrushSettings;
}

/** Real brush look for the draw & colour animation (a separate option; the normal pen and brush stay the default). */
export interface RealBrushSettings {
  on: boolean;
  /** What draws the lines ('off': the normal pen line). */
  lines: 'off' | 'pencil' | 'charcoal' | 'marker' | 'pen';
  /** How shapes are coloured ('off': the normal flat colour). */
  colours: 'off' | 'watercolour' | 'pencil';
}

/** The story said in one step (one shape being drawn or coloured). */
export interface StoryLine {
  text: string;
  /** The voice for this step: made from the text, or the person's own recording. */
  audio?: {
    /** Data URL of the sound (WAV or the recording). */
    src: string;
    length: number;
    /** voice: made in the app. mic: recorded here. file: cut from your own voice file. */
    from: 'voice' | 'mic' | 'file';
    /** What a made voice was made from (voice id + text), to know when it is out of date. */
    key?: string;
    /** How loud the voice is, 0..1, 20 times a second (a talking picture opens its mouth with it). */
    env?: number[];
  };
  /** The voice that waits while the voice file is turned off (its piece) or on (the voice from before). */
  spare?: StoryLine['audio'];
  /** Talking picture: how it feels when it says this line. */
  feel?: Feeling;
  /** Talking picture: the move it makes (none: the app picks one that fits the feeling). */
  move?: TalkMove;
  /** Talking picture: said by the pen or the brush (none: by the picture). */
  by?: 'pen';
  /** Written or changed by the person (ready-made lines never replace it). */
  own?: boolean;
}

/** How a talking picture feels: each has its own face and its own way to move. */
export type Feeling = 'happy' | 'scared' | 'angry' | 'ticklish';

/** Moves of the whole picture while it says a line. */
export type TalkMove = 'hop' | 'jump' | 'dance' | 'spin' | 'surprise' | 'shiver' | 'faint' | 'stamp' | 'no' | 'giggle';

/** Talking picture: the picture gets a face, and says the story lines itself. */
export interface TalkSettings {
  on: boolean;
  /** What the picture is ("car"), for the AI prompt. */
  what: string;
  /** Its nature, one of NATURES. */
  nature: string;
  /** The steps the AI writes for (small parts joined), as numbered in the prompt: step 1 is the first. */
  steps: { phase: 'draw' | 'colour'; ids: Id[] }[];
  /** A higher, cartoon-like voice. */
  cute?: boolean;
  /** The picture's own eyes and mouth, hidden because moving ones took their place. */
  hidden?: Id[];
  /** Wrong-colour joke: this shape gets this colour (#rrggbb) first. Its line is in `lines` under jokeKey(id); no line, no joke. */
  joke?: { id: Id; colour: string };
  /** Voice id of the pen and the brush, when they talk back. Their lines are in `lines` under penKey(…). */
  penVoice?: string;
}

/** Story voice-over: one line per step, said while that step is drawn or coloured. */
export interface StorySettings {
  on: boolean;
  lang: 'en' | 'hi';
  /** Voice id, e.g. kokoro-af_heart or en_US-amy-medium (Piper). */
  voice: string;
  /** 0..2 */
  volume: number;
  /** By shape id. */
  lines: Record<Id, StoryLine>;
  /** PC voice (Chatterbox on your computer): your voice clip to copy, and how lively it sounds. */
  pc?: { ref?: { src: string; length: number }; expressive?: number };
  /** Talking picture (older projects have none). */
  talk?: TalkSettings;
}

/**
 * Kind of video, picked when a new video starts (can be changed later: one traced picture makes all of them).
 * draw-fill: lines draw, then colours fill. colour-only: the lines show from the start, only the colouring moves.
 * teaching: a voice line for each step. colour-names: when a colour is picked, its name pops up (and is said).
 * trace: lines wait as dots, the finished picture shows in a corner, and the pen inks over the dots.
 */
export type VideoStyle = 'draw-fill' | 'colour-only' | 'teaching' | 'colour-names' | 'trace';

/** "Paint like a painter" video: colour only, big areas first, thin dark lines last. */
export interface PainterSettings {
  /** The picture to paint (data URL). */
  src: string;
  /** Where the person tapped the eyes and lips, 0..1 of the picture (none when there is no face). */
  eyes: Vec2[];
  lips?: Vec2 | null;
  /** Paint pots on the page (default on). */
  pots?: boolean;
  /** Length of the whole video, seconds. */
  seconds: number;
  /** Video length and page before it was turned on, to put back when it is turned off. */
  before?: { duration: number; width: number; height: number };
}

export interface ProjectDocument {
  format: 'prodraw';
  version: 1;
  id: Id;
  name: string;
  createdAt: number;
  updatedAt: number;
  canvas: CanvasSettings;
  layers: Record<Id, Layer>;
  /** Layer ids, bottom → top. */
  layerOrder: Id[];
  objects: Record<Id, SceneObject>;
  timeline: TimelineSettings;
  /** Music, voice and sound effects (older projects have none). */
  audio?: AudioSettings;
  /** Story voice-over (older projects have none). */
  story?: StorySettings;
  /** Video look (older projects have none: plain page, paint dishes at the bottom, brush). */
  theme?: VideoTheme;
  /** "Paint like a painter": while set, the video shows this picture being painted (no lines first). */
  painter?: PainterSettings;
  /** Kind of video (older projects have none: draw then fill). */
  style?: VideoStyle;
}
