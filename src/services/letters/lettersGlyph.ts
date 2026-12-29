/** The lines of a letter on the 0–1000 grid: the app's own ones, else found from the font. */
import { boxOfLines, fitter, strokesOf, type Box } from '@/engine/letters/glyph';
import { FONT } from '@/engine/letters/art';
import { PICTURES } from '@/engine/letters/video';
import { loadLetterFonts } from './lettersFonts';

const GRID_BOX: Box = [150, 100, 850, 900];
const SIZE = 420;

const known = new Map<string, Promise<string[]>>();

async function find(letter: string): Promise<string[]> {
  const ready = PICTURES.find((p) => p.letter === letter && p.glyph && !p.id.startsWith('own-'));
  let lines = ready?.glyph;
  if (!lines) {
    await loadLetterFonts();
    const canvas = document.createElement('canvas');
    const c = canvas.getContext('2d', { willReadFrequently: true })!;
    const font = `800 ${SIZE}px ${FONT}`;
    c.font = font;
    canvas.width = Math.ceil(c.measureText(letter).width) + SIZE;
    canvas.height = SIZE * 2;
    c.font = font;
    c.fillText(letter, SIZE / 2, SIZE * 1.25);
    const { data } = c.getImageData(0, 0, canvas.width, canvas.height);
    const mask = Uint8Array.from({ length: canvas.width * canvas.height }, (_, i) => (data[i * 4 + 3] > 127 ? 1 : 0));
    lines = strokesOf(mask, canvas.width, canvas.height, SIZE * 0.14, /[ऀ-ॿ]/.test(letter));
  }
  return lines.length ? lines.map(fitter(boxOfLines(lines), GRID_BOX).line) : [];
}

export function letterLines(letter: string): Promise<string[]> {
  const key = letter.trim();
  if (!key) return Promise.resolve([]);
  let p = known.get(key);
  if (!p) known.set(key, (p = find(key)));
  return p;
}
