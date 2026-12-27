import type { Raster } from './raster';
import type { Px } from './types';

/** 3x3 projective transform, row-major, with h[8] = 1. */
export type H = number[];

/** Solves A x = b by Gaussian elimination with partial pivoting. Returns null if singular. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-12) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => row[n] / row[i]);
}

/** The projective transform that carries the four `from` points onto the four `to` points. */
export function homography(from: Px[], to: Px[]): H | null {
  const A: number[][] = [], b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i], { x: u, y: v } = to[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  const h = solve(A, b);
  return h ? [...h, 1] : null;
}

export function applyH(h: H, p: Px): Px {
  const w = h[6] * p.x + h[7] * p.y + h[8];
  return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

/** True when the four corners (in order round the shape) form a convex outline that can be straightened. */
export function isConvexQuad(q: Px[]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-6) return false;
    if (sign && Math.sign(cross) !== sign) return false;
    sign = Math.sign(cross);
  }
  return true;
}

/** Output size for a straightened quad: the longer of each pair of opposite sides. */
export function rectifiedSize(q: Px[]): { w: number; h: number } {
  const d = (a: Px, b: Px) => Math.hypot(a.x - b.x, a.y - b.y);
  return {
    w: Math.max(2, Math.round(Math.max(d(q[0], q[1]), d(q[3], q[2])))),
    h: Math.max(2, Math.round(Math.max(d(q[0], q[3]), d(q[1], q[2])))),
  };
}

/**
 * Perspective correction. `quad` is the map's four corners in the photo, in
 * the order top-left, top-right, bottom-right, bottom-left. The result is the
 * map as if photographed square-on (bilinear sampling).
 */
export function straighten(src: Raster, quad: Px[], size = rectifiedSize(quad)): Raster | null {
  const { w, h } = size;
  const back = homography(
    [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }],
    quad,
  );
  if (!back) return null;
  const out = new Uint8ClampedArray(w * h * 4);
  const s = src.data, sw = src.w, sh = src.h;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5, py = y + 0.5;
      const ww = back[6] * px + back[7] * py + 1;
      const fx = Math.min(sw - 1.001, Math.max(0, (back[0] * px + back[1] * py + back[2]) / ww - 0.5));
      const fy = Math.min(sh - 1.001, Math.max(0, (back[3] * px + back[4] * py + back[5]) / ww - 0.5));
      const x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0;
      const i = (y0 * sw + x0) * 4, j = i + sw * 4, o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        out[o + c] =
          (s[i + c] * (1 - ax) + s[i + 4 + c] * ax) * (1 - ay) + (s[j + c] * (1 - ax) + s[j + 4 + c] * ax) * ay;
      }
      out[o + 3] = 255;
    }
  }
  return { w, h, data: out };
}
