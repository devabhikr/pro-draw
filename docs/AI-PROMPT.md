# Draw with AI (free)

Let a free AI chat draw the picture for you. ProDraw then plays it: the hand draws the lines one by one, then the brush colours each part.

## Easy way (in the app)

1. Tap **New → Draw with AI** (or **Open → Paste AI drawing…**).
2. Type what to draw, for example `a happy cat`.
3. Copying a picture? Tap **Add your picture** too. Then:
   - **Trace it here, no AI** is the most exact: the app traces the picture itself (lines, then colours) and opens the Trace window so you can check it. Or:
   - keep going with the AI. The app reads every colour from your picture, so the colours come out right even when the AI gets them wrong.
4. Tap **Copy prompt**. Open a free AI chat, paste, attach the same picture, and send.
5. In the AI answer, tap **Copy** on the code box.
6. Back in ProDraw, tap **Paste** (or long-press the box → Paste), then **Open drawing**.
7. Press **Play**. Export the video as usual.

What the app fixes in every AI answer:

- Lines of a part that is behind another part are hidden where the front part covers them (no lines across the body).
- Tiny scribbles and lines drawn twice are removed.
- Lines are drawn big part first, then the parts inside it, top to bottom, so step numbers do not jump around.
- The drawing is made big and put in the middle of the page.
- Small JSON mistakes: words around it, ``` marks, extra commas, comments, curly quotes, colour names like "pink", an answer cut off at the end.

With your picture added, the picture is also kept as a hidden **Sketch** layer under the drawing. Turn it on in Layers to compare.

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

- The shapes do not match my picture. Look at the picture again, measure each part on the 0 to 1000 grid, and send the whole JSON again.
- The colours are wrong. Use the real colour of each area in my picture. White areas must be #ffffff.
- There are extra lines. Remove every line that is not in my picture, and skip patterns like fur or web lines.
- Make the hands and feet simple round shapes, with fingers as a few detail lines.
- Make the lines smoother and rounder, with C curves.
- Your answer was cut off. Send the whole JSON again, shorter.

AI chats guess the shapes by eye, so they are never exact. When the shape must match your picture, use **Trace it here, no AI**.

## Change the timing

- `"speed": 2` at the top makes the whole video twice as fast (`0.5` = half speed).
- `"seconds": 3` on a part sets how long its colour takes.
- Colours are painted in the order of `"parts"` (back to front). Lines are drawn big part first. Change the order later with the Steps tool.

## The prompt

The app fills in what to draw, and whether you attached a picture. This is the prompt for `a happy cat` with a picture:

````text
You make drawings for ProDraw, an app that makes kids' "how to draw" videos. The app draws the outline of every part with a pen, then paints every part with a brush.

TRACE THE PICTURE I ATTACHED (a happy cat).
Copy it as exactly as you can: the same pose, the same shapes, the same sizes and places, the same colours. Do not add anything that is not in the picture. Do not draw it your own way.

WORK LIKE THIS (in your head, do not write it):
1. List the parts. A part is one area with one colour: head, body, arms, legs, hands, shoes, eyes, nose, mouth, a logo, a spot.
2. Lay a grid over the picture: x goes from 0 (left edge) to 1000 (right edge). y goes from 0 (top) down, with the same step size as x, so a tall picture goes past y 1000.
3. For each part, find its left, right, top and bottom on the grid. Check the sizes against each other (is the head wider than the body? how long are the legs?).
4. Go round the edge of each part with 4 to 14 points joined by smooth C curves. Small parts need 3 to 6 points.

ANSWER WITH ONE ```json CODE BLOCK AND NOTHING ELSE:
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
3. "color" is the colour of that area in the picture, written "#rrggbb". White areas are "#ffffff": the whites of the eyes, teeth, shines. Use black only for areas that are really black.
4. An eye is two parts: the white (or coloured) eye, then the pupil on top of it.
5. Hands are a round mitten shape, feet a simple shoe shape. Fingers and toes are "details" lines, not many small parts.
6. "details" are a few thin lines inside a part that are not an area of their own: a mouth line, fingers, a fold. Open lines, no Z. At most 3 for each part. Leave "details" out when there are none.
7. Skip patterns and textures: fur, hair strands, web lines, stripes, scales, shading. Paint the area one colour instead.
8. Never draw the same line twice. Never draw a line that is not in the picture.

RULES FOR "d"
- SVG path data with only absolute M, C, L, Q and Z. Whole numbers only.
- Use smooth C curves, like a cartoon. Use L only for really straight edges.

SIZE: 6 to 30 parts. Keep the whole answer short (under 12000 characters) so it is not cut off.

EXAMPLE (a red apple, parts back to front):
{
 "prodraw": "ai-drawing", "name": "Red apple",
 "width": 1000,
 "height": 1000,
 "parts": [
  { "name": "leaf", "color": "#43a047", "d": "M520 210 C580 130 690 130 740 170 C680 240 590 260 520 210 Z", "details": ["M530 205 C600 185 660 175 720 172"] },
  { "name": "stem", "color": "#8d6e63", "d": "M490 250 C485 190 500 140 530 100 L552 116 C528 150 516 195 520 250 Z" },
  { "name": "apple", "color": "#e53935", "d": "M500 250 C600 170 830 200 830 470 C830 760 650 900 500 840 C350 900 170 760 170 470 C170 200 400 170 500 250 Z", "details": ["M500 250 C490 300 495 330 505 350"] },
  { "name": "shine", "color": "#ffffff", "d": "M270 420 C280 340 330 300 380 290 C350 340 320 390 300 450 C290 470 265 460 270 420 Z" }
 ]
}
````

## The format (for people who write it by hand)

| Field | Meaning |
| --- | --- |
| `prodraw` | Always `"ai-drawing"`. |
| `name`, `background` | Picture name and page colour. |
| `width`, `height` | The AI's grid. The drawing is always fitted to your page. |
| `lineColor` | Colour of all lines. |
| `speed` | 1 = normal. |
| `parts[]` | `{ name, color, d, details?, outline?, finish?, seconds? }`, back to front. `d` is a closed shape. `details` are open lines inside the part. `"outline": false` paints the part with no line round it. `"color": "none"` gives a line with no paint. `finish` can be `crayon`, `paper`, `watercolor`, `chalk`, `canvas` or `glitter`. |

`d` is SVG path data. Instead of `d` you can also give `circle: [cx, cy, r]`, `ellipse: [cx, cy, rx, ry]`, `rect: [x, y, w, h]` or `points: [[x, y], …]`.

The older form with `"lines"` (drawn in that order, on a page of `width` × `height`) and `"colours"` (painted in that order) still opens.

The file opens as two layers, **Steps – lines** and **Steps – colours**, like the Steps tool makes, so you can edit it there afterwards.
