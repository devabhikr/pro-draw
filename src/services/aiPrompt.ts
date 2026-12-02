/**
 * The prompt to paste into a free AI chat (ChatGPT, Gemini, Claude, Copilot…)
 * so it answers with an "AI drawing" JSON that ProDraw opens and animates (see
 * aiDrawing.ts). The same text is in docs/AI-PROMPT.md for people who want to
 * copy it from GitHub.
 */

/** A tiny example that is a valid AI drawing (checked by the unit tests). Parts go back to front. */
export const AI_EXAMPLE = {
  prodraw: 'ai-drawing',
  name: 'Red apple',
  width: 1000,
  height: 1000,
  parts: [
    { name: 'leaf', color: '#43a047', d: 'M520 210 C580 130 690 130 740 170 C680 240 590 260 520 210 Z', details: ['M530 205 C600 185 660 175 720 172'] },
    { name: 'stem', color: '#8d6e63', d: 'M490 250 C485 190 500 140 530 100 L552 116 C528 150 516 195 520 250 Z' },
    { name: 'apple', color: '#e53935', d: 'M500 250 C600 170 830 200 830 470 C830 760 650 900 500 840 C350 900 170 760 170 470 C170 200 400 170 500 250 Z', details: ['M500 250 C490 300 495 330 505 350'] },
    { name: 'shine', color: '#ffffff', d: 'M270 420 C280 340 330 300 380 290 C350 340 320 390 300 450 C290 470 265 460 270 420 Z' },
  ],
};

export interface PromptOptions {
  /** True when the person attaches a picture for the AI to trace. */
  picture?: boolean;
}

/** The full prompt. With a picture, the AI traces it; without, it draws the subject. */
export function aiPrompt(subject: string, opts: PromptOptions = {}): string {
  const what = subject.trim() || 'a cute cat';
  const example = JSON.stringify(AI_EXAMPLE, null, 1)
    .replace(/\n\s+"(d|name|color|details)"/g, ' "$1"')
    .replace(/\[\n\s+"M/g, '["M')
    .replace(/"\n\s+\]/g, '"]')
    .replace(/\n\s+}/g, ' }');
  const task = opts.picture
    ? `TRACE THE PICTURE I ATTACHED (${what}).
Copy it as exactly as you can: the same pose, the same shapes, the same sizes and places, the same colours. Do not add anything that is not in the picture. Do not draw it your own way.`
    : `DRAW: ${what}
Simple and cute, like a page in a kids' colouring book.`;
  return `You make drawings for ProDraw, an app that makes kids' "how to draw" videos. The app draws the outline of every part with a pen, then paints every part with a brush.

${task}

WORK LIKE THIS (in your head, do not write it):
1. List the parts. A part is one area with one colour: head, body, arms, legs, hands, shoes, eyes, nose, mouth, a logo, a spot.
2. Lay a grid over the ${opts.picture ? 'picture' : 'drawing'}: x goes from 0 (left edge) to 1000 (right edge). y goes from 0 (top) down, with the same step size as x${opts.picture ? ', so a tall picture goes past y 1000' : ''}.
3. For each part, find its left, right, top and bottom on the grid. Check the sizes against each other (is the head wider than the body? how long are the legs?).
4. Go round the edge of each part with 4 to 14 points joined by smooth C curves. Small parts need 3 to 6 points.

ANSWER WITH ONE \`\`\`json CODE BLOCK AND NOTHING ELSE:
{
 "prodraw": "ai-drawing",
 "name": "short name",
 "width": 1000, "height": 1000,
 "parts": [ { "name": "body", "color": "#rrggbb", "d": "M... Z", "details": ["M..."] } ]
}
("height" is the bottom of your drawing on the grid.)

RULES FOR PARTS
1. List the parts from BACK to FRONT. A part behind another part comes first (an arm behind the body, a far leg). Parts that sit on top come last: eyes, pupils, nose, mouth, logos, shines.
2. Draw every part whole, as a closed shape ending with Z, even where a front part covers it. The app hides the lines that are behind front parts by itself.
3. "color" is the colour of that area in the ${opts.picture ? 'picture' : 'drawing'}, written "#rrggbb". White areas are "#ffffff": the whites of the eyes, teeth, shines. Use black only for areas that are really black.
4. An eye is two parts: the white (or coloured) eye, then the pupil on top of it.
5. Hands are a round mitten shape, feet a simple shoe shape. Fingers and toes are "details" lines, not many small parts.
6. "details" are a few thin lines inside a part that are not an area of their own: a mouth line, fingers, a fold. Open lines, no Z. At most 3 for each part. Leave "details" out when there are none.
7. Skip patterns and textures: fur, hair strands, web lines, stripes, scales, shading. Paint the area one colour instead.
8. Never draw the same line twice. Never draw a line that is not in the ${opts.picture ? 'picture' : 'drawing'}.

RULES FOR "d"
- SVG path data with only absolute M, C, L, Q and Z. Whole numbers only.
- Use smooth C curves, like a cartoon. Use L only for really straight edges.

SIZE: 6 to 30 parts. Keep the whole answer short (under 12000 characters) so it is not cut off.

EXAMPLE (a red apple, parts back to front):
${example}`;
}

/** Short follow-up messages to send to the AI when the drawing needs a fix. */
export const AI_FIXES = [
  'The shapes do not match my picture. Look at the picture again, measure each part on the 0 to 1000 grid, and send the whole JSON again.',
  'The colours are wrong. Use the real colour of each area in my picture. White areas must be #ffffff.',
  'There are extra lines. Remove every line that is not in my picture, and skip patterns like fur or web lines.',
  'Make the hands and feet simple round shapes, with fingers as a few detail lines.',
  'Make the lines smoother and rounder, with C curves.',
  'Your answer was cut off. Send the whole JSON again, shorter.',
];
