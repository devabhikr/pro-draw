/**
 * The quiz mascot, made of parts so your own character can drop in.
 *
 * Every part is a picture of the same size (draw them all on one page, for
 * example 400 × 400, and save each part as its own transparent PNG). The parts
 * are stacked: body, eyes (or closed eyes for a blink), mouth (closed, half or
 * open, picked by how loud the voice is at that moment) and the arm, which
 * turns around the shoulder point. The built-in parts are a simple placeholder
 * drawn by code.
 */
import type { MascotPart, MascotSettings } from './model';

export type Img = CanvasImageSource & { width: number; height: number };
export type MakeCanvas = (w: number, h: number) => HTMLCanvasElement;

const S = 400;
const INK = '#1d2b53';

function draw(make: MakeCanvas, f: (c: CanvasRenderingContext2D) => void): Img {
  const cv = make(S, S);
  const c = cv.getContext('2d')!;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  f(c);
  return cv;
}

function ell(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, stroke = INK, lw = 8) {
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  c.fillStyle = fill;
  c.fill();
  if (lw) {
    c.lineWidth = lw;
    c.strokeStyle = stroke;
    c.stroke();
  }
}

/** The built-in placeholder character: a round, sky-blue quiz buddy with a star on top. */
export function builtinParts(make: MakeCanvas): Record<MascotPart, Img> {
  const body = draw(make, (c) => {
    // Feet.
    ell(c, 150, 372, 44, 20, '#ff9f1c');
    ell(c, 250, 372, 44, 20, '#ff9f1c');
    // Antenna with a star.
    c.strokeStyle = INK;
    c.lineWidth = 8;
    c.beginPath();
    c.moveTo(200, 80);
    c.quadraticCurveTo(190, 50, 205, 30);
    c.stroke();
    star(c, 207, 28, 24, '#ffd23f');
    // Left arm (does not move), behind the body.
    ell(c, 70, 250, 34, 22, '#4cc9f0');
    // Body.
    ell(c, 200, 225, 150, 145, '#4cc9f0');
    // Belly.
    ell(c, 200, 280, 92, 72, '#bdefff', INK, 0);
    // Cheeks.
    ell(c, 118, 232, 20, 12, 'rgba(255,120,150,0.55)', INK, 0);
    ell(c, 282, 232, 20, 12, 'rgba(255,120,150,0.55)', INK, 0);
  });
  const eyes = draw(make, (c) => {
    for (const x of [152, 248]) {
      ell(c, x, 175, 30, 36, '#ffffff', INK, 6);
      ell(c, x + 4, 182, 15, 18, INK, INK, 0);
      ell(c, x + 9, 174, 5, 6, '#ffffff', INK, 0);
    }
  });
  const eyesClosed = draw(make, (c) => {
    c.strokeStyle = INK;
    c.lineWidth = 8;
    for (const x of [152, 248]) {
      c.beginPath();
      c.arc(x, 172, 24, 0.15 * Math.PI, 0.85 * Math.PI);
      c.stroke();
    }
  });
  const mouthClosed = draw(make, (c) => {
    c.strokeStyle = INK;
    c.lineWidth = 9;
    c.beginPath();
    c.arc(200, 232, 34, 0.2 * Math.PI, 0.8 * Math.PI);
    c.stroke();
  });
  const mouth = (open: number) =>
    draw(make, (c) => {
      const shape = () => {
        c.beginPath();
        c.ellipse(200, 252, 36, open * 0.55, 0, 0, Math.PI * 2);
      };
      shape();
      c.fillStyle = '#7a1631';
      c.fill();
      c.save();
      c.clip();
      ell(c, 200, 252 + open * 0.42, 24, open * 0.28, '#ff6b8b', INK, 0);
      c.restore();
      shape();
      c.lineWidth = 7;
      c.strokeStyle = INK;
      c.stroke();
    });
  const arm = draw(make, (c) => {
    // From the shoulder (280, 224) out to the right and down, with a round hand.
    c.strokeStyle = INK;
    c.lineWidth = 46;
    c.beginPath();
    c.moveTo(280, 224);
    c.lineTo(348, 270);
    c.stroke();
    c.strokeStyle = '#4cc9f0';
    c.lineWidth = 32;
    c.stroke();
    ell(c, 352, 274, 27, 27, '#4cc9f0', INK, 7);
  });
  const armThumb = draw(make, (c) => {
    // Arm up and out, a fist with the thumb up.
    c.strokeStyle = INK;
    c.lineWidth = 46;
    c.beginPath();
    c.moveTo(280, 224);
    c.lineTo(338, 168);
    c.stroke();
    c.strokeStyle = '#4cc9f0';
    c.lineWidth = 32;
    c.stroke();
    // Thumb.
    c.beginPath();
    c.ellipse(345, 112, 11, 26, 0.15, 0, Math.PI * 2);
    c.fillStyle = '#4cc9f0';
    c.fill();
    c.lineWidth = 7;
    c.strokeStyle = INK;
    c.stroke();
    ell(c, 344, 152, 30, 26, '#4cc9f0', INK, 7);
  });
  return { body, eyes, eyesClosed, mouthClosed, mouthHalf: mouth(26), mouthOpen: mouth(50), arm, armThumb };
}

export function star(c: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string, stroke = INK, lw = 6) {
  c.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  c.closePath();
  c.fillStyle = fill;
  c.fill();
  if (lw) {
    c.lineWidth = lw;
    c.strokeStyle = stroke;
    c.stroke();
  }
}

export interface MascotPose {
  /** Seconds (for the bounce, blinks and wave). */
  t: number;
  /** Voice loudness now, 0..1 (picks the mouth). */
  level: number;
  talking: boolean;
  /** Thumbs-up arm instead of the waving arm. */
  thumbs: boolean;
  /** Jump height as a part of the size (0 = on the ground). */
  jump: number;
}

/** Which mouth for a voice loudness. */
export const mouthFor = (level: number): MascotPart => (level < 0.12 ? 'mouthClosed' : level < 0.45 ? 'mouthHalf' : 'mouthOpen');

/** Blinks: a short blink about every 3 s (not evenly, so it looks alive). */
export function blinking(t: number): boolean {
  const period = 3.1;
  const k = t % period;
  const second = (t / period) % 3 < 1 ? 1.4 : -1;
  return k < 0.12 || (second > 0 && Math.abs(k - second) < 0.06);
}

/** Draws the mascot with its feet at (x, y + size), `size` wide. */
export function drawMascot(c: CanvasRenderingContext2D, parts: Record<MascotPart, Img>, settings: MascotSettings, x: number, y: number, size: number, pose: MascotPose) {
  const body = parts.body;
  const k = size / body.width;
  const h = body.height * k;
  const bounce = Math.sin(pose.t * Math.PI * 2 * (pose.talking ? 1.6 : 0.9)) * size * (pose.talking ? 0.012 : 0.008);
  const squash = 1 + Math.sin(pose.t * Math.PI * 2 * 0.9) * 0.012;
  const lift = pose.jump * size;
  c.save();
  // Squash and stretch from the feet.
  c.translate(x + size / 2, y + h - lift + bounce);
  c.scale(1 / squash, squash);
  c.translate(-size / 2, -h);
  // Shadow on the ground (stays down while jumping).
  c.save();
  c.translate(0, lift - bounce);
  c.globalAlpha *= Math.max(0.15, 0.3 - pose.jump * 0.4);
  c.beginPath();
  c.ellipse(size / 2, h * 0.97, size * 0.32 * (1 - pose.jump * 0.5), size * 0.04, 0, 0, Math.PI * 2);
  c.fillStyle = '#000';
  c.fill();
  c.restore();
  c.scale(k, k);
  c.drawImage(body, 0, 0);
  c.drawImage(blinking(pose.t) ? parts.eyesClosed : parts.eyes, 0, 0);
  c.drawImage(parts[pose.talking ? mouthFor(pose.level) : 'mouthClosed'], 0, 0);
  // Arm, turned at the shoulder.
  const sx = settings.shoulder.x * body.width;
  const sy = settings.shoulder.y * body.height;
  const angle = pose.thumbs ? Math.sin(pose.t * 6) * 0.06 : pose.talking ? -0.75 + Math.sin(pose.t * 9) * 0.45 : Math.sin(pose.t * 2) * 0.08;
  c.translate(sx, sy);
  c.rotate(angle);
  c.translate(-sx, -sy);
  c.drawImage(pose.thumbs ? parts.armThumb : parts.arm, 0, 0);
  c.restore();
}
