/**
 * The prompt to paste into a free AI chat (ChatGPT, Gemini, Claude, Copilot…)
 * so it answers with an "AI drawing" JSON that ProDraw opens and animates (see
 * aiDrawing.ts). The same text is in docs/AI-PROMPT.md for people who want to
 * copy it from GitHub.
 */

/** A tiny example that is a valid AI drawing (checked by the unit tests). */
export const AI_EXAMPLE = {
  prodraw: 'ai-drawing',
  name: 'Red apple',
  width: 1920,
  height: 1080,
  background: '#ffffff',
  lineColor: '#1d1d24',
  lineWidth: 12,
  speed: 1,
  lines: [
    { name: 'apple', d: 'M960 330 C1060 260 1250 300 1250 520 C1250 760 1080 880 960 830 C840 880 670 760 670 520 C670 300 860 260 960 330 Z' },
    { name: 'stem', d: 'M960 330 C955 280 965 240 990 200' },
    { name: 'leaf', d: 'M985 250 C1040 190 1120 200 1150 230 C1100 280 1030 290 985 250 Z' },
    { name: 'shine', d: 'M760 470 C770 420 800 390 840 380' },
  ],
  colours: [
    { name: 'apple', color: '#e53935', d: 'M960 330 C1060 260 1250 300 1250 520 C1250 760 1080 880 960 830 C840 880 670 760 670 520 C670 300 860 260 960 330 Z' },
    { name: 'leaf', color: '#43a047', d: 'M985 250 C1040 190 1120 200 1150 230 C1100 280 1030 290 985 250 Z' },
  ],
};

export interface PromptOptions {
  width?: number;
  height?: number;
}

/** The full prompt for a subject, e.g. "a happy cat". */
export function aiPrompt(subject: string, opts: PromptOptions = {}): string {
  const W = opts.width ?? 1920;
  const H = opts.height ?? 1080;
  const what = subject.trim() || 'a cute cat';
  const mx = Math.round(W * 0.2);
  const my = Math.round(H * 0.1);
  const example = JSON.stringify({ ...AI_EXAMPLE, width: W, height: H }, null, 1)
    .replace(/\n\s+"(d|name|color)"/g, ' "$1"')
    .replace(/\n\s+}/g, ' }');
  return `You are drawing for a kids' "how to draw" video app called ProDraw. The app draws your lines one by one with a hand and a marker pen, then paints each part with a brush, in the order you give.

Draw: ${what}

If I attached a picture, trace that picture: same shapes, same colours.

Answer with ONE JSON object inside ONE \`\`\`json code block. No other text.

THE JSON
{
  "prodraw": "ai-drawing",
  "name": "short name",
  "width": ${W}, "height": ${H},
  "background": "#ffffff",
  "lineColor": "#1d1d24",
  "lineWidth": 12,
  "speed": 1,
  "lines": [ { "name": "head", "d": "M... Z" } ],
  "colours": [ { "name": "head", "color": "#f6b26b", "d": "M... Z" } ]
}

RULES
1. The page is ${W} wide and ${H} high. 0,0 is the top left. Keep the drawing big and in the middle: x from ${mx} to ${W - mx}, y from ${my} to ${H - my}.
2. "d" is SVG path data. Use only absolute commands M, L, C, Q and Z. Whole numbers only. Use C curves so lines are smooth and round, like a cartoon.
3. "lines" are the black outlines in the order a person draws them: the biggest main shape first (head or body), then the parts joined to it (ears, arms, legs, tail), then the small details inside (eyes, nose, mouth, spots). Each line is one pen stroke.
4. A part that is behind another part must not cross it: stop its line where it meets the front part (an open line with no Z).
5. A closed shape ends with Z. An open line (a smile, whiskers, a hair) has no Z.
6. "colours" are the parts to paint, in painting order: parts at the back first, big parts before small parts. A later colour is painted on top of an earlier one.
7. Each colour "d" is a closed shape (ends with Z) that follows the lines around that part. You can copy the "d" of the line. A colour may go a little under the lines, never outside them.
8. Use bright, happy kid colours written as "#rrggbb". Eyes can be black or white with a black dot.
9. Keep it simple and cute, like a kids' drawing book: 8 to 30 lines, 4 to 20 colours. Keep the whole answer short so it is not cut off.
10. Optional: add "seconds": 2 to a line or a colour to set how long it takes. "speed": 2 makes the whole video twice as fast.

EXAMPLE (a red apple):
${example}`;
}

/** Short follow-up messages to send to the AI when the drawing needs a fix. */
export const AI_FIXES = [
  'Make the drawing bigger and in the middle of the page.',
  'Make the lines smoother and rounder, with C curves.',
  'The colours go outside the lines. Make each colour shape follow its lines exactly.',
  'Use fewer, simpler lines, like a drawing for a 5 year old.',
  'Your answer was cut off. Send the whole JSON again, shorter.',
];
