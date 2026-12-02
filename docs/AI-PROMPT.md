# Draw with AI (free)

Let a free AI chat draw the picture for you. ProDraw then plays it: the hand draws the lines one by one, then the brush colours each part.

## Easy way (in the app)

1. Tap **New → Draw with AI** (or **Open → Paste AI drawing…**).
2. Type what to draw, for example `a happy cat`. Tap **Copy prompt**.
3. Open a free AI chat, paste, and send. To copy your own picture, attach the picture too.
4. In the AI answer, tap **Copy** on the code box.
5. Back in ProDraw, tap **Paste** (or long-press the box → Paste), then **Open drawing**.
6. Press **Play**. Export the video as usual.

Small AI mistakes are fixed for you (words around the JSON, ``` marks, extra commas, comments, curly quotes, colour names like "pink", a picture off the page or too small, an answer cut off at the end). A message tells you what was fixed.

## Which free AI works

All of these have a free plan with a daily limit:

| AI | Good for |
| --- | --- |
| **Claude** (claude.ai) | Very good at clean SVG shapes. Best first try. |
| **Gemini** (gemini.google.com) | Good, and good at tracing a picture you attach. |
| **ChatGPT** (chatgpt.com) | Good. Free plan may switch to a smaller model after a few messages. |
| **Microsoft Copilot**, **DeepSeek** | Work too, but drawings are often simpler. |

If one AI's drawing looks bad, paste the same prompt into another one. Pick the best.

## If the drawing looks wrong, send the AI one of these

- Make the drawing bigger and in the middle of the page.
- Make the lines smoother and rounder, with C curves.
- The colours go outside the lines. Make each colour shape follow its lines exactly.
- Use fewer, simpler lines, like a drawing for a 5 year old.
- Your answer was cut off. Send the whole JSON again, shorter.

## Change the timing

- `"speed": 2` at the top makes the whole video twice as fast (`0.5` = half speed).
- `"seconds": 3` on one line or colour sets how long that one takes.
- The order of `"lines"` is the drawing order. The order of `"colours"` is the colouring order. Move items up or down to change it.

## The prompt

The app fills in what to draw and your page size. This is the same prompt for `a happy cat` on a 1920×1080 page:

````text
You are drawing for a kids' "how to draw" video app called ProDraw. The app draws your lines one by one with a hand and a marker pen, then paints each part with a brush, in the order you give.

Draw: a happy cat

If I attached a picture, trace that picture: same shapes, same colours.

Answer with ONE JSON object inside ONE ```json code block. No other text.

THE JSON
{
  "prodraw": "ai-drawing",
  "name": "short name",
  "width": 1920, "height": 1080,
  "background": "#ffffff",
  "lineColor": "#1d1d24",
  "lineWidth": 12,
  "speed": 1,
  "lines": [ { "name": "head", "d": "M... Z" } ],
  "colours": [ { "name": "head", "color": "#f6b26b", "d": "M... Z" } ]
}

RULES
1. The page is 1920 wide and 1080 high. 0,0 is the top left. Keep the drawing big and in the middle: x from 384 to 1536, y from 108 to 972.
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
{
 "prodraw": "ai-drawing", "name": "Red apple",
 "width": 1920,
 "height": 1080,
 "background": "#ffffff",
 "lineColor": "#1d1d24",
 "lineWidth": 12,
 "speed": 1,
 "lines": [
  { "name": "apple", "d": "M960 330 C1060 260 1250 300 1250 520 C1250 760 1080 880 960 830 C840 880 670 760 670 520 C670 300 860 260 960 330 Z" },
  { "name": "stem", "d": "M960 330 C955 280 965 240 990 200" },
  { "name": "leaf", "d": "M985 250 C1040 190 1120 200 1150 230 C1100 280 1030 290 985 250 Z" },
  { "name": "shine", "d": "M760 470 C770 420 800 390 840 380" }
 ],
 "colours": [
  { "name": "apple", "color": "#e53935", "d": "M960 330 C1060 260 1250 300 1250 520 C1250 760 1080 880 960 830 C840 880 670 760 670 520 C670 300 860 260 960 330 Z" },
  { "name": "leaf", "color": "#43a047", "d": "M985 250 C1040 190 1120 200 1150 230 C1100 280 1030 290 985 250 Z" }
 ]
}
````

## The format (for people who write it by hand)

| Field | Meaning |
| --- | --- |
| `prodraw` | Always `"ai-drawing"`. |
| `name`, `width`, `height`, `background` | Picture name, page size in px, page colour. |
| `lineColor`, `lineWidth` | Colour and thickness of all lines. |
| `speed` | 1 = normal. |
| `lines[]` | `{ name, d, width?, color?, seconds? }`, drawn in this order. |
| `colours[]` | `{ name, color, d, finish?, seconds? }`, painted in this order. `finish` can be `crayon`, `paper`, `watercolor`, `chalk`, `canvas` or `glitter`. |

`d` is SVG path data. Instead of `d` you can also give `circle: [cx, cy, r]`, `ellipse: [cx, cy, rx, ry]`, `rect: [x, y, w, h]` or `points: [[x, y], …]` (with `closed: true`).

A `d` with several `M` parts makes one line per part (each is its own pen stroke). In a colour, the extra parts are holes.

The file opens as two layers, **Steps – lines** and **Steps – colours**, like the Steps tool makes, so you can edit it there afterwards.
