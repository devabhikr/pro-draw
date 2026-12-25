/**
 * The pen or the brush as a little person with a face: it pops up at the bottom of
 * the page, tip up, and talks to the picture (when: see story/friend.ts).
 */
import type { ProjectDocument } from '@/types/document';
import { friendAt, friendSpot, POP_DOWN, POP_UP, type FriendTurn } from '../story/friend';
import { blink, type Face } from '../story/talk';
import { talkEye, talkMouth } from './stickers';
import { themeOf } from './theme';

const INK = '#2a1a16';
const n2 = (v: number) => v.toFixed(2);
const line = `stroke="${INK}" stroke-width="7" stroke-linejoin="round" stroke-linecap="round"`;
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** Dark paint would hide the face. */
const light = (c: string) => ([1, 3, 5].reduce((s, i) => s + parseInt(c.slice(i, i + 2), 16), 0) < 210 ? '#8a8a9a' : c);

/** A stick with a pointed top, 110 wide and 400 high, standing on 0,0. */
const PENCIL_MAN = (body: string, shine: string, wood: string, tip: string) =>
  `<path d="M-55 130 V-280 L-13 -372 Q0 -396 13 -372 L55 -280 V130 Z" fill="${wood}" ${line}/>` +
  `<path d="M-20 -357 L-13 -372 Q0 -396 13 -372 L20 -357 Q0 -346 -20 -357 Z" fill="${tip}" ${line}/>` +
  `<path d="M-55 130 V-280 Q-37 -254 -18 -278 Q0 -254 18 -278 Q37 -254 55 -280 V130 Z" fill="${body}" ${line}/>` +
  `<path d="M-38 34 V-238" fill="none" stroke="${shine}" stroke-width="12" stroke-linecap="round"/>`;

/** The brush: its bristles are its hair, in the colour it paints with. */
const BRUSH_MAN = (paint: string) =>
  `<path d="M-46 -262 C-78 -330 -34 -362 6 -420 C18 -372 82 -330 46 -262 Z" fill="${paint}" ${line}/>` +
  `<path d="M-14 -292 C-22 -322 -4 -340 4 -362 M20 -290 C24 -306 22 -320 18 -334" fill="none" stroke="#ffffff" stroke-opacity="0.55" stroke-width="7" stroke-linecap="round"/>` +
  `<path d="M-52 130 V-226 H52 V130 Z" fill="#e0a45c" ${line}/><path d="M-36 34 V-196" fill="none" stroke="#f3c98e" stroke-width="12" stroke-linecap="round"/>` +
  `<rect x="-56" y="-272" width="112" height="46" rx="8" fill="#d3d7e0" ${line}/><path d="M-38 -258 H20" stroke="#ffffff" stroke-width="8" stroke-linecap="round"/>`;

const arm = (side: 1 | -1, lift: number) => {
  const x = side * 112;
  const y = -70 - lift * 95;
  return `<path d="M${side * 54} -72 Q${side * 96} ${n2(-52 - lift * 10)} ${x} ${n2(y)}" fill="none" stroke="${INK}" stroke-width="11" stroke-linecap="round"/><circle cx="${x}" cy="${n2(y)}" r="15" fill="#ffffff" stroke="${INK}" stroke-width="7"/>`;
};

function bodyOf(doc: ProjectDocument, turn: FriendTurn): string {
  if (turn.who === 'pen') return PENCIL_MAN('#ffb627', '#ffe08a', '#f2c79a', '#2b2b2b');
  const paint = turn.colour ?? '#efe6d6';
  // Crayons, pencils and markers are their colour all over.
  if (['crayon', 'pencil', 'marker'].includes(themeOf(doc).brush)) return PENCIL_MAN(light(paint), 'rgba(255,255,255,0.5)', themeOf(doc).brush === 'pencil' ? '#f2c79a' : light(paint), paint);
  return BRUSH_MAN(paint);
}

/** The pen or brush while it talks; empty when it does not. */
export function friendMarkup(doc: ProjectDocument, t: number): string {
  const turn = friendAt(doc, t);
  if (!turn) return '';
  const { x, y, size, side } = friendSpot(doc, turn);
  const up = clamp01((t - turn.from) / POP_UP);
  // Springs up a little too high, then settles.
  const rise = Math.min(1 - (1 - up) ** 3 + 0.16 * Math.sin(up * Math.PI), turn.until === Infinity ? 2 : clamp01((turn.until - t) / POP_DOWN) * 1.2);
  const k = t - turn.start;
  const talks = k >= 0 && k < Math.min(turn.said, turn.end - turn.start);
  const env = turn.env;
  const mouth = !talks ? 0 : env ? clamp01((env[Math.floor(k * 20)] ?? 0) * (1 - ((k * 20) % 1)) + (env[Math.floor(k * 20) + 1] ?? 0) * ((k * 20) % 1)) : 0.2 + 0.7 * Math.abs(Math.sin(k * 9.5));
  const show = turn.as === 'show';
  const sorry = turn.as === 'sorry';
  const w = (per: number) => Math.sin(t * per * Math.PI * 2);
  const face: Face = {
    feel: sorry ? 'scared' : 'happy',
    open: blink(t + 1.3),
    wide: sorry ? 1.05 : 1,
    pupil: sorry ? 0.8 : 1.1,
    arc: show && t % 2 > 1 ? 1 : 0,
    // It looks at the picture; when it says hello, at the kids.
    look: turn.as === 'hello' ? { x: 0, y: 0 } : { x: -side * 0.6, y: -0.35 },
    mouth: show ? 0.55 : mouth,
  };
  const hop = show ? Math.abs(w(0.9)) * 45 : talks ? Math.abs(w(1.1)) * 14 : 0;
  const tilt = show ? w(0.9) * 9 : (turn.as === 'hello' ? 0 : -side * 7) + (talks ? w(sorry ? 1.6 : 0.8) * (sorry ? 5 : 4) : 0);
  const wave = show || turn.as === 'hello' ? 0.75 + 0.25 * w(1.8) : talks ? 0.45 + 0.35 * w(1.1) : 0.1;
  const eyes = [-1, 1].map((s) => `<g transform="translate(${s * 27} -188) scale(0.8)">${talkEye(s, face)}</g>`).join('');
  return (
    // The editor shows what is outside the page too: its lower end must not stick out.
    `<clipPath id="pen-page"><rect width="${doc.canvas.width}" height="${doc.canvas.height}"/></clipPath><g clip-path="url(#pen-page)">` +
    `<g data-pen-talk="${turn.who}" pointer-events="none" transform="translate(${n2(x)} ${n2(y + (1 - rise) * 440 * size - hop * size)}) scale(${size.toFixed(4)}) rotate(${n2(tilt)})">` +
    `${arm(1, side > 0 && !show ? wave * 0.3 : wave)}${arm(-1, wave)}${bodyOf(doc, turn)}${eyes}<g transform="translate(0 -122) scale(0.95)">${talkMouth(face, t)}</g></g></g>`
  );
}
