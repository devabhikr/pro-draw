/**
 * Boundary-aware flood fill for the paint bucket.
 *
 * Works on a sampled image (the active layer or a flattened composite of all
 * visible layers), so filling inside vector or painted outlines respects the
 * lines without ever modifying them. The region is grown by `expand` px so the
 * fill tucks under anti-aliased line edges instead of leaving a white halo.
 */
export interface FillResult {
  mask: Uint8Array;
  count: number;
  bounds: { x0: number; y0: number; x1: number; y1: number };
  touchesEdge: boolean;
}

export function floodFillMask(img: { data: Uint8ClampedArray; width: number; height: number }, sx: number, sy: number, tolerance: number, expand = 1): FillResult | null {
  const { data, width: W, height: H } = img;
  sx = Math.floor(sx);
  sy = Math.floor(sy);
  if (sx < 0 || sy < 0 || sx >= W || sy >= H) return null;
  const i0 = (sy * W + sx) * 4;
  const r0 = data[i0];
  const g0 = data[i0 + 1];
  const b0 = data[i0 + 2];
  const a0 = data[i0 + 3];
  const tol = Math.max(0, tolerance);

  const match = (p: number) => {
    const i = p * 4;
    // Compare premultiplied-ish so transparent pixels of any colour match each other.
    const a = data[i + 3];
    if (Math.abs(a - a0) > tol) return false;
    if (a0 < 8 && a < 8) return true;
    return Math.abs(data[i] - r0) <= tol && Math.abs(data[i + 1] - g0) <= tol && Math.abs(data[i + 2] - b0) <= tol;
  };

  const mask = new Uint8Array(W * H);
  const stack: number[] = [sx, sy];
  let count = 0;
  let x0 = sx;
  let x1 = sx;
  let y0 = sy;
  let y1 = sy;
  let touchesEdge = false;

  while (stack.length) {
    const y = stack.pop()!;
    let x = stack.pop()!;
    let p = y * W + x;
    // Move left to the start of the span.
    while (x >= 0 && !mask[p] && match(p)) {
      x--;
      p--;
    }
    x++;
    p++;
    let spanUp = false;
    let spanDown = false;
    while (x < W && !mask[p] && match(p)) {
      mask[p] = 1;
      count++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (x === 0 || y === 0 || x === W - 1 || y === H - 1) touchesEdge = true;
      if (y > 0) {
        const up = p - W;
        if (!mask[up] && match(up)) {
          if (!spanUp) {
            stack.push(x, y - 1);
            spanUp = true;
          }
        } else spanUp = false;
      }
      if (y < H - 1) {
        const dn = p + W;
        if (!mask[dn] && match(dn)) {
          if (!spanDown) {
            stack.push(x, y + 1);
            spanDown = true;
          }
        } else spanDown = false;
      }
      x++;
      p++;
    }
  }
  if (!count) return null;

  // Grow the region under anti-aliased edges.
  for (let e = 0; e < expand; e++) {
    const grown = mask.slice();
    const ya = Math.max(0, y0 - 1);
    const yb = Math.min(H - 1, y1 + 1);
    const xa = Math.max(0, x0 - 1);
    const xb = Math.min(W - 1, x1 + 1);
    for (let y = ya; y <= yb; y++) {
      for (let x = xa; x <= xb; x++) {
        const p = y * W + x;
        if (mask[p]) continue;
        if ((x > 0 && mask[p - 1]) || (x < W - 1 && mask[p + 1]) || (y > 0 && mask[p - W]) || (y < H - 1 && mask[p + W])) {
          grown[p] = 1;
          count++;
        }
      }
    }
    mask.set(grown);
    x0 = xa;
    x1 = xb;
    y0 = ya;
    y1 = yb;
  }
  return { mask, count, bounds: { x0, y0, x1, y1 }, touchesEdge };
}

/** RGBA image of `color` where the mask is set (bounded to the mask bounds). */
export function maskToImageData(res: FillResult, width: number, rgb: [number, number, number], alpha = 255): { data: Uint8ClampedArray; x: number; y: number; w: number; h: number } {
  const { x0, y0, x1, y1 } = res.bounds;
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!res.mask[(y + y0) * width + (x + x0)]) continue;
      const i = (y * w + x) * 4;
      out[i] = rgb[0];
      out[i + 1] = rgb[1];
      out[i + 2] = rgb[2];
      out[i + 3] = alpha;
    }
  }
  return { data: out, x: x0, y: y0, w, h };
}
