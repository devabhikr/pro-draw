/** The prompt for a free AI chat that draws one picture for a letter video (read by own.ts). */
import { shortLine } from './glyph';
import { PROMPT_START, type Idea } from './own';

const EXAMPLE = `{
 "name": "...", "word": "...", "talk": "...",
 "parts": [
  { "name": "leaf", "color": "#43a047", "d": "M 520 210 C 580 130 690 130 740 170 C 680 240 590 260 520 210 Z" },
  { "name": "apple", "color": "#e53935", "d": "M 500 250 C 600 170 830 200 830 470 C 830 760 650 900 500 840 C 350 900 170 760 170 470 C 170 200 400 170 500 250 Z", "details": ["M 500 250 C 490 300 495 330 505 350"] }
 ],
 "eyes": [[380, 480, 45], [620, 480, 45]], "mouth": [500, 610, 130], "cheeks": [[290, 590], [710, 590]]
}`;
const SHAPES_EXAMPLE = `{
 "word": "...", "talk": "...",
 "parts": [
  { "name": "wall", "color": "#ffd98a", "rect": [250, 480, 500, 420] },
  { "name": "roof", "color": "#ff6b5e", "d": "M 500 180 L 830 480 L 170 480 Z" },
  { "name": "window", "color": "#8fd6ff", "circle": [500, 370, 45] }
 ],
 "eyes": [[400, 600, 45], [600, 600, 45]], "mouth": [500, 720, 120], "cheeks": [[310, 700], [690, 700]]
}`;

const STEPS_EXAMPLE = `{
 "word": "...", "talk": "...",
 "steps": [
  { "name": "...", "say": "..." },
  { "name": "...", "say": "..." }
 ],
 "parts": [
  { "name": "leaf", "step": 2, "color": "#43a047", "d": "M 520 210 C 580 130 690 130 740 170 C 680 240 590 260 520 210 Z" },
  { "name": "apple", "step": 1, "color": "#e53935", "d": "M 500 250 C 600 170 830 200 830 470 C 830 760 650 900 500 840 C 350 900 170 760 170 470 C 170 200 400 170 500 250 Z" }
 ],
 "eyes": [[380, 480, 45], [620, 480, 45]], "mouth": [500, 610, 130], "cheeks": [[290, 590], [710, 590]]
}`;

export function ownPrompt(idea: Idea, glyph: string[]): string {
  const word = idea.word.trim() || 'a cute cat';
  const letter = idea.letter.trim();
  const shapes = idea.kind === 'shapes';
  const stay = idea.kind === 'stay';
  const steps = idea.kind === 'steps';
  const language = idea.lang === 'hi' ? 'simple Hindi (Devanagari letters)' : 'simple English';
  const task = steps
    ? `Draw: ${word}. My video teaches small kids to draw it themselves, one easy step after the other. So use only a few big, easy shapes.`
    : shapes
    ? `Build this picture ONLY from circles (or ovals), triangles and squares (or rectangles): ${word}.
Use every kind at least once, 4 to 10 shapes in all. Kids must see at once what it is.`
    : stay
      ? `In my video the number or letter "${letter}" turns into: ${word}.
The "${letter}" stays inside the finished picture as a thick blue line. These are its lines on the grid:
${glyph.map((d) => `  ${shortLine(d)}`).join('\n')}
Draw ${word} AROUND these lines: "${letter}" must be a real edge of the picture, such as its back, neck, belly or side. Where a part touches the "${letter}", its edge must go through the same points. First decide which side of each line is the body. Turn or bend the ${word} so that it fits the "${letter}", not the other way round.`
      : `Draw: ${word}. In my video the lines of the letter "${letter}" fly and bend into this picture. Do not draw the letter.`;
  return `${PROMPT_START} An app draws the outline of every part with a pencil, paints it with a brush, and then the picture gets a face and talks.

${task}

STYLE: one big, simple, cute cartoon, like a sticker for small kids. Seen from the side or the front, whichever is easiest to know at once. Round and friendly, bright colours.

GRID: x goes from 0 (left) to 1000 (right), y from 0 (top) down to 1000. Fill most of it.

ANSWER WITH ONE \`\`\`json CODE BLOCK AND NOTHING ELSE, like this example (a different picture):
${steps ? STEPS_EXAMPLE : shapes ? SHAPES_EXAMPLE : EXAMPLE}

RULES
1. "parts": ${shapes ? 'every shape is "circle": [x, y, radius], "ellipse": [x, y, rx, ry], "rect": [left, top, width, height], or a triangle "d": "M x y L x y L x y Z"' : `${steps ? '3 to 9' : '4 to 14'} closed shapes. "d" is SVG path data with only absolute M, C, L and Z, whole numbers, smooth C curves, and it ends with Z`}. List them from BACK to FRONT: what is behind comes first.
2. "color" is "#rrggbb". Parts that touch need different colours. No black areas.
3. Do NOT draw eyes, a mouth or cheeks as parts. Give their places: "eyes" [x, y, size] (size 25 to 60; two eyes, or one when it is seen from the side), "mouth" [x, y, width], "cheeks" [x, y]. They must lie on the face, with free space around them.
${shapes ? '' : '4. "details" are up to 3 thin open lines inside a part (a fold, a stripe, a wing line). Leave it out when there are none.\n'}5. "word": the name of the picture in ${language}. ${steps ? `"talk": it says who it is and one TRUE, easy fact about itself, at most 12 words, in ${language}. "steps": 3 to 5 steps in drawing order, the biggest shape first. "name" is what is drawn, at most 3 words; "say" is what the teacher says, at most 9 words (like "First, a big round shape."), both in ${language}. Every part has the number of its "step", from 1, and every step has a part. The face and the colours come after the steps by themselves.` : `"talk": what it says, at most 7 words, in ${language}, funny and easy, with its sound if it has one (like "Quack quack! I am a duck!").`}${shapes || steps ? '' : ` "name": how "${letter}" is said, in ${language}.`}
6. Check at the end: does it look like ${word}? Do parts that belong together touch?`;
}

/** Messages to send to the AI when the picture is not good yet. */
export const ownFixes = (idea: Idea): string[] => [
  `It does not look like ${idea.word || 'the picture'} yet. Think about what makes it special, make those parts bigger and clearer, and send the whole JSON again.`,
  ...(idea.kind === 'stay' ? [`The picture does not follow the "${idea.letter}". Let the edge of the biggest part go exactly through the points of the "${idea.letter}", and send the whole JSON again.`] : []),
  'Some parts are in the wrong place or do not touch. Check every part on the grid and send the whole JSON again.',
  'The eyes and mouth are not on the face. Correct their places and send the whole JSON again.',
];
