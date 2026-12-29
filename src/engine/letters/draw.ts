/** Draws any moment of a letter video on a canvas. */
import { at, lerp, lineOf, type Pt } from './path';
import { BLUE, INK, PAGE_W, PAPER, RAINBOW, FONT, back, burst, confetti, ease, eye, heading, mix, mouth, paper, pen, sheet, since, strokePart, tool, trace, type Ctx } from './art';
import { SHAPE_ROW } from './pictures/shapes';
import { gridRows, isWhite, pageAt, SLIDE, type Film, type LastPage, type PartTimes, type PicturePage, type Stroke } from './film';
import { wordAfter } from './own';
import type { LetterPicture, PicturePart, VideoItem } from './types';
import { colourOf, isHindi, pictureOf, stepsOf } from './video';

/** How the picture looks right now. */
interface Mood {
  /** How wide the mouth is, 0..1. */
  talk: number;
  /** 0 = still, 1 = dancing. */
  dance: number;
  happy: boolean;
  look: Pt;
}

const partLine = (pic: LetterPicture, p: PicturePart) => p.d ?? pic.glyph![p.glyph!];

function turn(c: Ctx, [x, y]: [number, number, number], angle: number) {
  c.translate(x, y);
  c.rotate(angle);
  c.translate(-x, -y);
}

/** Soft light from the top left. */
function shade(c: Ctx, d: string, strength: number) {
  if (strength <= 0) return;
  const { box, path } = lineOf(d);
  const [x0, y0, x1, y1] = box;
  const r = Math.max(x1 - x0, y1 - y0);
  c.save();
  c.globalAlpha *= strength;
  c.clip(path());
  const g = c.createRadialGradient(x0 + (x1 - x0) * 0.32, y0 + (y1 - y0) * 0.25, r * 0.05, (x0 + x1) / 2, (y0 + y1) / 2, r * 0.75);
  g.addColorStop(0, 'rgba(255,255,255,.42)');
  g.addColorStop(0.45, 'rgba(255,255,255,0)');
  g.addColorStop(1, 'rgba(110,30,20,.26)');
  c.fillStyle = g;
  c.fillRect(x0, y0, x1 - x0, y1 - y0);
  c.restore();
}

/** Brush strokes from side to side, kept inside the shape. */
function sweep(c: Ctx, d: string, times: PartTimes, k: number, colour: string) {
  if (k <= 0) return;
  const path = lineOf(d).path();
  c.fillStyle = colour;
  if (k >= 1) return c.fill(path);
  c.save();
  c.clip(path);
  pen(c, times.width!, colour);
  strokePart(c, times.sweep!, k);
  c.restore();
}

function flyingLine(c: Ctx, page: PicturePage, part: number, k: number) {
  const { pic } = page;
  const p = pic.parts[part];
  const shapes = pic.kind === 'shapes';
  const source = lineOf(shapes ? SHAPE_ROW[p.from!].d : pic.glyph![p.from!]).pts;
  const target = lineOf(p.d!).pts;
  const colour = shapes ? SHAPE_ROW[p.from!].colour : RAINBOW[p.from! % RAINBOW.length];
  const lift = Math.sin(k * Math.PI) * -46;
  const pts: Pt[] = [];
  for (let i = 0; i <= 150; i++) {
    const a = at(source, i / 150);
    const z = at(target, i / 150);
    // The row of shapes does not move with the picture.
    const top = shapes ? a[1] - pic.dy : a[1];
    const left = shapes ? a[0] - (pic.dx ?? 0) : a[0];
    pts.push([lerp(left, z[0], k), lerp(top, z[1], k) + lift]);
  }
  trace(c, pts, shapes);
  if (shapes) {
    c.globalAlpha = 0.3;
    c.fillStyle = colour;
    c.fill();
    c.globalAlpha = 1;
  }
  pen(c, lerp(26, p.lw ?? 13, k), mix(colour, INK, k ** 3));
  c.stroke();
}

function drawPart(c: Ctx, page: PicturePage, i: number, t: number, mood: Mood) {
  const { pic, item } = page;
  const p = pic.parts[i];
  const times = page.parts[i];
  const d = partLine(pic, p);
  const width = p.lw ?? 13;
  const colour = colourOf(item, i);

  if (p.pop) {
    if (t < times.pop!) return;
    const k = back(since(t, times.pop!, 0.35));
    const [x0, y0, x1, y1] = lineOf(d).box;
    const x = (x0 + x1) / 2;
    const y = (y0 + y1) / 2;
    c.translate(x, y);
    c.scale(k, k);
    c.translate(-x, -y);
    c.fillStyle = colour!;
    c.fill(lineOf(d).path());
    pen(c, width);
    c.stroke(lineOf(d).path());
    return;
  }
  // The real mouth takes over when the face comes.
  if (p.mouth && t >= page.face) return;
  if (times.fly) {
    const k = ease(since(t, times.fly[0], times.fly[1] - times.fly[0]));
    if (t < times.fly[0]) return;
    if (k < 1) return flyingLine(c, page, i, k);
  }
  const step = pic.kind === 'steps' && p.n ? page.steps[p.n - 1] : undefined;
  if (times.draw && t < times.draw[1]) {
    // A dashed line shows first where the pencil will go.
    if (step && t >= step[0]) {
      c.save();
      c.globalAlpha *= 0.55 * ease(since(t, step[0] + 0.1, 0.4));
      pen(c, 7, '#9aa3bd');
      c.setLineDash([4, 22]);
      c.stroke(lineOf(d).path());
      c.restore();
    }
    if (t >= times.draw[0]) {
      pen(c, step ? width + 5 : width, step ? BLUE : INK);
      strokePart(c, d, since(t, times.draw[0], times.draw[1] - times.draw[0]));
    }
    return;
  }
  if (p.only === 'fill' && t < page.face - 0.05) return;

  if (p.fill) {
    const white = isWhite(colour);
    c.fillStyle = white ? '#fff' : PAPER;
    c.fill(lineOf(d).path());
    if (times.colour) {
      sweep(c, d, times, since(t, times.colour[0], times.colour[1] - times.colour[0]), colour!);
      shade(c, d, ease(since(t, page.done, 0.5)));
    }
  }
  if (p.glyph !== undefined) {
    const [from, to] = page.glyph[p.glyph];
    const k = since(t, from, to - from);
    if (k <= 0) return;
    if (pic.kind === 'sign') pen(c, 26, BLUE);
    else {
      const shine = mood.happy ? 0 : since(t, page.glow, 0.3) * (1 - since(t, page.to - 0.35, 0.3));
      const thin = ease(since(t, page.done - 0.2, 0.4));
      pen(c, lerp(26, 13, thin) + shine * (17 + 5 * Math.sin(t * 11)), mix(mix(BLUE, INK, thin), BLUE, shine));
    }
    strokePart(c, d, k);
  } else if (p.only !== 'fill') {
    const fresh = step ? 1 - ease(since(t, step[1] - 0.3, 0.3)) : 0;
    pen(c, width + 5 * fresh, mix(INK, BLUE, fresh));
    c.stroke(lineOf(d).path());
  }
}

/** The picture itself: its parts and its face. */
function character(c: Ctx, page: PicturePage, t: number, mood: Mood) {
  const { pic } = page;
  const beat = Math.sin(t * 7.2) * mood.dance;
  const jump = 1 + 0.09 * Math.sin(since(t, page.face, 0.35) * Math.PI) + 0.1 * Math.sin(since(t, page.done, 0.4) * Math.PI);
  const move = () => {
    c.translate(540, pic.base);
    c.rotate(0.022 * Math.sin(t * 3.6) * mood.dance);
    const squeeze = mood.talk * 0.035 + beat * 0.012;
    c.scale(jump * (1 - squeeze), jump * (1 + squeeze));
    c.translate(-540, -pic.base);
  };
  // Parts that do not dance are behind the rest.
  for (const still of [true, false]) {
    c.save();
    if (!still) move();
    pic.parts.forEach((p, i) => {
      if (!!p.still !== still) return;
      c.save();
      if (p.jaw && mood.talk > 0.05) turn(c, p.jaw, p.jaw[2] * mood.talk);
      if (p.squash) {
        const k = lerp(1, pic.squash![1], back(since(t, page.face - 0.05, 0.35)));
        c.translate(0, pic.squash![0]);
        c.scale(1, k);
        c.translate(0, -pic.squash![0]);
      }
      if (p.flap) {
        c.translate(540, 0);
        c.scale(1 - 0.22 * (0.5 + 0.5 * Math.sin(t * 8)) * mood.dance, 1);
        c.translate(-540, 0);
      }
      if (p.swing) turn(c, p.swing, p.swing[2] * (0.5 + 0.5 * Math.sin(t * 9)) * mood.dance);
      drawPart(c, page, i, t, mood);
      c.restore();
    });
    if (!still && t >= page.face) face(c, page, t, mood);
    c.restore();
  }
}

function face(c: Ctx, page: PicturePage, t: number, mood: Mood) {
  const { pic } = page;
  const k = back(since(t, page.face, 0.35));
  c.save();
  c.globalAlpha *= 0.5 * ease(since(t, page.done, 0.5));
  c.fillStyle = '#ff5a5a';
  for (const [x, y] of pic.blush ?? []) {
    c.beginPath();
    c.ellipse(x, y, 32, 20, 0, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
  const smiling = mood.happy || (pic.kind === 'shapes' && t > page.result + 0.5);
  const blink = (t + page.from) % 2.7 < 0.12;
  for (const [x, y, size] of pic.eyes) {
    c.save();
    c.translate(x, y);
    c.scale(size * k, size * k);
    if (k > 0) eye(c, smiling ? 'happy' : blink ? 0.3 : 1, mood.look);
    c.restore();
  }
  if (pic.mouth && k > 0) {
    const [x, y, w] = pic.mouth;
    c.save();
    c.translate(x, y);
    c.scale((w / 70) * k, (w / 70) * k);
    mouth(c, mood.happy ? 0.55 : mood.talk * 0.85);
    c.restore();
  }
}

/** The three shapes on top of the page. */
function shapeRow(c: Ctx, page: PicturePage, t: number) {
  SHAPE_ROW.forEach((s, i) => {
    const [from, to] = page.glyph[i];
    const k = since(t, from, to - from || 1);
    if (t < from) return;
    // It jumps when a copy flies off.
    let hop = 0;
    page.pic.parts.forEach((p, j) => {
      const fly = page.parts[j].fly;
      if (p.from === i && fly) hop = Math.max(hop, Math.sin(since(t, fly[0] - 0.08, 0.35) * Math.PI));
    });
    const line = lineOf(s.d);
    const zoom = 1 + 0.14 * hop + 0.12 * Math.sin(since(t, to, 0.3) * Math.PI);
    c.save();
    c.translate(s.x, 560);
    c.scale(zoom, zoom);
    c.translate(-s.x, -560);
    if (k >= 1) {
      c.globalAlpha = 0.25;
      c.fillStyle = s.colour;
      c.fill(line.path());
      c.globalAlpha = 1;
    }
    pen(c, 20, s.colour);
    strokePart(c, s.d, k);
    c.restore();
    if (k < 1) return;
    const label = back(since(t, to, 0.3));
    c.save();
    c.translate(s.x, 752);
    c.scale(label, label);
    c.font = `800 64px ${FONT}`;
    c.textAlign = 'center';
    c.fillStyle = s.colour;
    c.fillText(SHAPE_NAMES[i], 0, 0, 280);
    c.restore();
  });
  if (page.title < Infinity) heading(c, '', 'क्या बनेगा?', t < page.result ? since(t, page.title, 0.35) : 0, 120, 310);
}
const SHAPE_NAMES = ['गोला', 'तिकोन', 'चौकोर'];

/** Water under the duck and the boat; the sun's rays, smoke and grass of the house. */
function extras(c: Ctx, page: PicturePage, t: number, behind: boolean) {
  const { pic } = page;
  const k = ease(since(t, page.done + 0.25, 0.6));
  if (!k || !pic.extra) return;
  if (pic.extra === 'water') {
    if (behind) return;
    ['rgba(90,190,255,.55)', 'rgba(50,150,240,.6)'].forEach((colour, i) => {
      const y = 1310 + i * 48 + (1 - k) * 380;
      c.fillStyle = colour;
      c.beginPath();
      c.moveTo(-60, 1900);
      for (let x = -60; x <= 1160; x += 20) c.lineTo(x, y + Math.sin(x / 62 + t * (i ? -3 : 3)) * 13);
      c.lineTo(1160, 1900);
      c.fill();
    });
    return;
  }
  if (!behind) {
    c.fillStyle = '#67c45a';
    c.beginPath();
    c.ellipse(540, 1535, 440 * k, 58 * k, 0, 0, Math.PI * 2);
    c.fill();
    return;
  }
  pen(c, 16, '#ffc933');
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5 + t * 0.7;
    c.beginPath();
    c.moveTo(880 + Math.cos(a) * 94, 885 + Math.sin(a) * 94);
    c.lineTo(880 + Math.cos(a) * (94 + 34 * k), 885 + Math.sin(a) * (94 + 34 * k));
    c.stroke();
  }
  c.save();
  c.fillStyle = '#c9ccd6';
  for (let i = 0; i < 4; i++) {
    const u = (t * 0.45 + i / 4) % 1;
    c.globalAlpha = k * (1 - u) * 0.8;
    c.beginPath();
    c.arc(717 - 40 * u + Math.sin(t * 2 + i) * 10, 800 - u * 150, 18 + u * 34, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

/** The pencil or brush: on its line, on the way to the next one, or leaving the page. */
function movingTool(c: Ctx, page: PicturePage, t: number) {
  const { strokes, pic } = page;
  const place = (s: Stroke, k: number): Pt => {
    const p = at(s.pts, k);
    return s.row ? p : [p[0] + (pic.dx ?? 0), p[1] + pic.dy];
  };
  const show = (p: Pt, s: Stroke) => tool(c, p[0], p[1], s.colour);
  const between = (a: Pt, b: Pt, k: number): Pt => [lerp(a[0], b[0], k), lerp(a[1], b[1], k)];
  const away: Pt = [1330, 1500];
  const now = strokes.find((s) => t >= s.span[0] && t < s.span[1]);
  if (now) return show(place(now, since(t, now.span[0], now.span[1] - now.span[0])), now);
  const before = strokes.filter((s) => s.span[1] <= t).pop();
  const next = strokes.find((s) => s.span[0] > t);
  if (before && next && next.span[0] - before.span[1] < 0.5 && !before.colour === !next.colour) return show(between(place(before, 1), place(next, 0), ease(since(t, before.span[1], next.span[0] - before.span[1]))), next);
  if (before && t - before.span[1] < 0.4) return show(between(place(before, 1), away, ease((t - before.span[1]) / 0.4)), before);
  if (next && next.span[0] - t < 0.3) return show(between(away, place(next, 0), ease(1 - (next.span[0] - t) / 0.3)), next);
}

function picturePage(c: Ctx, film: Film, page: PicturePage, t: number) {
  const { pic, item, strokes } = page;
  const said = film.said.find((s) => s.ref.item?.key === item.key && s.ref.line === 'talk' && t >= s.t && t < s.t + s.length);
  const talk = said ? (said.env[Math.floor((t - said.t) * 20)] ?? 0) : 0;
  const look: Pt = [Math.sin(t * 1.7) * 0.5, 0.15];
  const brush = strokes.find((s) => s.colour && t >= s.span[0] && t < s.span[1]);
  if (brush && t < page.done) {
    // It watches the brush.
    const p = at(brush.pts, since(t, brush.span[0], brush.span[1] - brush.span[0]));
    look[0] = Math.max(-1, Math.min(1, (p[0] - pic.eyes[0][0]) / 200));
    look[1] = Math.max(-1, Math.min(1, (p[1] - pic.eyes[0][1]) / 200));
  }
  if (pic.kind === 'shapes') shapeRow(c, page, t);
  c.save();
  c.translate(pic.dx ?? 0, pic.dy);
  if (pic.kind === 'bend')
    pic.glyph!.forEach((d, i) => {
      const [from, to] = page.glyph[i];
      const k = since(t, from, to - from);
      const fly = page.parts.find((_, j) => pic.parts[j].from === i)?.fly;
      if (k <= 0 || !fly || t >= fly[0]) return;
      pen(c, 26, mix(BLUE, RAINBOW[i % RAINBOW.length], since(t, fly[0] - 0.5, 0.4)));
      strokePart(c, d, k);
    });
  extras(c, page, t, true);
  character(c, page, t, { talk, look, happy: false, dance: film.video.dance ? ease(since(t, page.done, 0.4)) : 0 });
  extras(c, page, t, false);
  burst(c, since(t, page.done, 0.8), 540, 1020);
  c.restore();
  if (t >= page.result) {
    const word = item.word.trim();
    const [first, rest] = !pic.letter ? ['', word] : word ? [pic.letter, wordAfter(pic.letter, word)] : [pic.letter, ''];
    heading(c, first, rest, since(t, page.result, 0.35), pic.kind === 'shapes' ? 190 : 165, 340);
  } else if (pic.kind === 'steps') {
    const names = stepsOf(item);
    const n = page.steps.findIndex(([a, b]) => t >= a && t < b);
    if (t < page.steps[0][0]) {
      const [first, rest] = isHindi(item) ? [item.word, ' बनाओ'] : ['Draw ', item.word];
      heading(c, first, rest, since(t, page.from + 0.4, 0.35), 150, 330);
    }
    else if (n >= 0) heading(c, `${n + 1}  `, names[n], since(t, page.steps[n][0], 0.35), 140, 330);
    names.forEach((_, k) => {
      const x = 540 + (k - (names.length - 1) / 2) * 120;
      const past = t >= page.steps[k][1];
      c.beginPath();
      c.arc(x, 1650, k === n ? 40 : 30, 0, Math.PI * 2);
      c.fillStyle = past ? '#5cc456' : k === n ? BLUE : '#e4e0d6';
      c.fill();
      c.font = `800 38px ${FONT}`;
      c.textAlign = 'center';
      c.fillStyle = past || k === n ? '#fff' : '#9a9284';
      c.fillText(String(k + 1), x, 1664);
    });
  } else if (pic.kind !== 'shapes') heading(c, pic.letter, pic.name ? `  ${pic.name}` : '', since(t, page.title, 0.35), 190, 340);
  movingTool(c, page, t);
}

/** One thing: all its steps on one page, to pause and draw along. */
function stepSheet(c: Ctx, film: Film, page: LastPage, p: PicturePage, t: number) {
  const names = stepsOf(p.item);
  /** Up to 4 boxes are big; 5 or 6 need three rows. */
  const small = names.length > 4 ? 0.72 : 1;
  names.forEach((name, k) => {
    const show = back(since(t, page.from + 0.7 + k * 0.45, 0.35));
    if (show <= 0) return;
    const x = 295 + ((k % 2) + (k === names.length - 1 && k % 2 === 0 ? 0.5 : 0)) * 490;
    const y = names.length > 4 ? 620 + Math.floor(k / 2) * 455 : 740 + Math.floor(k / 2) * 640;
    c.save();
    c.translate(x, y);
    c.scale(show * small, show * small);
    c.fillStyle = '#fff';
    c.strokeStyle = RAINBOW[k % RAINBOW.length];
    c.lineWidth = 8;
    c.beginPath();
    c.roundRect(-225, -295, 450, 590, 36);
    c.fill();
    c.stroke();
    c.save();
    c.translate(0, -25);
    c.scale(0.44, 0.44);
    c.translate(-540, -930);
    // The picture as it was at the end of this step.
    character(c, p, k < names.length - 1 ? p.steps[k][1] - 0.001 : p.to, { talk: 0, look: [0, 0], happy: false, dance: 0 });
    c.restore();
    c.font = `800 50px ${FONT}`;
    c.textAlign = 'center';
    c.fillStyle = INK;
    c.fillText(`${k + 1}. ${name}`, 0, 258, 410);
    c.restore();
  });
  heading(c, film.video.endTitle, '', since(t, page.from + 0.5, 0.4), 130, 300);
}

function lastPage(c: Ctx, film: Film, page: LastPage, t: number) {
  if (page.pages.length === 1 && page.pages[0].pic.kind === 'steps') return stepSheet(c, film, page, page.pages[0], t);
  const rows = gridRows(page.pages.length);
  const cols = Math.max(1, ...rows);
  const top = 420;
  const height = Math.min(700, 1400 / Math.max(1, rows.length));
  const zoom = Math.min(984 / cols / 850, (height - 100) / 1050);
  const start = top + (1400 - height * rows.length) / 2;
  let i = 0;
  rows.forEach((n, r) => {
    for (let j = 0; j < n; j++, i++) {
      const p = page.pages[i];
      const k = back(since(t, page.shown[i], 0.4));
      if (t < page.shown[i]) continue;
      const { pic } = p;
      const x = 48 + (984 * (j + 0.5)) / n;
      const y = start + height * (r + 1) - 100;
      const hop = film.video.dance && t > page.cheer ? Math.abs(Math.sin(t * 5.2 + i)) * 26 : 0;
      c.save();
      c.translate(x, y - hop);
      c.scale(zoom * k, zoom * k);
      c.translate(-540 - (pic.id === 'duck' ? 60 : 0), -(pic.foot ?? pic.base));
      character(c, p, p.to + 5 + t - page.from, { talk: 0, look: [0, 0], happy: true, dance: film.video.dance ? 1 : 0 });
      c.restore();
      c.save();
      c.translate(x, y + 80);
      c.scale(k, k);
      c.font = `800 ${pic.letter ? 84 : 60}px ${FONT}`;
      c.textAlign = 'center';
      c.fillStyle = RAINBOW[i % RAINBOW.length];
      c.fillText(pic.letter || p.item.word, 0, 0, 984 / n - 16);
      c.restore();
    }
  });
  heading(c, film.video.endTitle, '', since(t, page.from + 0.5, 0.4), 150, 310);
  if (t > page.cheer) confetti(c, t);
}

function drawPage(c: Ctx, film: Film, n: number, t: number, scale: number) {
  const page = film.pages[n];
  paper(c, scale);
  c.save();
  sheet(c);
  c.clip();
  if (page.kind === 'title') {
    heading(c, film.video.title, '', since(t, 0.25, 0.4), 260, 840);
    heading(c, '', film.video.subtitle, since(t, 1, 0.4), 150, 1060);
  } else if (page.kind === 'last') lastPage(c, film, page, t);
  else picturePage(c, film, page, t);
  c.restore();
}

/** Draws the film at time `t` on a canvas that is `scale` × 1080 wide. */
export function drawFilm(c: Ctx, film: Film, time: number, scale: number) {
  const t = Math.min(Math.max(0, time), film.total - 0.001);
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.globalAlpha = 1;
  if (!film.pages.length) return paper(c, scale);
  const n = pageAt(film, t);
  const page = film.pages[n];
  const slide = n > 0 ? ease((t - page.from) / SLIDE) : 1;
  if (slide >= 1) return drawPage(c, film, n, t, scale);
  c.save();
  c.translate(-PAGE_W * slide, 0);
  drawPage(c, film, n - 1, page.from - 0.001, scale);
  c.restore();
  c.save();
  c.translate(PAGE_W * (1 - slide), 0);
  drawPage(c, film, n, t, scale);
  c.restore();
}

// ---------------------------------------------------------------- one finished picture

/** A finished picture on its own, for the list and for picking colours. */
export function drawFinished(c: Ctx, item: VideoItem, scale: number) {
  const pic = pictureOf(item.picture);
  const page: PicturePage = {
    kind: 'picture',
    item,
    pic,
    from: 0,
    to: 100,
    strokes: [],
    glyph: (pic.glyph ?? []).map(() => [0, 0.001]),
    parts: pic.parts.map((p, i) => (p.pop ? { pop: 0 } : p.fill && !isWhite(colourOf(item, i)) ? { colour: [0, 0.001] } : {})),
    steps: (pic.steps ?? []).map(() => [0, 0.001]),
    title: 0,
    face: 0,
    done: 0,
    result: Infinity,
    glow: Infinity,
  };
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.clearRect(0, 0, PAGE_W, PAGE_W * 1.2);
  c.translate(pic.dx ?? 0, FINISHED_TOP);
  character(c, page, 50, { talk: 0, look: [0, 0], happy: false, dance: 0 });
}
/** The picture's page is cut from here (its top is empty). */
const FINISHED_TOP = -270;
export const FINISHED_H = 1250;

/** The coloured part under a point of `drawFinished` (in page points). */
export function partAt(c: Ctx, item: VideoItem, x: number, y: number): number | null {
  const pic = pictureOf(item.picture);
  c.setTransform(1, 0, 0, 1, 0, 0);
  for (let i = pic.parts.length - 1; i >= 0; i--) {
    const p = pic.parts[i];
    if (!p.fill || !p.d) continue;
    const px = x - (pic.dx ?? 0);
    let py = y - FINISHED_TOP;
    if (p.squash) py = pic.squash![0] + (py - pic.squash![0]) / pic.squash![1];
    if (c.isPointInPath(lineOf(p.d).path(), px, py)) return i;
  }
  return null;
}
