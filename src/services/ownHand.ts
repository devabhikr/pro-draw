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

/** Makes an own hand from the picked files (keeps size and speed from `old`). */
export async function loadOwnHand(files: File[], old?: OwnHand): Promise<OwnHand> {
  let frames: Frame[] = [];
  for (const f of files) frames.push(...((await animatedFrames(f)) ?? [await stillFrame(f)]));
  frames = frames.slice(0, 12);
  if (!frames.length) throw new Error('no picture');
  // Every frame the size of the first one.
  const W = frames[0].canvas.width;
  const H = frames[0].canvas.height;
  const same = frames.map((f) => (f.canvas.width === W && f.canvas.height === H ? f.canvas : toCanvas(f.canvas, W, H))).map(fadeWrist);
  const data = same.map(alphaOf);
  return {
    on: true,
    frames: same.map((c) => c.toDataURL('image/png')),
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
