/**
 * Turns the hand pictures you pick into frames for "Your own hand": PNG, WebP,
 * SVG or JPG (one picture = one frame), or an animated GIF/WebP (every frame).
 * Frames are made at most 512 px and kept as PNG data URLs, so they save with
 * the project and work offline. The pen tip is guessed, and followed from frame
 * to frame, so the tip stays on the line while the rest of the hand moves.
 */
import type { OwnHand, Vec2 } from '@/types/document';

const MAX = 512;

type Frame = { canvas: HTMLCanvasElement };

function toCanvas(src: CanvasImageSource, w: number, h: number): HTMLCanvasElement {
  const k = Math.min(1, MAX / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
  return c;
}

/** All frames of an animated picture (GIF/WebP), or null when the browser can't split it. */
async function animatedFrames(file: File): Promise<Frame[] | null> {
  const Dec = (globalThis as unknown as { ImageDecoder?: new (o: { data: ArrayBuffer; type: string }) => { tracks: { ready: Promise<void>; selectedTrack: { frameCount: number } | null }; decode(o: { frameIndex: number }): Promise<{ image: VideoFrame }>; close(): void } }).ImageDecoder;
  if (!Dec || !/gif|webp/.test(file.type)) return null;
  try {
    const dec = new Dec({ data: await file.arrayBuffer(), type: file.type });
    await dec.tracks.ready;
    const n = Math.min(12, dec.tracks.selectedTrack?.frameCount ?? 1);
    const out: Frame[] = [];
    for (let i = 0; i < n; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      out.push({ canvas: toCanvas(image, image.displayWidth, image.displayHeight) });
      image.close();
    }
    dec.close();
    return out;
  } catch {
    return null;
  }
}

async function stillFrame(file: File): Promise<Frame> {
  const bmp = await createImageBitmap(file);
  const c = toCanvas(bmp, bmp.width, bmp.height);
  bmp.close();
  return { canvas: c };
}

const alphaOf = (c: HTMLCanvasElement) => c.getContext('2d')!.getImageData(0, 0, c.width, c.height);

/** Guess the pen tip: the left-most solid point (lowest one when tied), where a right hand's pen points. */
export function guessTip(img: ImageData): Vec2 {
  const { width: w, height: h, data } = img;
  for (let x = 0; x < w; x++)
    for (let y = h - 1; y >= 0; y--) if (data[(y * w + x) * 4 + 3] > 128) return { x: (x + 0.5) / w, y: (y + 0.5) / h };
  return { x: 0, y: 1 };
}

/** Where the tip of frame A is in frame B: the small shift that best matches the picture around the tip. */
export function followTip(a: ImageData, b: ImageData, tip: Vec2): Vec2 {
  const w = a.width;
  const h = a.height;
  const tx = Math.round(tip.x * w);
  const ty = Math.round(tip.y * h);
  const r = Math.round(Math.max(w, h) * 0.06);
  const search = Math.round(Math.max(w, h) * 0.08);
  const px = (im: ImageData, x: number, y: number) => {
    if (x < 0 || y < 0 || x >= im.width || y >= im.height) return 0;
    const i = (y * im.width + x) * 4;
    return im.data[i + 3] > 128 ? 255 - (im.data[i] + im.data[i + 1] + im.data[i + 2]) / 3 + 40 : 0;
  };
  let best = { dx: 0, dy: 0, e: Infinity };
  for (let dy = -search; dy <= search; dy += 2)
    for (let dx = -search; dx <= search; dx += 2) {
      let e = 0;
      for (let y = -r; y <= r; y += 2) for (let x = -r; x <= r; x += 2) e += Math.abs(px(a, tx + x, ty + y) - px(b, tx + x + dx, ty + y + dy));
      if (e < best.e) best = { dx, dy, e };
    }
  return { x: (tx + best.dx + 0.5) / w, y: (ty + best.dy + 0.5) / h };
}

/** The tip in every frame, starting from the tip in the first one. */
export function tipsFor(frames: ImageData[], first: Vec2): Vec2[] {
  return frames.map((f, i) => (i === 0 ? first : followTip(frames[0], f, first)));
}

/**
 * The wrist fades out softly where the picture cuts the hand off (the bottom and
 * right edges), so there is no hard cut line in the video.
 */
export function fadeWrist(c: HTMLCanvasElement): HTMLCanvasElement {
  const w = c.width;
  const h = c.height;
  const g = c.getContext('2d')!;
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  const solid = (x: number, y: number) => d[(y * w + x) * 4 + 3] > 200;
  let bottom = 0;
  let right = 0;
  for (let x = 0; x < w; x++) if (solid(x, h - 1)) bottom++;
  for (let y = 0; y < h; y++) if (solid(w - 1, y)) right++;
  if (bottom < 4 && right < 4) return c;
  const fw = Math.max(w, h) * 0.22;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let k = 1;
      if (bottom >= 4) k = Math.min(k, (h - 1 - y) / fw);
      if (right >= 4) k = Math.min(k, (w - 1 - x) / fw);
      if (k < 1) {
        const s = Math.max(0, k);
        d[(y * w + x) * 4 + 3] *= s * s * (3 - 2 * s);
      }
    }
  g.putImageData(img, 0, 0);
  return c;
}

/**
 * A plain white background (from an AI picture maker that can't make it see-through)
 * is taken away: near-white pixels joined to the edge of the picture.
 */
export function removeWhiteBackground(c: HTMLCanvasElement): HTMLCanvasElement {
  const w = c.width;
  const h = c.height;
  const g = c.getContext('2d')!;
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  // Only when the corners are solid white-ish (a picture that already has see-through parts is left alone).
  const corners = [0, w - 1, (h - 1) * w, h * w - 1];
  const whiteAt = (i: number) => d[i * 4 + 3] > 250 && d[i * 4] > 232 && d[i * 4 + 1] > 232 && d[i * 4 + 2] > 232;
  if (corners.filter(whiteAt).length < 3) return c;
  const seen = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  while (stack.length) {
    const i = stack.pop()!;
    if (seen[i] || !whiteAt(i)) continue;
    seen[i] = 1;
    const x = i % w;
    if (x > 0) stack.push(i - 1);
    if (x < w - 1) stack.push(i + 1);
    if (i >= w) stack.push(i - w);
    if (i < w * (h - 1)) stack.push(i + w);
  }
  for (let i = 0; i < w * h; i++) {
    if (seen[i]) d[i * 4 + 3] = 0;
    else {
      // soften the edge: a pixel next to the background that is light gets a little see-through
      const x = i % w;
      const near = (x > 0 && seen[i - 1]) || (x < w - 1 && seen[i + 1]) || (i >= w && seen[i - w]) || (i < w * (h - 1) && seen[i + w]);
      if (near) d[i * 4 + 3] = Math.round(d[i * 4 + 3] * 0.6);
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** How green a pixel is (0..1): pure bright green paint on the pen. */
const greenness = (r: number, g: number, b: number) => Math.max(0, Math.min(1, (g - Math.max(r, b) - 40) / 70));

/**
 * The green part of the pen: it is cut out of the picture and kept as a grey
 * "shading" picture (light and shadow of the green), which the video then tints
 * with the colour being used. Null when the picture has (almost) no green.
 */
export function splitGreen(c: HTMLCanvasElement): { hand: HTMLCanvasElement; pen: HTMLCanvasElement } | null {
  const w = c.width;
  const h = c.height;
  const d = c.getContext('2d')!.getImageData(0, 0, w, h).data;
  let solid = 0;
  const greens: number[] = [];
  for (let i = 0; i < w * h; i++) {
    if (d[i * 4 + 3] < 128) continue;
    solid++;
    if (greenness(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) > 0.5) greens.push(d[i * 4 + 1]);
  }
  if (!solid || greens.length < Math.max(20, solid * 0.002)) return null;
  greens.sort((a, b) => a - b);
  // the usual brightness of the green: that becomes the plain colour, darker is shadow
  const top = Math.max(60, greens[Math.floor(greens.length * 0.85)]);
  const hand = document.createElement('canvas');
  const pen = document.createElement('canvas');
  hand.width = pen.width = w;
  hand.height = pen.height = h;
  const hi = hand.getContext('2d')!.createImageData(w, h);
  const pi = pen.getContext('2d')!.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    const [r, g, b, a] = [d[o], d[o + 1], d[o + 2], d[o + 3]];
    const k = greenness(r, g, b);
    // the hand: the green taken out (and no green glow left on the edges)
    hi.data[o] = r;
    hi.data[o + 1] = Math.min(g, Math.max(r, b) + 12);
    hi.data[o + 2] = b;
    hi.data[o + 3] = Math.round(a * (1 - k));
    // the pen's shading
    const v = Math.round(Math.min(1, g / top) * 255);
    pi.data[o] = pi.data[o + 1] = pi.data[o + 2] = v;
    pi.data[o + 3] = Math.round(a * k);
  }
  hand.getContext('2d')!.putImageData(hi, 0, 0);
  pen.getContext('2d')!.putImageData(pi, 0, 0);
  return { hand, pen };
}

/** Makes an own hand from the picked files (keeps size and speed from `old`). */
export async function loadOwnHand(files: File[], old?: OwnHand): Promise<OwnHand> {
  let frames: Frame[] = [];
  for (const f of files) frames.push(...((await animatedFrames(f)) ?? [await stillFrame(f)]));
  frames = frames.slice(0, 12);
  if (!frames.length) throw new Error('no picture');
  // Every frame the size of the first one.
  const W = frames[0].canvas.width;
  const H = frames[0].canvas.height;
  const same = frames.map((f) => (f.canvas.width === W && f.canvas.height === H ? f.canvas : toCanvas(f.canvas, W, H))).map(removeWhiteBackground).map(fadeWrist);
  const data = same.map(alphaOf);
  // A green pen: split off its green part, so it can take the colour being used.
  const split = same.map(splitGreen);
  const green = split.every((x) => x);
  return {
    on: true,
    frames: same.map((c, i) => (green ? split[i]!.hand : c).toDataURL('image/png')),
    ...(green ? { pens: split.map((x) => x!.pen.toDataURL('image/png')) } : {}),
    aspect: same[0].width / same[0].height,
    tips: tipsFor(data, guessTip(data[0])),
    size: old?.size ?? 0.55,
    fps: old?.fps ?? 2,
  };
}

/** Moves the tip (in the first picture) and follows it in the others. */
export async function setOwnHandTip(h: OwnHand, tip: Vec2): Promise<OwnHand> {
  const data = await Promise.all(
    h.frames.map(
      (src) =>
        new Promise<ImageData>((ok, bad) => {
          const im = new Image();
          im.onload = () => ok(alphaOf(toCanvas(im, im.naturalWidth, im.naturalHeight)));
          im.onerror = bad;
          im.src = src;
        }),
    ),
  );
  return { ...h, tips: tipsFor(data, tip) };
}
