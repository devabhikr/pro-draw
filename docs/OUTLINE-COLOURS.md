# Trace by outline colours

A separate button (next to **Trace image**, and in **New → Trace AI picture by outline colours**). The normal Trace is not changed.

Idea: make the picture with an AI picture maker so that every part has its own bright outline colour. The colour tells ProDraw which part a line belongs to and the order to draw and colour the parts:

1 red → 2 orange → 3 yellow → 4 green → 5 sky blue → 6 blue → 7 purple → 8 pink → black details last.

## Steps

1. Open the button, type what to draw, tap **Copy prompt**.
2. Paste the prompt into a free AI picture maker (ChatGPT, Gemini, Copilot…). Save the picture.
3. Tap **Pick the AI picture**. Check the parts list and the preview (lines are shown in their part colour).
4. Tap **Create**. You get the usual Lines + Colours layers. In the video all lines are black; they draw part by part, then the colours fill part by part, in the same order.

## Rules the picture must follow (the prompt asks for them)

- White background, flat colours, no shading.
- Thick solid outlines, one bright colour per part.
- Soft (pastel) colours inside the parts. A big bright area is treated as a colour, not an outline, but pastel is safest.
- Small details (eyes, mouth) in black.

## How it works

`src/engine/trace/outlineKey.ts`: every pixel gets a key (bright outline colour, black, or none). Lines are traced one key at a time (so a part's line never joins the next part's line). Colour areas come from the normal Cartoon trace on a copy with all outlines black; same-colour areas are not joined across a coloured outline. Each colour area gets the key of the outline around it.

Later idea: dash patterns instead of colours.
