import type { VideoTheme } from '@/types/document';
import { colourBoxFor, inkColour, themeBackMarkup, themeFrontMarkup } from '@/engine/theme/theme';
import { brushMarkup } from '@/engine/animation/drawAnim';

const TW = 320;
const TH = 180;
const SAMPLE = ['#ff595e', '#ffca3a', '#8ac926', '#1982c4'];

/** A small picture of a theme: board, a sample drawing, the colour box and the frame. */
export function themeThumb(theme: VideoTheme, opts: { box?: boolean; tool?: VideoTheme['brush'] } = {}): string {
  const mini = { theme, canvas: { width: TW, height: TH, background: '#ffffff', transparent: false } };
  const ink = inkColour(mini, '#1d1d24');
  const sample = `<circle cx="${TW / 2}" cy="${TH * 0.42}" r="${TH * 0.2}" fill="#ffca3a" stroke="${ink}" stroke-width="3"/><path d="M${TW / 2 - 14} ${TH * 0.38}h1M${TW / 2 + 14} ${TH * 0.38}h1" stroke="${ink}" stroke-width="7" stroke-linecap="round"/><path d="M${TW / 2 - 16} ${TH * 0.47} Q${TW / 2} ${TH * 0.57} ${TW / 2 + 16} ${TH * 0.47}" fill="none" stroke="${ink}" stroke-width="3" stroke-linecap="round"/>`;
  const box = opts.box ? colourBoxFor(mini, SAMPLE).markup(SAMPLE[1]) : '';
  const tool = opts.tool ? brushMarkup({ hand: false }, { x: TW * 0.56, y: TH * 0.52 }, 110, '#ff595e', undefined, opts.tool) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${TW} ${TH}"><rect width="${TW}" height="${TH}" fill="${theme.board === 'none' ? '#ffffff' : 'none'}"/>${themeBackMarkup(mini)}${sample}${themeFrontMarkup(mini)}${box}${tool}</svg>`;
}
