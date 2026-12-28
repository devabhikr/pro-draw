/**
 * "AI drawing" files: a small, simple JSON that a free AI chat (ChatGPT,
 * Gemini, Claude…) can write from the prompt in `aiPrompt.ts`. It lists the
 * lines in drawing order and the colour areas in colouring order, with SVG path
 * data. On import it becomes a normal project with the two Steps layers (hand +
 * marker draws the lines, then the brush colours the parts), ready to play.
 *
 * AI answers often have small mistakes, so the reader is forgiving: it strips
 * chat text and ``` fences, comments and trailing commas, accepts colour names,
 * numbers written as text, `colors`/`colour`/`fill`, circles and rectangles, and
 * fits a picture that is off the page. Each fix is reported in `notes`.
 */
import type { Anchor, Id, Paint, PathGeometry, PathObject, ProjectDocument, TextureName, Vec2 } from '@/types/document';
import { makeAnchor } from '@/engine/paths/pathOps';
import { DEFAULT_DRAW_ANIM, drawAnimTotal } from '@/engine/animation/drawAnim';
import { coloursAnim, linesAnim } from '@/engine/steps/stepsAnim';
import { createDocument, createLayer, createPathObject } from './projectService';
import { coloursFromPicture, dropStrayLines, hideCoveredLines, orderParts, polyline, boxOf, type Cover, type Picture } from './aiParts';

export interface AiItem {
  name?: string;
  d?: string;
  circle?: number[] | { cx: number; cy: number; r: number };
  ellipse?: number[] | { cx: number; cy: number; rx: number; ry: number };
  rect?: number[] | { x: number; y: number; w?: number; h?: number; width?: number; height?: number };
  points?: number[][];
  closed?: boolean;
  color?: string;
  width?: number;
  seconds?: number;
  finish?: string;
}

export interface AiDrawing {
  prodraw?: string;
  name?: string;
  width?: number;
  height?: number;
  background?: string;
  lineColor?: string;
  lineWidth?: number;
  speed?: number;
  lines?: AiItem[];
  colours?: AiItem[];
  /** Newer, simpler form: closed parts back to front, each with its colour and inside lines. */
  parts?: (AiItem & { details?: (string | AiItem)[]; outline?: boolean })[];
}

export interface AiImportOptions {
  /** The same picture the AI traced: colours are read from it. */
  picture?: Picture;
  /** Page size for "parts" answers (they are drawn on the AI's own grid and fitted to the page). */
  page?: { width: number; height: number };
}

// ---------------------------------------------------------------- forgiving JSON

/** Parses JSON written by an AI chat, fixing the usual small mistakes. */
export function parseLooseJson(text: string, notes: string[] = []): unknown {
  try {
    return JSON.parse(text);
  } catch {
    /* fix below */
  }
  let s = text.replace(/^﻿/, '');
  // Curly quotes from phone keyboards or chat apps.
  if (/[“”″]/.test(s)) {
    s = s.replace(/[“”″]/g, '"');
    notes.push('changed curly quotes to normal quotes');
  }
  s = s.replace(/[‘’]/g, "'");
  // Words or ``` fences around the JSON: keep from the first { to the last }.
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b < a) throw new SyntaxError('No JSON found. Copy the whole answer, from { to }.');
  if (a > 0 || b < s.length - 1) {
    if (s.slice(0, a).trim() || s.slice(b + 1).trim()) notes.push('removed text around the JSON');
    s = s.slice(a, b + 1);
  }
  // Comments and trailing commas, outside strings.
  let out = '';
  let inStr = false;
  let removed = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      out += c;
      if (c === '\\') out += s[++i] ?? '';
      else if (c === '"') inStr = false;
      else if (c === '\n') out = out.slice(0, -1) + '\\n';
      continue;
    }
    if (c === '"') {
      inStr = true;
      out += c;
    } else if (c === '/' && s[i + 1] === '/') {
      while (i < s.length && s[i] !== '\n') i++;
      removed = true;
    } else if (c === '/' && s[i + 1] === '*') {
      i = s.indexOf('*/', i + 2);
      if (i < 0) i = s.length;
      else i++;
      removed = true;
    } else out += c;
  }
  if (removed) notes.push('removed comments');
  const noTrailing = out.replace(/,(\s*[}\]])/g, '$1');
  if (noTrailing !== out) notes.push('removed extra commas');
  out = noTrailing;
  // Missing commas between objects / arrays / values on new lines: } {  ] [  "a" "b"
  const commas = out.replace(/([}\]"\d])(\s*\n\s*)(?=["{[])/g, '$1,$2');
  if (commas !== out) {
    try {
      JSON.parse(commas);
      notes.push('added missing commas');
      out = commas;
    } catch {
      /* keep */
    }
  }
  try {
    return JSON.parse(out);
  } catch (e) {
    // The answer was cut off (free models stop at a length limit): close what is open.
    const closed = closeCutJson(out);
    if (closed) {
      try {
        const v = JSON.parse(closed);
        notes.push('the answer was cut off at the end; the missing end was added (some last parts may be missing)');
        return v;
      } catch {
        /* fall through */
      }
    }
    throw new SyntaxError(`The JSON has a mistake: ${(e as Error).message}`);
  }
}

/** Closes brackets of JSON cut off in the middle, dropping the last unfinished item. */
function closeCutJson(s: string): string | null {
  const stack: string[] = [];
  let inStr = false;
  let lastSafe = -1;
  let safeStack: string[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') stack.push(c === '{' ? '}' : ']');
    else if (c === '}' || c === ']') {
      stack.pop();
      // A finished item inside an array or object: a safe place to cut.
      lastSafe = i;
      safeStack = [...stack];
    }
  }
  if (!stack.length || lastSafe < 0) return null;
  return s.slice(0, lastSafe + 1) + safeStack.reverse().join('');
}

// ---------------------------------------------------------------- colours

const NAMED: Record<string, string> = {
  black: '#1d1d24', white: '#ffffff', red: '#e53935', orange: '#fb8c00', yellow: '#fdd835', gold: '#f9a825', green: '#43a047',
  lime: '#9ccc65', darkgreen: '#2e7d32', blue: '#1e88e5', skyblue: '#81d4fa', lightblue: '#90caf9', navy: '#1a237e', purple: '#8e24aa',
  violet: '#ab47bc', pink: '#f48fb1', hotpink: '#ec407a', brown: '#8d6e63', darkbrown: '#5d4037', tan: '#d7b98e', beige: '#f5e6c8',
  grey: '#9e9e9e', gray: '#9e9e9e', lightgrey: '#e0e0e0', lightgray: '#e0e0e0', darkgrey: '#616161', darkgray: '#616161', cyan: '#26c6da',
  teal: '#26a69a', peach: '#ffccbc', skin: '#ffd7b5', cream: '#fff8e1', silver: '#bdbdbd', maroon: '#880e4f', magenta: '#d81b60',
};
const KID_PALETTE = ['#fdd835', '#fb8c00', '#e53935', '#43a047', '#1e88e5', '#8e24aa', '#f48fb1', '#8d6e63', '#26c6da'];

/** #rrggbb from a colour the AI wrote (#abc, #aabbcc, rgb(…), a name), or null. */
export function toHex(c: unknown): string | null {
  if (typeof c !== 'string') return null;
  const s = c.trim().toLowerCase().replace(/[\s_-]/g, '');
  if (NAMED[s]) return NAMED[s];
  let m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (m) return `#${m[1]}`;
  m = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`;
  m = /^rgba?\((\d+),(\d+),(\d+)/.exec(s);
  if (m) return '#' + [m[1], m[2], m[3]].map((v) => Math.min(255, +v).toString(16).padStart(2, '0')).join('');
  return null;
}

// ---------------------------------------------------------------- SVG path data

export interface Subpath {
  anchors: Anchor[];
  closed: boolean;
}

/** Turns SVG path data (all commands, absolute or relative) into anchor rings. */
export function parsePathData(d: string): Subpath[] {
  const tokens = d.match(/[a-df-z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  const out: Subpath[] = [];
  let i = 0;
  let cmd = '';
  let cur: Vec2 = { x: 0, y: 0 };
  let start: Vec2 = { x: 0, y: 0 };
  let lastC: Vec2 | null = null; // last cubic control point (for S)
  let lastQ: Vec2 | null = null; // last quadratic control point (for T)
  let sp: Subpath | null = null;
  const isCmd = (t: string | undefined) => !!t && /^[a-z]$/i.test(t);
  const num = () => {
    const t = tokens[i];
    if (t === undefined || isCmd(t)) throw new Error('missing number');
    i++;
    return parseFloat(t);
  };
  const flag = () => {
    // Arc flags may be written together ("0 1" or "01"): take one digit.
    const t = tokens[i];
    if (t === undefined || isCmd(t)) throw new Error('missing flag');
    if (t.length > 1 && /^[01]/.test(t)) {
      tokens[i] = t.slice(1);
      return t[0] === '1';
    }
    i++;
    return parseFloat(t) !== 0;
  };
  const finish = () => {
    if (sp && sp.anchors.length >= 2) out.push(sp);
    sp = null;
  };
  const ensure = () => {
    if (!sp) {
      sp = { anchors: [makeAnchor(cur.x, cur.y, null, null, 'corner')], closed: false };
      start = cur;
    }
    return sp;
  };
  const lineTo = (p: Vec2) => {
    const s = ensure();
    s.anchors.push(makeAnchor(p.x, p.y, null, null, 'corner'));
    cur = p;
  };
  const curveTo = (c1: Vec2, c2: Vec2, p: Vec2) => {
    const s = ensure();
    const prev = s.anchors[s.anchors.length - 1];
    s.anchors[s.anchors.length - 1] = { ...prev, hout: nz({ x: c1.x - prev.x, y: c1.y - prev.y }), type: 'corner' };
    s.anchors.push(makeAnchor(p.x, p.y, nz({ x: c2.x - p.x, y: c2.y - p.y }), null, 'corner'));
    cur = p;
  };
  const close = () => {
    const s = sp;
    if (!s) return;
    const as = s.anchors;
    const first = as[0];
    const last = as[as.length - 1];
    if (as.length > 2 && Math.hypot(first.x - last.x, first.y - last.y) < 0.01) {
      as[0] = { ...first, hin: last.hin };
      as.pop();
    }
    s.closed = as.length >= 2;
    finish();
    cur = start;
  };
  while (i < tokens.length) {
    if (isCmd(tokens[i])) cmd = tokens[i++];
    else if (!cmd) throw new Error('path must start with M');
    const rel = cmd === cmd.toLowerCase();
    const o = rel ? cur : { x: 0, y: 0 };
    const at = (x: number, y: number): Vec2 => ({ x: o.x + x, y: o.y + y });
    switch (cmd.toUpperCase()) {
      case 'M': {
        finish();
        cur = at(num(), num());
        start = cur;
        sp = { anchors: [makeAnchor(cur.x, cur.y, null, null, 'corner')], closed: false };
        cmd = rel ? 'l' : 'L'; // extra pairs after M are lines
        lastC = lastQ = null;
        continue;
      }
      case 'L':
        lineTo(at(num(), num()));
        lastC = lastQ = null;
        break;
      case 'H':
        lineTo({ x: (rel ? cur.x : 0) + num(), y: cur.y });
        lastC = lastQ = null;
        break;
      case 'V':
        lineTo({ x: cur.x, y: (rel ? cur.y : 0) + num() });
        lastC = lastQ = null;
        break;
      case 'C': {
        const c1 = at(num(), num());
        const c2 = at(num(), num());
        const p = at(num(), num());
        curveTo(c1, c2, p);
        lastC = c2;
        lastQ = null;
        break;
      }
      case 'S': {
        const c1 = lastC ? { x: 2 * cur.x - lastC.x, y: 2 * cur.y - lastC.y } : cur;
        const c2 = at(num(), num());
        const p = at(num(), num());
        curveTo(c1, c2, p);
        lastC = c2;
        lastQ = null;
        break;
      }
      case 'Q':
      case 'T': {
        const q: Vec2 = cmd.toUpperCase() === 'Q' ? at(num(), num()) : lastQ ? { x: 2 * cur.x - lastQ.x, y: 2 * cur.y - lastQ.y } : cur;
        const p = at(num(), num());
        const p0 = cur;
        curveTo({ x: p0.x + (2 / 3) * (q.x - p0.x), y: p0.y + (2 / 3) * (q.y - p0.y) }, { x: p.x + (2 / 3) * (q.x - p.x), y: p.y + (2 / 3) * (q.y - p.y) }, p);
        lastQ = q;
        lastC = null;
        break;
      }
      case 'A': {
        const rx = num();
        const ry = num();
        const rot = num();
        const large = flag();
        const sweep = flag();
        const p = at(num(), num());
        for (const c of arcToCubics(cur, rx, ry, rot, large, sweep, p)) curveTo(c[0], c[1], c[2]);
        cur = p;
        lastC = lastQ = null;
        break;
      }
      case 'Z':
        close();
        lastC = lastQ = null;
        cmd = '';
        break;
      default:
        throw new Error(`unknown path command "${cmd}"`);
    }
  }
  finish();
  return out;
}

const nz = (v: Vec2): Vec2 | null => (Math.abs(v.x) < 1e-6 && Math.abs(v.y) < 1e-6 ? null : v);

/** SVG elliptical arc as cubic Bezier pieces [c1, c2, end]. */
function arcToCubics(p0: Vec2, rx: number, ry: number, rotDeg: number, large: boolean, sweep: boolean, p1: Vec2): [Vec2, Vec2, Vec2][] {
  rx = Math.abs(rx);
  ry = Math.abs(ry);
  if (!rx || !ry || (p0.x === p1.x && p0.y === p1.y)) return [[p0, p1, p1]];
  const phi = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(phi);
  const sin = Math.sin(phi);
  const dx = (p0.x - p1.x) / 2;
  const dy = (p0.y - p1.y) / 2;
  const x1 = cos * dx + sin * dy;
  const y1 = -sin * dx + cos * dy;
  const lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (lambda > 1) {
    rx *= Math.sqrt(lambda);
    ry *= Math.sqrt(lambda);
  }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  let k = Math.sqrt(Math.max(0, num / den));
  if (large === sweep) k = -k;
  const cxp = (k * rx * y1) / ry;
  const cyp = (-k * ry * x1) / rx;
  const cx = cos * cxp - sin * cyp + (p0.x + p1.x) / 2;
  const cy = sin * cxp + cos * cyp + (p0.y + p1.y) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  const t1 = ang(1, 0, (x1 - cxp) / rx, (y1 - cyp) / ry);
  let dt = ang((x1 - cxp) / rx, (y1 - cyp) / ry, (-x1 - cxp) / rx, (-y1 - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9));
  const step = dt / n;
  const kk = (4 / 3) * Math.tan(step / 4);
  const pt = (t: number): Vec2 => ({ x: cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, y: cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos });
  const der = (t: number): Vec2 => ({ x: -rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, y: -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos });
  const out: [Vec2, Vec2, Vec2][] = [];
  for (let j = 0; j < n; j++) {
    const a = t1 + j * step;
    const b = a + step;
    const pa = pt(a);
    const pb = j === n - 1 ? p1 : pt(b);
    const da = der(a);
    const db = der(b);
    out.push([{ x: pa.x + kk * da.x, y: pa.y + kk * da.y }, { x: pb.x - kk * db.x, y: pb.y - kk * db.y }, pb]);
  }
  return out;
}

// ---------------------------------------------------------------- items → geometry

const n = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' ? parseFloat(v) : NaN);
const fin = (...vs: number[]) => vs.every(Number.isFinite);

function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  return `M${cx - rx} ${cy} A${rx} ${ry} 0 1 1 ${cx + rx} ${cy} A${rx} ${ry} 0 1 1 ${cx - rx} ${cy} Z`;
}

/** Path data of an item: its `d`, or its circle / ellipse / rect / points. */
export function itemPathData(it: AiItem & Record<string, unknown>): string | null {
  if (typeof it.d === 'string' && it.d.trim()) return it.d;
  if (typeof it.path === 'string') return it.path;
  const c = it.circle as unknown;
  if (c) {
    const [cx, cy, r] = Array.isArray(c) ? c.map(n) : [n((c as Record<string, unknown>).cx), n((c as Record<string, unknown>).cy), n((c as Record<string, unknown>).r)];
    if (fin(cx, cy, r) && r > 0) return ellipsePath(cx, cy, r, r);
  }
  const e = it.ellipse as unknown;
  if (e) {
    const o = e as Record<string, unknown>;
    const [cx, cy, rx, ry] = Array.isArray(e) ? e.map(n) : [n(o.cx), n(o.cy), n(o.rx), n(o.ry)];
    if (fin(cx, cy, rx, ry) && rx > 0 && ry > 0) return ellipsePath(cx, cy, rx, ry);
  }
  const r = it.rect as unknown;
  if (r) {
    const o = r as Record<string, unknown>;
    const [x, y, w, h] = Array.isArray(r) ? r.map(n) : [n(o.x), n(o.y), n(o.w ?? o.width), n(o.h ?? o.height)];
    if (fin(x, y, w, h)) return `M${x} ${y} H${x + w} V${y + h} H${x} Z`;
  }
  if (Array.isArray(it.points) && it.points.length >= 2) {
    const ps = it.points.map((p) => (Array.isArray(p) ? [n(p[0]), n(p[1])] : [n((p as Record<string, unknown>).x), n((p as Record<string, unknown>).y)])).filter((p) => fin(p[0], p[1]));
    if (ps.length >= 2) return `M${ps.map((p) => `${p[0]} ${p[1]}`).join(' L')}${it.closed ? ' Z' : ''}`;
  }
  return null;
}

const TEXTURES: TextureName[] = ['paper', 'crayon', 'canvas', 'watercolor', 'chalk', 'glitter'];

function paintOf(color: string, finish: unknown): Paint {
  const f = typeof finish === 'string' ? finish.toLowerCase().replace('watercolour', 'watercolor') : '';
  if (TEXTURES.includes(f as TextureName)) return { kind: 'texture', texture: f as TextureName, color, scale: 1, strength: 0.6 };
  return { kind: 'solid', color };
}

// ---------------------------------------------------------------- the converter

/** True when parsed JSON looks like an AI drawing (not a full project file). */
export function isAiDrawing(data: unknown): boolean {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const d = data as Record<string, unknown>;
  if (d.format === 'prodraw') return false;
  return ['parts', 'shapes', 'lines', 'colours', 'colors', 'steps'].some((k) => Array.isArray(d[k])) || (typeof d.drawing === 'object' && d.drawing !== null);
}

/** Builds a ready-to-play project from an AI drawing. Small mistakes are fixed and listed in `notes`. */
export function aiDrawingToProject(data: unknown, notes: string[] = [], opts: AiImportOptions = {}): ProjectDocument {
  let raw = data as Record<string, unknown>;
  if (raw && typeof raw.drawing === 'object' && raw.drawing && !Array.isArray(raw.lines) && !Array.isArray(raw.parts)) raw = raw.drawing as Record<string, unknown>;
  const partItems = asItems(raw.parts ?? raw.shapes);
  const W = partItems.length ? clampNum(opts.page?.width ?? NaN, 1920, 64, 8192) : clampNum(n(raw.width), 1920, 64, 8192);
  const H = partItems.length ? clampNum(opts.page?.height ?? NaN, 1080, 64, 8192) : clampNum(n(raw.height), 1080, 64, 8192);
  const background = toHex(raw.background) ?? '#ffffff';
  const lineColor = toHex(raw.lineColor ?? raw.lineColour) ?? '#1d1d24';
  const lineWidth = clampNum(partItems.length ? NaN : n(raw.lineWidth), Math.max(4, Math.round(Math.min(W, H) / 110)), 1, 80);
  const speed = clampNum(n(raw.speed), 1, 0.2, 5);
  const lineItems = asItems(raw.lines ?? raw.steps);
  const colourItems = asItems(raw.colours ?? raw.colors ?? raw.fills);
  if (raw.colors && !raw.colours) notes.push('read "colors" as "colours"');
  if (!partItems.length && !lineItems.length && !colourItems.length) throw new Error('The drawing has no "parts".');

  // Geometry of every item, so the picture can be fitted to the page before objects are made.
  type Made = { it: AiItem & Record<string, unknown>; subs: Subpath[]; index: number };
  const made = (items: (AiItem & Record<string, unknown>)[], kind: string): Made[] => {
    const res: Made[] = [];
    items.forEach((it, i) => {
      const d = itemPathData(it);
      if (!d) {
        notes.push(`skipped ${kind} ${i + 1}${it.name ? ` (${it.name})` : ''}: it has no shape`);
        return;
      }
      try {
        const subs = parsePathData(d);
        if (!subs.length) throw new Error('too short');
        res.push({ it, subs, index: i });
      } catch (e) {
        notes.push(`skipped ${kind} ${i + 1}${it.name ? ` (${it.name})` : ''}: ${(e as Error).message}`);
      }
    });
    return res;
  };
  const parts = made(partItems, 'part');
  const details = parts.map((p) => made(asItems(p.it.details ?? p.it.inside ?? p.it.lines), `line of ${p.it.name ?? `part ${p.index + 1}`}`));
  const lines = made(lineItems, 'line');
  const colours = made(colourItems, 'colour');
  if (!parts.length && !lines.length && !colours.length) throw new Error('None of the shapes could be read. Ask the AI to use SVG path data in "d".');

  // Fit to the page. Parts are always fitted (the AI draws on its own grid); older answers only when off the page or tiny.
  const all = [...parts, ...details.flat(), ...lines, ...colours].flatMap((m) => m.subs.flatMap((s) => s.anchors));
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const a of all) {
    minX = Math.min(minX, a.x);
    minY = Math.min(minY, a.y);
    maxX = Math.max(maxX, a.x);
    maxY = Math.max(maxY, a.y);
  }
  const bw = maxX - minX;
  const bh = maxY - minY;
  const slack = 0.02 * Math.max(W, H);
  const off = minX < -slack || minY < -slack || maxX > W + slack || maxY > H + slack;
  const tiny = Math.max(bw / W, bh / H) < 0.2;
  let map = (p: Vec2) => p;
  let k = 1;
  if ((parts.length || off || tiny) && bw > 0 && bh > 0) {
    k = Math.min((W * 0.84) / bw, (H * 0.84) / bh);
    const ox = W / 2 - ((minX + maxX) / 2) * k;
    const oy = H / 2 - ((minY + maxY) / 2) * k;
    map = (p) => ({ x: p.x * k + ox, y: p.y * k + oy });
    if (!parts.length) notes.push(off ? 'the picture was off the page, so it was moved and sized to fit' : 'the picture was very small, so it was made bigger');
  }
  const mapSub = (s: Subpath): Subpath => ({
    closed: s.closed,
    anchors: s.anchors.map((a) => {
      const p = map(a);
      return { ...a, x: p.x, y: p.y, hin: a.hin && { x: a.hin.x * k, y: a.hin.y * k }, hout: a.hout && { x: a.hout.x * k, y: a.hout.y * k } };
    }),
  });

  type Spec = { it: AiItem & Record<string, unknown>; subs: Subpath[]; index: number };
  let colourSpecs: Spec[];
  let lineSpecs: Spec[];
  if (parts.length) {
    // Every part is a colour (unless its colour is "none") and its outline is a line.
    const mapped = parts.map((p) => ({ ...p, subs: p.subs.map(mapSub) }));
    const filled = mapped.map((p) => String(p.it.color ?? p.it.colour ?? p.it.fill ?? '').toLowerCase() !== 'none');
    colourSpecs = mapped.filter((_, i) => filled[i]).map((p) => ({ ...p, subs: p.subs.map((s) => ({ ...s, closed: true })) }));
    const covers: (Cover | null)[] = mapped.map((p, i) => {
      if (!filled[i]) return null;
      const poly = polyline({ ...p.subs[0], closed: true }, 2);
      return { poly, box: boxOf(poly) };
    });
    // Lines of each part, with the bits hidden behind later (front) parts cut away.
    let cut = 0;
    const partLines = mapped.map((p, i) => {
      const front = covers.slice(i + 1).filter((c): c is Cover => !!c);
      const rings: { it: Spec['it']; sub: Subpath }[] = [];
      const add = (it: Spec['it'], subs: Subpath[]) => {
        for (const sub of subs) {
          const pieces = hideCoveredLines(sub, front, lineWidth * 0.8);
          if (pieces.length !== 1 || pieces[0] !== sub) cut++;
          for (const piece of pieces) rings.push({ it, sub: piece });
        }
      };
      if (p.it.outline !== false) add(p.it, p.subs);
      for (const d of details[i]) add({ ...d.it, name: d.it.name ?? p.it.name }, d.subs.map(mapSub));
      return rings;
    });
    if (cut) notes.push(`hid ${cut} line${cut > 1 ? 's' : ''} behind the parts in front`);
    // Drop scribbles and lines drawn twice.
    const flat = partLines.flatMap((rs, pi) => rs.map((r) => ({ ...r, pi })));
    const size = Math.hypot(bw * k, bh * k);
    const keep = new Set(dropStrayLines(flat.map((r) => polyline(r.sub, 2)), size * 0.012, lineWidth * 0.9));
    const dropped = flat.length - keep.size;
    if (dropped) notes.push(`removed ${dropped} tiny or double line${dropped > 1 ? 's' : ''}`);
    // Drawing order: big parts first, then what is inside them, top to bottom.
    const order = orderParts(mapped.map((p) => boxOf(polyline({ ...p.subs[0], closed: true }, 4))));
    lineSpecs = [];
    for (const pi of order)
      flat.forEach((r, i) => {
        if (r.pi === pi && keep.has(i)) lineSpecs.push({ it: r.it, subs: [r.sub], index: pi });
      });
  } else {
    colourSpecs = colours.map((m) => ({ ...m, subs: m.subs.map(mapSub) }));
    lineSpecs = lines.map((m) => ({ ...m, subs: m.subs.map(mapSub) }));
  }

  // Colours from the picture, when the person gave it to the app too.
  let pictureHex: (string | null)[] = [];
  if (opts.picture && colourSpecs.length) {
    pictureHex = coloursFromPicture(colourSpecs.map((c) => polyline({ ...c.subs[0], closed: true }, 2)), opts.picture);
    const changed = pictureHex.filter((h, i) => h && h !== toHex(colourSpecs[i].it.color ?? colourSpecs[i].it.colour ?? colourSpecs[i].it.fill)).length;
    if (changed) notes.push(`took ${changed} colour${changed > 1 ? 's' : ''} from your picture`);
  }

  let doc = createDocument(typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 80) : 'AI drawing', { width: W, height: H, background, transparent: false });
  const colourLayer = { ...createLayer('Steps – colours', 'vector'), steps: 'colours' as const };
  const lineLayer = { ...createLayer('Steps – lines', 'vector'), steps: 'lines' as const };
  const objects: Record<Id, PathObject> = {};
  const lineIds: Id[] = [];
  const colourIds: Id[] = [];
  const lineOverrides: DrawOverrides = {};
  const colourOverrides: DrawOverrides = {};
  const noStroke = { paint: { kind: 'none' as const }, width: 1, cap: 'round' as const, join: 'round' as const, dash: null };

  let badColour = 0;
  colourSpecs.forEach((m, ci) => {
    const subs = m.subs;
    if (!parts.length && subs.some((s) => !s.closed)) notes.push(`closed colour ${m.index + 1}${m.it.name ? ` (${m.it.name})` : ''}, its shape was open`);
    let hex = pictureHex[ci] ?? toHex(m.it.color ?? m.it.colour ?? m.it.fill);
    if (!hex) {
      hex = KID_PALETTE[ci % KID_PALETTE.length];
      badColour++;
    }
    const [main, ...rest] = subs;
    const geom: PathGeometry = { anchors: main.anchors, closed: true, holes: rest.length ? rest.map((s) => s.anchors) : undefined };
    const o = createPathObject(geom, colourLayer.id, { fill: paintOf(hex, m.it.finish), stroke: noStroke }, nameOf(m.it, `Colour ${ci + 1}`));
    const obj: PathObject = { ...o, fillRule: rest.length ? 'evenodd' : 'nonzero' };
    objects[obj.id] = obj;
    colourIds.push(obj.id);
    const s = n(m.it.seconds);
    if (Number.isFinite(s) && s > 0) colourOverrides[obj.id] = { fill: Math.min(s, 60) };
  });
  if (badColour) notes.push(`${badColour} colour${badColour > 1 ? 's' : ''} had no colour I could read, so a bright colour was picked`);

  lineSpecs.forEach((m, li) => {
    const subs = m.subs;
    const color = toHex(m.it.lineColor ?? m.it.lineColour ?? (parts.length ? undefined : m.it.color ?? m.it.colour)) ?? lineColor;
    const w = clampNum(n(m.it.width), lineWidth, 0.5, 120);
    const s = n(m.it.seconds);
    subs.forEach((sub, si) => {
      const base = nameOf(m.it, `Line ${li + 1}`);
      const o = createPathObject({ anchors: sub.anchors, closed: sub.closed }, lineLayer.id, { fill: { kind: 'none' }, stroke: { paint: { kind: 'solid', color }, width: w, cap: 'round', join: 'round', dash: null } }, subs.length > 1 ? `${base} ${si + 1}` : base);
      const obj: PathObject = { ...o, fill: { kind: 'none' } };
      objects[obj.id] = obj;
      lineIds.push(obj.id);
      if (Number.isFinite(s) && s > 0 && !parts.length) lineOverrides[obj.id] = { draw: Math.min(s / subs.length, 60) };
    });
  });

  const firstLayer = doc.layerOrder[0];
  const layers = { ...doc.layers };
  delete layers[firstLayer];
  layers[colourLayer.id] = {
    ...colourLayer,
    objectIds: colourIds,
    drawAnim: { ...DEFAULT_DRAW_ANIM, order: colourIds, orderPreset: 'custom', ...coloursAnim(speed, lineLayer.id), overrides: colourOverrides },
  };
  layers[lineLayer.id] = {
    ...lineLayer,
    objectIds: lineIds,
    drawAnim: { ...DEFAULT_DRAW_ANIM, order: lineIds, orderPreset: 'custom', ...linesAnim(speed), overrides: lineOverrides },
  };
  doc = { ...doc, layers, layerOrder: [colourLayer.id, lineLayer.id], objects };
  const duration = Math.max(3, Math.ceil((drawAnimTotal(doc) + 1.5) * 10) / 10);
  return { ...doc, timeline: { ...doc.timeline, duration } };
}

type DrawOverrides = Record<Id, { draw?: number; fill?: number }>;

function clampNum(v: number, fallback: number, min: number, max: number) {
  return Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : fallback;
}

function nameOf(it: AiItem, fallback: string) {
  return typeof it.name === 'string' && it.name.trim() ? it.name.trim().slice(0, 60) : fallback;
}

function asItems(v: unknown): (AiItem & Record<string, unknown>)[] {
  if (!Array.isArray(v)) return [];
  // A plain string is a path on its own.
  return v.map((x) => (typeof x === 'string' ? { d: x } : x)).filter((x): x is AiItem & Record<string, unknown> => !!x && typeof x === 'object');
}
