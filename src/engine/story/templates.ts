/**
 * Ready-made story lines (free, offline): fun, varied lines from the step and
 * the shape's colour, in English or Hindi. The same picture always gets the
 * same lines, so making them again does not change what you heard.
 */
import type { StorySettings } from '@/types/document';
import type { StoryStep } from './story';
import { numberWord } from '../theme/count';
import { shapeName } from '../theme/shapes';

type Lang = StorySettings['lang'];

const COLOURS: [string, [number, number, number], string, string][] = [
  ['red', [220, 40, 40], 'red', 'लाल'],
  ['orange', [245, 140, 40], 'orange', 'नारंगी'],
  ['yellow', [250, 215, 60], 'yellow', 'पीला'],
  ['cream', [245, 225, 160], 'light yellow', 'हल्का पीला'],
  ['green', [60, 170, 60], 'green', 'हरा'],
  ['darkgreen', [30, 100, 40], 'dark green', 'गहरा हरा'],
  ['skyblue', [140, 200, 240], 'sky blue', 'आसमानी'],
  ['lightblue', [205, 225, 245], 'light blue', 'हल्का नीला'],
  ['blue', [40, 90, 210], 'blue', 'नीला'],
  ['purple', [130, 70, 170], 'purple', 'बैंगनी'],
  ['pink', [245, 130, 180], 'pink', 'गुलाबी'],
  ['brown', [140, 80, 40], 'brown', 'भूरा'],
  ['black', [25, 25, 25], 'black', 'काला'],
  ['white', [250, 250, 250], 'white', 'सफ़ेद'],
  ['grey', [150, 150, 150], 'grey', 'स्लेटी'],
];

/** A simple colour name a child knows, for a #rrggbb colour. */
export function colourName(hex: string, lang: Lang): string {
  const k = colourKey(hex);
  if (!k) return lang === 'hi' ? 'रंग' : 'colour';
  const row = COLOURS.find((x) => x[0] === k)!;
  return lang === 'hi' ? row[3] : row[2];
}

/** Which of the known colours (red, sky blue…) a #rrggbb colour is: its key, like 'skyblue' (null when it is not a colour). */
export function colourKey(hex: string): string | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  // Colours with almost no colour in them are black, grey or white.
  if (Math.max(...c) - Math.min(...c) < 22) {
    const l = (c[0] + c[1] + c[2]) / 3;
    return l < 60 ? 'black' : l > 232 ? 'white' : 'grey';
  }
  let best = COLOURS[0];
  let bd = Infinity;
  for (const k of COLOURS) {
    const d = (k[1][0] - c[0]) ** 2 * 0.3 + (k[1][1] - c[1]) ** 2 * 0.59 + (k[1][2] - c[2]) ** 2 * 0.11;
    if (d < bd) {
      bd = d;
      best = k;
    }
  }
  return best[0];
}

const T = {
  en: {
    start: (what: string) => [`Hello friends! Today let's draw ${what}!`, `Hi kids! Let's draw ${what} together!`, `Are you ready? Let's draw ${what}!`],
    draw: ['Now a line here.', "Let's add this part.", 'Slowly, slowly...', 'Look, it is taking shape!', 'Another line!', 'Nice and smooth.', 'What will it be?', 'Keep going!'],
    lastDraw: ['Our drawing is ready! Now let us colour it!', 'All done drawing! Time for colours!'],
    colour: (c: string) => [`Let's colour this ${c}!`, `Now ${c}! Dip, dip, dip!`, `This part is ${c}.`, `Which colour next? ${cap(c)}!`, `Pretty ${c} here!`, `Let's paint it ${c}.`],
    same: (c: string) => [`More ${c}!`, `A little more ${c}.`, `${cap(c)} again!`],
    lastColour: (c: string) => [`And the last part, ${c}! Wow, so pretty!`, `Last one, ${c}! We did it!`],
    countFirst: (c: string, n: string) => [`Let's count the ${c} parts! ${n}!`, `How many ${c} parts? Let's count! ${n}!`],
    countLast: (c: string, n: string, w: string) => [`${n}! There are ${w} ${c} parts!`, `${n}! We counted ${w}!`],
    silly: (w: string, c: string) => [`Hmm, ${w}? Oops, that is silly! It should be ${c}!`, `${cap(w)}? No, no, no! Let's make it ${c}!`, `Oh no, ${w} is wrong! The right colour is ${c}!`],
    shape: (n: string) => [`Look, ${n}!`, `This shape is ${n}!`, `Can you see ${n}?`],
    whatDraw: ['What am I drawing? Can you guess?', 'Look carefully! What will this be?', 'Hmm, what is this going to be?'],
    reveal: (what: string) => [`It's ${what}! Did you guess it?`, `Yes! It's ${what}! Well done if you guessed it!`],
    learn: (c: string) => [`This is ${c}! Can you say ${c}?`, `Look, ${c}! This colour is ${c}.`, `${cap(c)}! Say it with me: ${c}!`, `Here is ${c}. ${cap(c)}!`],
    guess: ['What colour is this? Can you guess?', 'Hmm, which colour here? Tell me!', 'Guess the colour! Three, two, one...', 'What colour should this be?'],
  },
  hi: {
    start: (what: string) => [`नमस्ते दोस्तों! आज हम ${what} बनाएँगे!`, `चलो बच्चों, साथ में ${what} बनाते हैं!`, `क्या तुम तैयार हो? चलो ${what} बनाते हैं!`],
    draw: ['अब यहाँ एक रेखा।', 'चलो यह हिस्सा बनाते हैं।', 'धीरे-धीरे...', 'देखो, चित्र बन रहा है!', 'एक और रेखा!', 'बहुत बढ़िया।', 'बताओ, यह क्या बनेगा?', 'चलते रहो!'],
    lastDraw: ['हमारा चित्र तैयार है! अब रंग भरते हैं!', 'चित्र बन गया! अब रंगों की बारी!'],
    colour: (c: string) => [`चलो इसे ${c} रंग से रंगते हैं!`, `अब ${c} रंग!`, `यह हिस्सा ${c} है।`, `अगला रंग कौन सा? ${c}!`, `यहाँ सुंदर ${c} रंग!`],
    same: (c: string) => [`और ${c}!`, `थोड़ा और ${c}।`, `फिर से ${c}!`],
    lastColour: (c: string) => [`और आख़िरी हिस्सा, ${c}! वाह, कितना सुंदर!`, `आख़िरी रंग, ${c}! हो गया!`],
    countFirst: (c: string, n: string) => [`चलो ${c} हिस्से गिनते हैं! ${n}!`, `कितने ${c} हिस्से हैं? गिनो! ${n}!`],
    countLast: (c: string, n: string, w: string) => [`${n}! कुल ${w} ${c} हिस्से!`, `${n}! हमने ${w} गिने!`],
    silly: (w: string, c: string) => [`अरे, ${w}? यह तो गलत है! इसे ${c} होना चाहिए!`, `${w}? नहीं, नहीं! चलो इसे ${c} करते हैं!`],
    shape: (n: string) => [`देखो, ${n}!`, `यह आकार ${n} है!`, `क्या तुम्हें ${n} दिख रहा है?`],
    whatDraw: ['मैं क्या बना रहा हूँ? बताओ!', 'ध्यान से देखो! यह क्या बनेगा?', 'सोचो, यह क्या बनने वाला है?'],
    reveal: (what: string) => [`यह ${what} है! क्या तुमने सही बताया?`, `हाँ! यह ${what} है! शाबाश!`],
    learn: (c: string) => [`यह ${c} रंग है! बोलो, ${c}!`, `देखो, ${c}! यह रंग ${c} है।`, `${c}! मेरे साथ बोलो: ${c}!`],
    guess: ['यह कौन सा रंग होगा? बताओ!', 'सोचो, यहाँ कौन सा रंग आएगा?', 'रंग पहचानो! तीन, दो, एक...', 'इसमें कौन सा रंग भरें?'],
  },
};

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A fixed pick from a list, from a seed. */
const pick = <X,>(xs: X[], seed: number) => xs[Math.abs(Math.imul(seed + 1, 2654435761)) % xs.length];

/** What the picture is, for "let's draw a …" (the project name when it is a real name). */
export function pictureWord(name: string, lang: Lang): string {
  const n = name.trim();
  if (!n || /^(untitled|my picture|picture|drawing|image|img|photo|new)\b/i.test(n) || /\d{3,}|[_.]/.test(n)) return lang === 'hi' ? 'एक सुंदर चित्र' : 'a lovely picture';
  if (lang === 'hi') return n;
  return /^(a|an|the|my)\s/i.test(n) ? n : `${/^[aeiou]/i.test(n) ? 'an' : 'a'} ${n}`;
}

/**
 * Ready-made lines for the steps. Not every line is said: the first step,
 * about every 6th line, the last line and every colour step get a line.
 */
export function templateLines(steps: StoryStep[], name: string, lang: Lang, opts: { pictureAt?: number; answer?: string } = {}): Map<string, string> {
  const t = T[lang];
  const out = new Map<string, string>();
  const draws = steps.filter((s) => s.phase === 'draw');
  const colours = steps.filter((s) => s.phase === 'colour');
  // Guess the picture: do not say what it is at the start; say it after the pause.
  const game = opts.pictureAt !== undefined;
  const revealAt = game ? draws.findIndex((s) => s.start >= opts.pictureAt! - 1e-6) : -1;
  const answer = opts.answer?.trim() ? (lang === 'hi' ? opts.answer.trim() : pictureWord(opts.answer, lang)) : '';
  const shapeLine = (s: StoryStep, i: number) => {
    if (!s.shape) return '';
    const n = shapeName(s.shape, lang);
    return pick(t.shape(lang === 'hi' ? n : `${/^[aeiou]/.test(n) ? 'an' : 'a'} ${n}`), i);
  };
  draws.forEach((s, i) => {
    if (s.shape && !(game && (i === 0 || i === revealAt))) out.set(s.id, shapeLine(s, i));
    else if (game && i === 0) out.set(s.id, pick(t.whatDraw, 0));
    else if (game && i === revealAt) out.set(s.id, answer ? pick(t.reveal(answer), i) : pick(t.draw, i));
    else if (i === 0) out.set(s.id, pick(t.start(pictureWord(name, lang)), i));
    else if (i === draws.length - 1 && colours.length) out.set(s.id, pick(t.lastDraw, i));
    else if (i % 6 === 0) out.set(s.id, pick(t.draw, i / 6));
  });
  let prev = '';
  colours.forEach((s, i) => {
    const c = colourName(s.colour ?? '', lang);
    const first = i === 0 && !draws.length;
    const num = (n: number) => cap(numberWord(n, lang));
    let line = s.guess
      ? pick(t.guess, i)
      : s.count
        ? s.count === 1
          ? pick(t.countFirst(c, num(1)), i)
          : s.count === s.countOf
            ? pick(t.countLast(c, num(s.count), numberWord(s.count, lang)), i)
            : `${num(s.count)}!`
        : s.learn ? pick(t.learn(c), i) : i === colours.length - 1 && colours.length > 1 ? pick(t.lastColour(c), i) : c === prev ? pick(t.same(c), i) : pick(t.colour(c), i);
    if (first) line = `${pick(t.start(pictureWord(name, lang)), 0)} ${line}`;
    if (s.silly && !s.guess) line = pick(t.silly(colourName(s.silly, lang), c), i);
    if (s.shape) line = `${shapeLine(s, i)} ${line}`;
    out.set(s.id, line);
    prev = c;
  });
  return out;
}
