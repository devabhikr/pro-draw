/**
 * "Guess the colour" video game: before a new colour, the shape glows and a big
 * "?" asks the child. A count down gives time to think. Then the tool picks a
 * wrong colour first ("Oops!", red cross, buzz), then the right one ("Great!",
 * green tick, happy chime) and colours the shape.
 * Everything is worked out from the time, so play, scrub and video export match.
 */
import type { ProjectDocument, Vec2 } from '@/types/document';
import { themeOf } from './theme';

/** Seconds for the wrong try: go to the wrong colour, dip, shake "no". */
export const WRONG_LEN = 1.7;
/** In the wrong try (fraction): reach the colour, dip, the cross shows. */
export const WRONG_REACH = 0.38;
export const WRONG_DIP = 0.52;

export const guessOn = (doc: Pick<ProjectDocument, 'theme'>) => !!doc.theme?.guess;
/** Only the shapes ticked by hand ask "what colour?" (not every new colour). */
export const guessPicked = (doc: Pick<ProjectDocument, 'theme'>) => doc.theme?.guessPick === 'picked';
/** The voice says "What colour is this?", "Oops!" and "Great job!" (on unless turned off). */
export const guessVoiceOn = (doc: Pick<ProjectDocument, 'theme'>) => guessOn(doc) && doc.theme?.guessVoice !== false;

/** Words on screen for the wrong and right picks. */
export const guessWords = (lang: 'en' | 'hi') => (lang === 'hi' ? { wrong: 'अरे!', right: 'शाबाश!' } : { wrong: 'Oops!', right: 'Great!' });

/** Voice clips of the game, in English or Hindi. Praise takes turns so it does not get boring. */
export function guessClips(lang: 'en' | 'hi') {
  const L = (name: string, length: { en: number; hi: number }) => ({ src: `sounds/voice/${lang}/${name}.mp3`, length: length[lang] });
  return {
    ask: L('what-colour', { en: 1.27, hi: 1.7 }),
    wrong: L('oops', { en: 0.67, hi: 0.82 }),
    praise: [L('great-job', { en: 0.91, hi: 1.37 }), L('super', { en: 0.72, hi: 0.89 }), L('well-done', { en: 0.79, hi: 1.03 }), L('wow', { en: 0.62, hi: 0.84 })],
  };
}
/** Seconds to think (the count down). */
export const guessWait = (doc: Pick<ProjectDocument, 'theme'>) => Math.max(1, Math.min(10, Math.round(themeOf(doc as ProjectDocument).guessWait ?? 3)));
/** Extra time a guessed colour takes before the normal pick. */
export const guessLen = (doc: Pick<ProjectDocument, 'theme'>) => guessWait(doc) + WRONG_LEN;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const n1 = (v: number) => v.toFixed(1);
const FONT = `font-family="'Comic Sans MS','Chalkboard SE','Baloo 2','Trebuchet MS',sans-serif" font-weight="900"`;

/** A quick pop in: 0 → a bit big → 1. */
const popScale = (k: number, len = 0.28) => (k <= 0 ? 0 : k < len ? Math.sin((k / len) * Math.PI * 0.75) * 1.25 : 1);

/** Text with a white border, centred at p. */
function label(p: Vec2, text: string, size: number, fill: string, scale: number, rot = 0): string {
  if (scale <= 0) return '';
  return `<g transform="translate(${n1(p.x)} ${n1(p.y)}) rotate(${rot.toFixed(1)}) scale(${scale.toFixed(3)})"><text text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(size)}" fill="${fill}" stroke="#ffffff" stroke-width="${n1(size * 0.14)}" stroke-linejoin="round" paint-order="stroke">${text}</text></g>`;
}

/** The big "?" over the shape and the count down beside it. `k`: seconds since the question. */
export function askMarkup(p: Vec2, u: number, k: number, wait: number, hideAt: number): string {
  if (k < 0 || k >= hideAt) return '';
  const out = (1 - clamp01((k - (hideAt - 0.25)) / 0.25)) * popScale(k);
  const bob = Math.sin(k * 5) * u * 0.08;
  const r = u * 0.8;
  let s = `<g transform="translate(${n1(p.x)} ${n1(p.y + bob)}) scale(${out.toFixed(3)})">`;
  s += `<circle r="${n1(r)}" fill="#ffffff" stroke="#6a4c93" stroke-width="${n1(u * 0.07)}"/>`;
  s += `<text text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(r * 1.5)}" fill="#6a4c93" transform="rotate(${(Math.sin(k * 3) * 8).toFixed(1)})">?</text>`;
  // Count down 3, 2, 1: each number pops in.
  if (k < wait) {
    const left = Math.ceil(wait - k);
    const kk = k - (wait - left);
    const cs = popScale(kk, 0.22);
    s += `<g transform="translate(${n1(r * 1.05)} ${n1(-r * 0.8)}) scale(${cs.toFixed(3)})"><circle r="${n1(r * 0.45)}" fill="#ff924c" stroke="#ffffff" stroke-width="${n1(u * 0.05)}"/><text text-anchor="middle" dominant-baseline="central" ${FONT} font-size="${n1(r * 0.6)}" fill="#ffffff">${left}</text></g>`;
  }
  return s + '</g>';
}

/** Red cross and "Oops!" over the wrong colour. `k`: seconds since the dip. */
export function wrongMarkup(p: Vec2, u: number, k: number, until: number, word = 'Oops!'): string {
  if (k < 0 || k > until) return '';
  const sc = popScale(k) * (1 - clamp01((k - until + 0.2) / 0.2));
  const shake = Math.sin(k * 40) * Math.exp(-k * 4) * 12;
  const r = u * 0.5;
  const cross = `<g transform="translate(${n1(p.x)} ${n1(p.y)}) rotate(${shake.toFixed(1)}) scale(${sc.toFixed(3)})"><circle r="${n1(r)}" fill="#ff3b3b" stroke="#ffffff" stroke-width="${n1(u * 0.06)}"/><path d="M${n1(-r * 0.45)} ${n1(-r * 0.45)}L${n1(r * 0.45)} ${n1(r * 0.45)}M${n1(r * 0.45)} ${n1(-r * 0.45)}L${n1(-r * 0.45)} ${n1(r * 0.45)}" stroke="#ffffff" stroke-width="${n1(r * 0.28)}" stroke-linecap="round"/></g>`;
  return cross + label({ x: p.x, y: p.y - r * 2.7 }, word, u * 0.75, '#ff3b3b', sc, shake * 0.5);
}

/** Green tick and "Yes!" over the right colour. `k`: seconds since the dip. */
export function rightMarkup(p: Vec2, u: number, k: number, until: number, word = 'Great!'): string {
  if (k < 0 || k > until) return '';
  const sc = popScale(k) * (1 - clamp01((k - until + 0.25) / 0.25));
  const r = u * 0.5;
  const tick = `<g transform="translate(${n1(p.x)} ${n1(p.y)}) scale(${sc.toFixed(3)})"><circle r="${n1(r)}" fill="#34c759" stroke="#ffffff" stroke-width="${n1(u * 0.06)}"/><path d="M${n1(-r * 0.45)} ${n1(r * 0.02)}L${n1(-r * 0.1)} ${n1(r * 0.38)}L${n1(r * 0.5)} ${n1(-r * 0.35)}" fill="none" stroke="#ffffff" stroke-width="${n1(r * 0.26)}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  return tick + label({ x: p.x, y: p.y - r * 2.7 }, word, u * 0.75, '#2fa84f', sc, Math.sin(k * 6) * 4);
}

/** Glow around the shape being asked about (its outline paths, each with its own stroke width). */
export function glowMarkup(paths: string, k: number): string {
  const pulse = 0.55 + 0.35 * Math.sin(k * 6);
  return `<g fill="none" stroke="#ffb703" stroke-linejoin="round" stroke-linecap="round" opacity="${pulse.toFixed(3)}" pointer-events="none">${paths}</g>`;
}
