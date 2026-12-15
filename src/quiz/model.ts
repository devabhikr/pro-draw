/**
 * Quiz video maker: the project and the question sheet.
 *
 * A quiz project is a list of questions pasted from a sheet (one row each),
 * pictures matched to the questions by name, a look (title, background,
 * colours), a voice and a mascot. Everything else (the scenes, their timing,
 * the sounds) is worked out from it, so the same project always gives the
 * same video.
 */

export type Round = 'easy' | 'medium' | 'hard';
export const ROUNDS: Round[] = ['easy', 'medium', 'hard'];
export type QuizLang = 'en' | 'hi';
/** The games. Each game is its own look and timing; more come later. */
export type QuizGame = 'gk4';

export interface QuizQuestion {
  round: Round;
  question: string;
  /** 2 to 4 options (A, B, C, D). */
  options: string[];
  /** Index of the right option. */
  answer: number;
  /** Picture name from the sheet (matched to an added picture). Empty: try the answer's name. */
  picture: string;
  /** Row in the sheet (1 = first), for messages. */
  row: number;
}

export interface SheetProblem {
  row: number;
  message: string;
}

/** A made voice line: the sound and how loud it is over time (for the mascot's mouth). */
export interface VoiceClip {
  /** WAV as a data URL. */
  src: string;
  /** Seconds. */
  length: number;
  /** Loudness 0..1, one value every 1/ENV_RATE s. */
  env: number[];
}
export const ENV_RATE = 30;

/** The mascot is made of parts. Each part is a picture of the same size (all on one page), so they stack. */
export type MascotPart = 'body' | 'eyes' | 'eyesClosed' | 'mouthClosed' | 'mouthHalf' | 'mouthOpen' | 'arm' | 'armThumb';
export const MASCOT_PARTS: { id: MascotPart; name: string; hint: string }[] = [
  { id: 'body', name: 'Body', hint: 'Everything that never moves: body, head, legs, other arm.' },
  { id: 'eyes', name: 'Eyes open', hint: 'Open eyes.' },
  { id: 'eyesClosed', name: 'Eyes closed', hint: 'Closed eyes (for blinks).' },
  { id: 'mouthClosed', name: 'Mouth closed', hint: 'Shown when the voice is quiet.' },
  { id: 'mouthHalf', name: 'Mouth half open', hint: 'Shown when the voice is soft.' },
  { id: 'mouthOpen', name: 'Mouth open', hint: 'Shown when the voice is loud.' },
  { id: 'arm', name: 'Waving arm', hint: 'Turns at the shoulder: waves while talking.' },
  { id: 'armThumb', name: 'Thumbs-up arm', hint: 'Shown when the right answer shows.' },
];

export interface MascotSettings {
  on: boolean;
  /** Your own part pictures (PNG data URLs). A missing part uses the built-in one. */
  parts: Partial<Record<MascotPart, string>>;
  /** Shoulder point the arm turns around, as a part of the picture's width and height (0..1). */
  shoulder: { x: number; y: number };
}

export interface QuizVoiceSettings {
  on: boolean;
  lang: QuizLang;
  voice: string;
  /** Made lines, by `voiceKey(voice, text)`. Lines no longer used are dropped when voices are made again. */
  lines: Record<string, VoiceClip>;
}

export interface QuizProject {
  id: string;
  game: QuizGame;
  /** Shown in the intro and used as the file name. */
  title: string;
  /** The pasted sheet, as typed. */
  sheet: string;
  /** Pictures by name (`pictureKey`): data URLs. */
  pictures: Record<string, string>;
  /** Background picture (data URL), or null for the colour background. */
  background: string | null;
  /** Two colours of the background. */
  colours: [string, string];
  /** Seconds to think (the timer). */
  thinkTime: number;
  /** Ready-made music under the whole video ('' = none). */
  music: string;
  voice: QuizVoiceSettings;
  mascot: MascotSettings;
  updated: number;
}

export const MUSIC = [
  { src: '', name: 'No music' },
  { src: './sounds/music/sunny-marimba.mp3', name: 'Sunny marimba' },
  { src: './sounds/music/cartoon-march.mp3', name: 'Cartoon march' },
  { src: './sounds/music/playful-pizzicato.mp3', name: 'Playful pizzicato' },
  { src: './sounds/music/calm-harp.mp3', name: 'Calm harp' },
  { src: './sounds/music/sleepy-music-box.mp3', name: 'Music box' },
];

export const SAMPLE_SHEET = [
  'round\tquestion\tA\tB\tC\tD\tanswer\tpicture',
  'easy\tWhich animal is called the King of the Jungle?\tLion\tTiger\tBear\tElephant\tA\tlion',
  'easy\tHow many legs does a spider have?\t6\t4\t8\t10\tC\tspider',
  'easy\tWhat colour is a ripe banana?\tRed\tYellow\tBlue\tGreen\tB\tbanana',
  'medium\tWhat is the capital of France?\tRome\tMadrid\tBerlin\tParis\tD\tparis',
  'medium\tWhich is the biggest planet?\tEarth\tJupiter\tMars\tVenus\tB\tjupiter',
  'medium\tHow many days are in a leap year?\t365\t364\t366\t360\tC\tcalendar',
  'hard\tWhich is the largest ocean?\tAtlantic\tIndian\tPacific\tArctic\tC\tocean',
  'hard\tWho painted the Mona Lisa?\tLeonardo da Vinci\tPablo Picasso\tVincent van Gogh\tMichelangelo\tA\tmona lisa',
  'hard\tWhat is the chemical symbol for gold?\tAg\tAu\tGd\tGo\tB\tgold',
].join('\n');

export function newProject(id: string): QuizProject {
  return {
    id,
    game: 'gk4',
    title: 'General Knowledge Quiz',
    sheet: SAMPLE_SHEET,
    pictures: {},
    background: null,
    colours: ['#5b3cc4', '#ff7eb3'],
    thinkTime: 5,
    music: '',
    voice: { on: true, lang: 'en', voice: 'kokoro-af_heart', lines: {} },
    mascot: { on: true, parts: {}, shoulder: { x: 0.7, y: 0.56 } },
    updated: Date.now(),
  };
}

/** Fills in anything an older saved project does not have. */
export function fixProject(p: Partial<QuizProject> & { id: string }): QuizProject {
  const d = newProject(p.id);
  return {
    ...d,
    ...p,
    voice: { ...d.voice, ...p.voice, lines: p.voice?.lines ?? {} },
    mascot: { ...d.mascot, ...p.mascot, parts: p.mascot?.parts ?? {}, shoulder: p.mascot?.shoulder ?? d.mascot.shoulder },
    colours: p.colours ?? d.colours,
  };
}

/** The name a picture is matched by: "Mona Lisa.JPG", "mona-lisa" and "monalisa" are all "monalisa". */
export function pictureKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/\.(png|jpe?g|webp|gif|bmp|avif|svg)$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

const ROUND_WORDS: Record<string, Round> = {
  easy: 'easy', e: 'easy', '1': 'easy', level1: 'easy', 'आसान': 'easy',
  medium: 'medium', m: 'medium', '2': 'medium', level2: 'medium', 'मध्यम': 'medium', 'मीडियम': 'medium',
  hard: 'hard', h: 'hard', '3': 'hard', level3: 'hard', 'कठिन': 'hard', 'मुश्किल': 'hard',
};

/** Splits one CSV row (commas, "quoted, text" and "" for a quote). */
function csvCells(row: string): string[] {
  const out: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (q) {
      if (c === '"' && row[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"' && !cur.trim()) q = true;
    else if (c === ',') {
      out.push(cur);
      cur = '';
    } else cur += c;
  }
  out.push(cur);
  return out;
}

/** The cells of a row: tabs (pasted from Google Sheets or Excel), else commas. */
export function rowCells(row: string): string[] {
  return (row.includes('\t') ? row.split('\t') : csvCells(row)).map((c) => c.trim());
}

const LETTERS = ['a', 'b', 'c', 'd'];

/**
 * Reads the pasted sheet. Columns: round, question, A, B, C, D, answer, picture.
 * The first row may be a heading. The answer is a letter (A–D), a number (1–4)
 * or the right option's text. Empty rows are skipped.
 */
export function parseSheet(text: string): { questions: QuizQuestion[]; problems: SheetProblem[] } {
  const questions: QuizQuestion[] = [];
  const problems: SheetProblem[] = [];
  const rows = text.replace(/\r/g, '').split('\n');
  rows.forEach((raw, i) => {
    const row = i + 1;
    if (!raw.trim()) return;
    const cells = rowCells(raw);
    if (i === 0 && /^(round|level|राउंड)$/i.test(cells[0] ?? '')) return;
    const [r = '', question = '', a = '', b = '', c = '', d = '', ans = '', picture = ''] = cells;
    const round = ROUND_WORDS[r.toLowerCase().replace(/\s+/g, '')];
    if (!round) return void problems.push({ row, message: `Row ${row}: the round should be easy, medium or hard (it says "${r}").` });
    if (!question) return void problems.push({ row, message: `Row ${row}: the question is empty.` });
    const options = [a, b, c, d];
    while (options.length && !options[options.length - 1]) options.pop();
    if (options.length < 2) return void problems.push({ row, message: `Row ${row}: give at least 2 options (A and B).` });
    if (options.some((o) => !o)) return void problems.push({ row, message: `Row ${row}: an option in the middle is empty.` });
    const key = ans.trim().toLowerCase().replace(/[.)]$/, '');
    let answer = LETTERS.indexOf(key);
    if (answer < 0 && /^[1-4]$/.test(key)) answer = Number(key) - 1;
    if (answer < 0) answer = options.findIndex((o) => o.toLowerCase() === key);
    if (answer < 0 || answer >= options.length) return void problems.push({ row, message: `Row ${row}: the answer should be ${LETTERS.slice(0, options.length).join(', ').toUpperCase()} (it says "${ans}").` });
    questions.push({ round, question, options, answer, picture, row });
  });
  return { questions, problems };
}

/** Questions in video order: all easy ones, then medium, then hard (sheet order inside a round). */
export function videoOrder(questions: QuizQuestion[]): QuizQuestion[] {
  return ROUNDS.flatMap((r) => questions.filter((q) => q.round === r));
}

/** The picture for a question: its picture name, else a picture named like the answer. */
export function questionPicture(p: Pick<QuizProject, 'pictures'>, q: QuizQuestion): string | null {
  if (q.picture) return p.pictures[pictureKey(q.picture)] ?? null;
  return p.pictures[pictureKey(q.options[q.answer])] ?? null;
}

/** Questions whose picture is named but not added yet (names, once each). */
export function missingPictures(p: Pick<QuizProject, 'pictures'>, questions: QuizQuestion[]): string[] {
  const out = new Set<string>();
  for (const q of questions) if (q.picture && !p.pictures[pictureKey(q.picture)]) out.add(q.picture);
  return [...out];
}

// ------------------------------------------------------------- words

export const OPTION_LETTERS = ['A', 'B', 'C', 'D'];

const WORDS = {
  en: {
    round: { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as Record<Round, string>,
    roundTitle: (r: Round) => `${WORDS.en.round[r]} round`,
    level: (n: number) => `Level ${n}`,
    question: (n: number, of: number) => `Question ${n}/${of}`,
    canYou: (n: number) => `Can you answer all ${n} questions?`,
    outroTitle: 'How many did you get right?',
    outroSub: 'Write your score in the comments!',
    sayIntro: (title: string, n: number) => `${title}! Can you answer all ${n} questions? Let's play!`,
    sayRound: (r: Round) => `${WORDS.en.round[r]} round!`,
    sayAnswer: (letter: string, text: string) => `The answer is ${letter}, ${text}!`,
    sayOutro: 'How many did you get right? Write your score in the comments!',
  },
  hi: {
    round: { easy: 'आसान', medium: 'मीडियम', hard: 'मुश्किल' } as Record<Round, string>,
    roundTitle: (r: Round) => `${WORDS.hi.round[r]} राउंड`,
    level: (n: number) => `लेवल ${n}`,
    question: (n: number, of: number) => `सवाल ${n}/${of}`,
    canYou: (n: number) => `क्या आप सभी ${n} सवालों के जवाब दे सकते हैं?`,
    outroTitle: 'आपके कितने जवाब सही हुए?',
    outroSub: 'कमेंट में अपना स्कोर लिखें!',
    sayIntro: (title: string, n: number) => `${title}! क्या आप सभी ${n} सवालों के जवाब दे सकते हैं? चलिए खेलते हैं!`,
    sayRound: (r: Round) => `${WORDS.hi.round[r]} राउंड!`,
    sayAnswer: (letter: string, text: string) => `सही जवाब है ${letter}, ${text}!`,
    sayOutro: 'आपके कितने जवाब सही हुए? कमेंट में अपना स्कोर लिखें!',
  },
};
export const wordsFor = (lang: QuizLang) => WORDS[lang];

/** What a made voice is made from (same as ProDraw's story voices). */
export const voiceKey = (voice: string, text: string) => `${voice}|${text.trim()}`;
