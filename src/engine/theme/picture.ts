/**
 * "Guess the picture" video: while the lines are drawn a small banner asks
 * "What am I drawing?". When about 60% of the lines are drawn, the drawing
 * stops: "Can you guess?" with a count down, then the answer pops up
 * ("It's a house!") with a ta-da. Then the drawing goes on.
 * Everything is worked out from the time, so play, scrub and video export match.
 */
import type { ProjectDocument } from '@/types/document';
import { themeOf } from './theme';

/** Seconds the answer shows. */
export const REVEAL_LEN = 2.6;
/** Part of the lines drawn before the pause. */
export const PAUSE_AT = 0.6;

export const guessPictureOn = (doc: Pick<ProjectDocument, 'theme'>) => !!doc.theme?.guessPicture;
/** Seconds to think (same setting as the colour game, default 3). */
export const pictureWait = (doc: Pick<ProjectDocument, 'theme'>) => Math.max(1, Math.min(10, Math.round(themeOf(doc as ProjectDocument).guessWait ?? 3)));
export const picturePauseLen = (doc: Pick<ProjectDocument, 'theme'>) => pictureWait(doc) + REVEAL_LEN;

/** The answer: the name typed in the theme panel, else the project name (when it is a real name). */
export function pictureAnswer(doc: Pick<ProjectDocument, 'theme' | 'name'>): string {
  const typed = doc.theme?.pictureName?.trim();
  if (typed) return typed;
  const n = doc.name.trim();
  return !n || /^(untitled|my picture|picture|drawing|image|img|photo|new)\b/i.test(n) || /\d{3,}|[_.]/.test(n) ? '' : n;
}

const n1 = (v: number) => v.toFixed(1);
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const FONT = `font-family="'Comic Sans MS','Chalkboard SE','Baloo 2','Trebuchet MS',sans-serif" font-weight="900"`;
const popScale = (k: number, len = 0.3) => (k <= 0 ? 0 : k < len ? Math.sin((k / len) * Math.PI * 0.75) * 1.25 : 1);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function text(x: number, y: number, s: string, size: number, fill: string, scale: number, rot = 0): string {
  if (scale <= 0) return '';
  return `<g transform="translate(${n1(x)} ${n1(y)}) rotate(${rot.toFixed(1)}) scale(${scale.toFixed(3)})"><text text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(size)}" fill="${fill}" stroke="#ffffff" stroke-width="${n1(size * 0.14)}" stroke-linejoin="round" paint-order="stroke">${esc(s)}</text></g>`;
}

/** English article for "It's a …!". */
function withArticle(n: string): string {
  return /^(a|an|the|my)\s/i.test(n) || /s$/i.test(n) ? n : `${/^[aeiou]/i.test(n) ? 'an' : 'a'} ${n}`;
}

/**
 * The game on top of the picture at time t.
 * `drawFrom`: when the first line starts; `at`: when the drawing stops to ask.
 */
export function pictureGameMarkup(doc: ProjectDocument, drawFrom: number, at: number, t: number): string {
  const { width: W, height: H } = doc.canvas;
  const u = Math.min(W, H);
  const lang = doc.story?.lang ?? 'en';
  const wait = pictureWait(doc);
  const end = at + wait + REVEAL_LEN;
  if (t < drawFrom || t > end) return '';
  let s = '';
  if (t < at) {
    // Small banner while drawing.
    const k = t - drawFrom;
    const q = lang === 'hi' ? 'मैं क्या बना रहा हूँ?' : 'What am I drawing?';
    s += text(W / 2, u * 0.07, q, u * 0.05, '#6a4c93', popScale(k) * (1 - clamp01((t - at + 0.25) / 0.25)), Math.sin(k * 2) * 2);
  } else if (t < at + wait) {
    // "Can you guess?" and a big count down.
    const k = t - at;
    const q = lang === 'hi' ? 'बताओ, यह क्या है?' : 'Can you guess?';
    s += text(W / 2, u * 0.09, q, u * 0.085, '#6a4c93', popScale(k), Math.sin(k * 4) * 3);
    const left = Math.ceil(wait - k);
    const kk = k - (wait - left);
    s += `<g transform="translate(${n1(W / 2 + u * 0.48)} ${n1(u * 0.09)}) scale(${popScale(kk, 0.22).toFixed(3)})"><circle r="${n1(u * 0.075)}" fill="#ff924c" stroke="#ffffff" stroke-width="${n1(u * 0.012)}"/><text text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(u * 0.09)}" fill="#ffffff">${left}</text></g>`;
  } else {
    // The answer pops up.
    const k = t - at - wait;
    const name = pictureAnswer(doc);
    const say = name ? (lang === 'hi' ? `यह ${name} है!` : `It's ${withArticle(name)}!`) : lang === 'hi' ? 'क्या तुमने सही बताया?' : 'Did you guess it?';
    const out = 1 - clamp01((k - REVEAL_LEN + 0.3) / 0.3);
    const size = Math.min(u * 0.12, (W * 0.85) / Math.max(5, say.length * 0.55));
    s += text(W / 2, u * 0.12, say, size, '#ff595e', popScale(k, 0.35) * out, Math.sin(k * 5) * 3);
    // A ring of stars bursting out of the text.
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const d = u * (0.1 + 0.25 * clamp01(k / 0.8));
      const r = u * 0.022 * Math.sin(Math.PI * clamp01(k / 1.2));
      if (r <= 0) continue;
      const x = W / 2 + Math.cos(a) * d * 2.2;
      const y = u * 0.12 + Math.sin(a) * d;
      s += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(r)}" fill="${['#ffca3a', '#8ac926', '#1982c4', '#ff595e', '#6a4c93'][i % 5]}"/>`;
    }
  }
  return `<g class="picture-game" pointer-events="none">${s}</g>`;
}
