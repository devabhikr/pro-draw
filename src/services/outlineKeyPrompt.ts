/** Prompt for an AI picture maker: every part gets its own bright outline colour, in drawing order. */
import { OUTLINE_KEYS } from '@/engine/trace/outlineKey';

export function outlineKeyPrompt(subject: string): string {
  const what = subject.trim() || 'a happy cat';
  const keys = OUTLINE_KEYS.map((k, i) => `part ${i + 1} = ${k.name.toLowerCase()} ${k.hex.toUpperCase()}`).join(', ');
  return `Make a picture of ${what}: a simple, cute cartoon for a kids' drawing and colouring video.

Rules for the picture:
- Plain white background. Nothing else in the background.
- Flat colours only: no shading, no shadows, no texture, no gradients, no text.
- Every part has a thick, clean, solid outline, the same thickness everywhere.
- Each part's outline has its own bright colour. The colour says the order a person would draw the parts in (the biggest part first): ${keys}.
- All the outline of one part is the same colour. Use at most 8 parts.
- Small details (eyes, mouth, nose, small lines inside a part) are black.
- The colours INSIDE the parts must be soft, light (pastel) colours. Never use bright red, orange, yellow, green, sky blue, blue, purple or pink inside a part: those bright colours are only for outlines.
- No dashed lines, no sketchy or double lines.

Under the picture, list the parts: number, outline colour, and what the part is.`;
}
